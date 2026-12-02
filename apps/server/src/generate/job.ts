/**
 * The durable job `generate.run` of «יצירה» (wave 8 generate; contract.ts RULES; plan §3.7 as corrected by verify C1–C3, C5, C6, C8).
 * BUILDER W1. One job = one request of 1–4 candidates = one or more provider requests, each its own ledger row `<jobId>:gen<n>`.
 *
 * - begin(): the job row is created SYNCHRONOUSLY with the intent, the clientRequestId and the attachments of the BUILT request (C5) —
 *   never a result URL or a poll URL — then every row is reserved in one transaction (limits.ts reserveGeneration, the owner included).
 *   A limit refusal fails the job spend_limit_reached and is answered as the 402 it is: nothing was sent.
 * - run(): each provider request in turn through the injected transport (W2) with the key read for that call (generateKeyFor) and never
 *   kept. The write that marks a request 'sending' also sets attempt ≥ 1 (C3). The C6 split: `sent:false` → release; `lost` → unknown and
 *   the job fails answer_unknown; nothing is re-sent. parse: refused → release, the provider's words redacted and cut to 600 characters;
 *   provider_* → release; answer_unreadable → unknown; done → settle (provider units when they map to the price unit, else the
 *   reservation), collect (inline base64, or transport.fetchOutput from the descriptor's outputHosts only plus the address floor, capped per task), check (validate.ts) and
 *   hold each candidate as a blob with a still. A request that ends without a picture stops the rest (released, never sent).
 * - cancel(): before a request was written → released, said so; after → unknown (the service may charge), said so.
 * - recover(): a job cut off by a restart is never resubmitted (no lookup exists for these services): a request between submit and answer
 *   → its row unknown and the job failed answer_unknown; rows never sent → released.
 * Never Governance.settleFor: the row ids never equal the job id. Every provider text passes generateRedactor (C4).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  estimateCents, GEN_FAILURES, GEN_LIMITS, GENERATE_JOB_TYPE,
  type GenAttachment, type GenBilingual, type GenerateLimits, type GenerationJobView, type GenFailCode, type GenV1Task,
} from '@pulseframe/core';
import type { GenBuiltRequest, GeneratorAdapter, GeneratorDescriptor, GenParsed } from '@pulseframe/providers';
import type { OpenWarning } from '../autonomy-mode.ts';
import type { Principal } from '../governance.ts';
import type { MediaMeta } from '../ingest.ts';
import { ApiError, type JobRow, type Store } from '../store.ts';
import type { AddressPolicy } from '../sources/contract.ts';
import { GENERATE_API } from '@pulseframe/core';
import type { GenerateSendResult, GenerateTransport } from './contract.ts';
import type { GenerateKey } from './keys.ts';
import { generationGroup, generationLedger, markGenerationUnknown, releaseGeneration, reserveGeneration, settleGeneration } from './limits.ts';
import type { EffectivePrice } from './prices.ts';
import { checkCandidate, stillOf } from './validate.ts';

const DAY = 86_400_000;
const nowIso = () => new Date().toISOString();

/** What the job row's input holds (no key, no result URL, no request body). */
export interface GenJobInput {
  v: 1; service: string; model: string; task: GenV1Task; prompt: string; candidates: number; size: string;
  inputAssetId?: string; idempotencyKey?: string;
  /** the server's id of this request, persisted before anything is sent (C3) */ clientRequestId: string;
  requestedBy: string; principalKind: Principal['kind']; ledgerGroup: string;
  /** C5: what of the owner's media the BUILT body carries */ attachments: GenAttachment[]; sentLine: GenBilingual;
  price: { variant: string; unit: string; usd: number; readAt: string; source: string; owner: boolean };
  /** one entry per provider request; their sum is the estimate */ requestCents: number[]; estimatedCents: number; unitsPerRequest: number;
  limits: GenerateLimits; terms: string[]; watermark: 'synthid' | 'engine' | 'none' | 'unknown';
  wireStatus: 'documented-unverified' | 'verified-on-laptop';
  /** open mode, an agent's request: agent_generate (store.openWarningLog) */ openWarnings?: OpenWarning[];
}
export type GenRequestState = 'reserved' | 'sending' | 'released' | 'unknown' | 'settled';
export interface GenCandidateOut {
  index: number; of: number; request: number; sha256: string; bytes: number; mimeType: string; w: number; h: number;
  stillSha256: string | null; meta: MediaMeta; appliedAssetId: string | null; dismissed: boolean;
}
export interface GenFailureOut { code: GenFailCode; message: string; hint: string; detail?: string }
export interface GenJobOutput {
  state: GenerationJobView['state'];
  requests: { n: number; state: GenRequestState; providerUnits?: boolean }[];
  candidates: GenCandidateOut[];
  refused: { providerCode: string; providerText: string } | null;
  failure: GenFailureOut | null;
  warnings: { code: string; [fact: string]: string | number }[];
  providerRequestId: string | null;
  finishedAt: string | null;
}

/** Everything begin() needs, computed by the runtime's plan (the estimate's own computation). */
export interface GenPlan {
  d: GeneratorDescriptor; adapter: GeneratorAdapter; model: string; task: GenV1Task; prompt: string; candidates: number; size: string;
  inputAssetId?: string; clientRequestId: string; built: GenBuiltRequest; price: EffectivePrice & { usd: number };
  requestCents: number[]; totalCents: number; unitsPerRequest: number; sentLine: GenBilingual; watermark: GenJobInput['watermark'];
}
export interface GenerateJobsDeps {
  store: Store; dataDir: string; transport: GenerateTransport; addressPolicy?: AddressPolicy;
  adapterFor(service: string): GeneratorAdapter | null;
  keyFor(d: GeneratorDescriptor): GenerateKey | null;
  redactorFor(key: string | null): (t: string) => string;
  agentBudgetCents(): number | null;
  readLimits(): GenerateLimits;
}

export const failure = (code: GenFailCode, detail?: string, message?: string, hint?: string): GenFailureOut => ({
  code, message: message ?? GEN_FAILURES[code].message, hint: hint ?? GEN_FAILURES[code].hint, ...(detail ? { detail: detail.slice(0, GEN_LIMITS.providerTextChars) } : {}),
});
const CANCELED_BEFORE = { message: 'the request was stopped before it was sent: nothing was sent and nothing was charged', hint: 'Press again when you want it.' };
const CANCELED_AFTER = { message: 'the request was stopped after it was sent: the service may charge for it', hint: GEN_FAILURES.canceled.hint };
const RESTARTED_BEFORE = { message: 'the editor restarted before the request was sent: nothing was sent and nothing was charged', hint: 'Press again when you want it.' };

const putBytes = (store: Store, bytes: Buffer, mime: string): string => {
  const hash = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (!fs.existsSync(store.blobPath(hash))) {
    fs.mkdirSync(store.tmpDir, { recursive: true });
    const tmp = path.join(store.tmpDir, `gen_${hash.slice(7, 23)}_${process.pid}_${Math.random().toString(36).slice(2, 8)}.part`);
    fs.writeFileSync(tmp, bytes, { mode: 0o600 });
    store.putBlob(hash, tmp, bytes.length, mime);
  }
  return hash;
};
/** The settled cost of a request: the service's own count when its unit is the price unit, else null (the reservation). */
export function actualCentsOf(price: { unit: string; usd: number }, parsed: Extract<GenParsed, { state: 'done' }>): number | null {
  const u = parsed.usage?.units;
  if (u === null || u === undefined || !Number.isInteger(u) || u < 0 || price.unit !== 'image') return null;
  return estimateCents({ usd: price.usd }, u, 1);
}

/** Is a held candidate still offered (not dismissed, kept 7 days after the job finished, its blob present)? */
export function candidateKept(store: Store, out: GenJobOutput, c: GenCandidateOut, now = Date.now()): boolean {
  if (c.dismissed) return false;
  const fin = Date.parse(out.finishedAt ?? '');
  if (Number.isFinite(fin) && now - fin >= GEN_LIMITS.keepDays * DAY) return false;
  try { return fs.existsSync(store.blobPath(c.sha256)); } catch { return false; }
}

export class GenerateJobs {
  private running = new Map<string, { ac: AbortController; done: Promise<void>; stopping: boolean }>();
  private stopping = false;
  constructor(private d: GenerateJobsDeps) {}

  private out(j: JobRow): GenJobOutput {
    const o = (j.output ?? {}) as Partial<GenJobOutput>;
    return { state: o.state ?? 'queued', requests: o.requests ?? [], candidates: o.candidates ?? [], refused: o.refused ?? null, failure: o.failure ?? null, warnings: o.warnings ?? [], providerRequestId: o.providerRequestId ?? null, finishedAt: o.finishedAt ?? null };
  }
  /** One write: the output changed by `f`, plus status / stage / attempt. */
  private patch(jobId: string, f: (o: GenJobOutput) => void, extra: { status?: string; stage?: string | null; attempt?: number } = {}): GenJobOutput {
    const j = this.d.store.getJob(jobId);
    const o = this.out(j);
    f(o);
    this.d.store.updateJob(jobId, { ...extra, output: o });
    return o;
  }
  private setRequest(o: GenJobOutput, n: number, state: GenRequestState, providerUnits?: boolean) {
    const r = o.requests.find((x) => x.n === n);
    if (r) { r.state = state; if (providerUnits !== undefined) r.providerUnits = providerUnits; }
  }
  /** Release every row from `from` on that was never sent (still reserved). */
  private releaseRest(jobId: string, o: GenJobOutput, from: number) {
    for (const r of o.requests) if (r.n >= from && r.state === 'reserved') { releaseGeneration(this.d.store, jobId, r.n); r.state = 'released'; }
  }

  /** Create the job, reserve every request (C1), then send in the background. Throws the limit refusal (402) after failing the job. */
  begin(p: Principal, projectId: string, plan: GenPlan, extra: { idempotencyKey?: string; terms: string[]; openWarnings?: OpenWarning[] }): JobRow {
    const store = this.d.store;
    const limits = this.d.readLimits();
    const input: GenJobInput = {
      v: 1, service: plan.d.id, model: plan.model, task: plan.task, prompt: plan.prompt, candidates: plan.candidates, size: plan.size,
      ...(plan.inputAssetId ? { inputAssetId: plan.inputAssetId } : {}), ...(extra.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
      clientRequestId: plan.clientRequestId, requestedBy: p.actor, principalKind: p.kind, ledgerGroup: generationGroup(p),
      attachments: plan.built.attachments.map((a) => ({ ...a })), sentLine: plan.sentLine,
      price: { variant: plan.price.variant, unit: plan.price.unit, usd: plan.price.usd, readAt: plan.price.readAt, source: plan.price.source, owner: plan.price.owner },
      requestCents: plan.requestCents, estimatedCents: plan.totalCents, unitsPerRequest: plan.unitsPerRequest, limits, terms: extra.terms,
      watermark: plan.watermark, wireStatus: plan.d.wireStatus, ...(extra.openWarnings?.length ? { openWarnings: extra.openWarnings } : {}),
    };
    const job = store.createJob(projectId, GENERATE_JOB_TYPE, p.actor, input);
    try {
      reserveGeneration(store, p, { jobId: job.id, requests: plan.requestCents, limits, agentBudgetCents: this.d.agentBudgetCents() });
    } catch (e) {
      const facts = e instanceof ApiError ? e.details : {};
      this.patch(job.id, (o) => {
        o.state = 'failed'; o.finishedAt = nowIso();
        o.failure = failure('spend_limit_reached', e instanceof Error ? e.message : String(e));
        o.warnings.push({ code: e instanceof ApiError ? e.code : 'spend_limit_reached', ...Object.fromEntries(Object.entries(facts).filter(([, v]) => typeof v === 'string' || typeof v === 'number')) as Record<string, string | number> });
      }, { status: 'failed', stage: null });
      if (e instanceof ApiError) e.details = { ...e.details, jobId: job.id };
      throw e;
    }
    this.patch(job.id, (o) => { o.requests = plan.requestCents.map((_, i) => ({ n: i + 1, state: 'reserved' as const })); });
    const entry = { ac: new AbortController(), done: Promise.resolve(), stopping: false };
    this.running.set(job.id, entry);
    entry.done = this.run(job.id, plan, entry).catch((e) => {
      console.error(`generate job ${job.id} failed inside the server:`, this.d.redactorFor(null)(String((e as Error)?.stack ?? e)));
      try { this.endUnexpected(job.id); } catch { /* the row stays for recover() */ }
    }).finally(() => { this.running.delete(job.id); });
    return store.getJob(job.id);
  }

  /** A fault in the server itself: rows sent → unknown, never sent → released; the job failed answer_unknown. */
  private endUnexpected(jobId: string) {
    const store = this.d.store;
    if (!['queued', 'running', 'cancel-requested'].includes(store.getJob(jobId).status)) return;
    this.patch(jobId, (o) => {
      for (const r of o.requests) {
        if (r.state === 'sending') { markGenerationUnknown(store, jobId, r.n); r.state = 'unknown'; }
        else if (r.state === 'reserved') { releaseGeneration(store, jobId, r.n); r.state = 'released'; }
      }
      o.state = o.candidates.length ? 'held' : 'failed'; o.finishedAt = nowIso();
      if (!o.candidates.length) o.failure = failure('answer_unknown', 'a fault inside the editor ended the request');
    }, { status: this.out(store.getJob(jobId)).candidates.length ? 'succeeded' : 'failed', stage: null });
  }

  private async run(jobId: string, plan: GenPlan, entry: { ac: AbortController; stopping: boolean }): Promise<void> {
    const store = this.d.store;
    const signal = entry.ac.signal;
    // the 202 is answered first: a cancel sent right after the start is a cancel before sending
    await new Promise<void>((r) => setImmediate(r));
    const R = plan.requestCents.length;
    let stop: { failure?: GenFailureOut; refused?: GenJobOutput['refused']; canceled?: 'before' | 'after' } | null = null;
    let anySent = false;
    for (let n = 1; n <= R && !stop; n++) {
      if (entry.stopping) return;
      if (signal.aborted) { stop = { canceled: anySent ? 'after' : 'before' }; break; }
      const key = this.d.keyFor(plan.d);
      if (!key) { stop = { failure: failure('provider_unauthorized', undefined, `${plan.d.name.en} has no key stored any more, so nothing more was sent`, GENERATE_API.notConnected.hint) }; break; }
      const red = this.d.redactorFor(key.key);
      // C3: attempt ≥ 1 in the same write that marks the request sent
      this.patch(jobId, (o) => { this.setRequest(o, n, 'sending'); o.state = 'sending'; }, { status: 'running', stage: 'sending', attempt: n });
      let res: GenerateSendResult;
      try {
        res = await this.d.transport.send(plan.d, plan.built, key.key, { signal, ...(this.d.addressPolicy ? { policy: this.d.addressPolicy } : {}) });
      } catch (e) {
        if (e instanceof ApiError && e.code === GENERATE_API.notBuilt.code) res = { sent: false, reason: GENERATE_API.notBuilt.code };
        else res = { sent: true, lost: true, reason: signal.aborted ? 'canceled' : red(e instanceof Error ? e.message : String(e)) };
      }
      if (entry.stopping) return; // the row stays 'sending' for recover(): unknown
      if (res.sent) anySent = true;
      if (!res.sent) {
        const reason = red(res.reason);
        this.patch(jobId, (o) => { releaseGeneration(store, jobId, n); this.setRequest(o, n, 'released'); });
        stop = signal.aborted ? { canceled: anySent ? 'after' : 'before' }
          : reason === GENERATE_API.notBuilt.code ? { failure: failure('provider_unreachable', reason, GENERATE_API.notBuilt.message(), GENERATE_API.notBuilt.hint) }
          : { failure: failure('provider_unreachable', reason) };
        break;
      }
      if (res.lost) {
        const reason = red(res.reason);
        this.patch(jobId, (o) => { markGenerationUnknown(store, jobId, n); this.setRequest(o, n, 'unknown'); });
        stop = signal.aborted ? { canceled: 'after' } : { failure: failure('answer_unknown', reason) };
        break;
      }
      let parsed: GenParsed;
      try { parsed = plan.adapter.parse(res.status, res.body, res.headers); } catch (e) { parsed = { state: 'failed', code: 'answer_unreadable', providerText: e instanceof Error ? e.message : String(e) }; }
      if (parsed.state === 'refused') {
        const text = red(parsed.providerText ?? '').slice(0, GEN_LIMITS.providerTextChars);
        const code = red(String(parsed.providerCode ?? '')).slice(0, 80);
        this.patch(jobId, (o) => { releaseGeneration(store, jobId, n); this.setRequest(o, n, 'released'); });
        stop = { refused: { providerCode: code, providerText: text }, failure: failure('provider_refused', text) };
        break;
      }
      if (parsed.state === 'failed') {
        const text = parsed.providerText ? red(parsed.providerText) : undefined;
        if (parsed.code === 'answer_unreadable') this.patch(jobId, (o) => { markGenerationUnknown(store, jobId, n); this.setRequest(o, n, 'unknown'); });
        else this.patch(jobId, (o) => { releaseGeneration(store, jobId, n); this.setRequest(o, n, 'released'); });
        stop = { failure: failure(parsed.code, text) };
        break;
      }
      // done: charged — settled now, whatever the files turn out to be
      const actual = actualCentsOf(plan.price, parsed);
      this.patch(jobId, (o) => {
        settleGeneration(store, jobId, n, actual); this.setRequest(o, n, 'settled', actual !== null);
        if (parsed.usage?.providerRequestId) o.providerRequestId = red(parsed.usage.providerRequestId).slice(0, 200);
        o.state = 'collecting';
      }, { stage: 'collecting' });
      const firstBad = await this.collect(jobId, plan, n, parsed, red, signal);
      if (signal.aborted) { stop = { canceled: 'after' }; break; }
      if (firstBad && !this.out(store.getJob(jobId)).candidates.some((c) => c.request === n)) stop = { failure: firstBad };
    }
    if (entry.stopping) return;
    // the end: what was not sent is released; candidates held → succeeded
    const o = this.out(store.getJob(jobId));
    const held = o.candidates.length;
    this.patch(jobId, (x) => {
      this.releaseRest(jobId, x, 1);
      for (const c of x.candidates) c.of = held;
      x.finishedAt = nowIso();
      if (stop?.refused) x.refused = stop.refused;
      if (stop?.canceled) {
        const said = stop.canceled === 'before' ? CANCELED_BEFORE : CANCELED_AFTER;
        x.warnings.push({ code: stop.canceled === 'before' ? 'canceled_before_send' : 'canceled_after_send' });
        if (!held) x.failure = failure('canceled', undefined, said.message, said.hint);
      } else if (stop?.failure) {
        if (held) x.warnings.push({ code: stop.failure.code, message: stop.failure.message, ...(stop.failure.detail ? { detail: stop.failure.detail } : {}) });
        else x.failure = stop.failure;
      }
      x.state = held ? 'held' : stop?.canceled ? 'canceled' : stop?.refused ? 'refused' : 'failed';
    }, { status: held ? 'succeeded' : stop?.canceled ? 'canceled' : 'failed', stage: null });
  }

  /** Collect, check and hold the outputs of one answered request. Returns the first failure when a file was not held. */
  private async collect(jobId: string, plan: GenPlan, n: number, parsed: Extract<GenParsed, { state: 'done' }>, red: (t: string) => string, signal: AbortSignal): Promise<GenFailureOut | null> {
    const store = this.d.store;
    const kind = 'image' as const;
    const cap = GEN_LIMITS.maxOutputBytes[kind];
    let firstBad: GenFailureOut | null = null;
    if (!parsed.outputs.length) firstBad = failure('output_invalid', 'the answer carried no file');
    // a request asked for unitsPerRequest pictures: more are not held (said with the numbers), never a candidate nobody asked for
    const asked = Math.max(1, plan.unitsPerRequest);
    if (parsed.outputs.length > asked) this.patch(jobId, (o) => { o.warnings.push({ code: 'extra_outputs', request: n, asked, returned: parsed.outputs.length }); });
    for (const out of parsed.outputs.slice(0, asked)) {
      if (signal.aborted) break;
      let bytes: Buffer | null = null;
      if (out.kind === 'inline') {
        if (out.base64.length > Math.ceil(cap / 3) * 4 + 4) { firstBad ??= failure('output_too_large', `an inline file of about ${Math.floor(out.base64.length * 0.75)} bytes; a picture is accepted up to ${cap} bytes`); continue; }
        bytes = Buffer.from(out.base64, 'base64');
      } else {
        // only the descriptor's outputHosts (empty for a service that answers inline): any other host is refused before connecting
        let outHost: string | null = null;
        try { outHost = new URL(out.url).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { outHost = null; }
        if (!outHost || !plan.d.outputHosts.includes(outHost)) {
          firstBad ??= failure('output_invalid', plan.d.outputHosts.length
            ? `the service gave a file at ${outHost ?? 'an address that is not a web address'}, which is not one of its file hosts (${plan.d.outputHosts.join(', ')}); nothing was fetched`
            : `the service gave a file at ${outHost ?? 'an address that is not a web address'}, but ${plan.d.name.en} returns its files inline; nothing was fetched`);
          continue;
        }
        try {
          const r = await this.d.transport.fetchOutput(out.url, cap, { signal, hosts: plan.d.outputHosts, ...(this.d.addressPolicy ? { policy: this.d.addressPolicy } : {}) });
          bytes = Buffer.from(r.bytes);
        } catch (e) {
          // W2's GenerateOutputError, read by its code: too large is output_too_large; a status or a network fault is a file not received
          // (the request was answered and charged: its row stays settled)
          const code = e instanceof Error ? (e as Error & { code?: unknown }).code : undefined;
          const m = red(e instanceof Error ? e.message : String(e));
          firstBad ??= code === 'output_too_large' ? failure('output_too_large', m) : failure('output_invalid', `the returned file could not be fetched: ${m}`);
          continue;
        }
      }
      const c = await checkCandidate(bytes, plan.task, { tmpDir: store.tmpDir, signal });
      if (!c.ok) { firstBad ??= failure(c.code, c.reason); continue; }
      const sha256 = putBytes(store, bytes, c.mimeType);
      const still = await stillOf(bytes, { tmpDir: store.tmpDir, signal });
      const stillSha256 = still ? putBytes(store, still, 'image/jpeg') : null;
      this.patch(jobId, (o) => {
        o.candidates.push({ index: o.candidates.length, of: 0, request: n, sha256, bytes: bytes!.length, mimeType: c.mimeType, w: c.w, h: c.h, stillSha256, meta: c.meta, appliedAssetId: null, dismissed: false });
        if (!stillSha256) o.warnings.push({ code: 'still_not_made', index: o.candidates.length - 1 });
      });
    }
    return firstBad;
  }

  /** Stop a request (C3): before it was written → released; after → unknown. Waits for the job to write its end. */
  async cancel(jobId: string): Promise<void> {
    const r = this.running.get(jobId);
    if (r) { r.ac.abort(); await r.done; return; }
    // not running in this process (cut off before its run began): end it as a restart would, as canceled
    const j = this.d.store.getJob(jobId);
    if (!['queued', 'running', 'cancel-requested'].includes(j.status)) return;
    this.finishOrphan(jobId, 'canceled');
  }
  private finishOrphan(jobId: string, why: 'canceled' | 'restarted') {
    const store = this.d.store;
    let sent = false;
    const o = this.patch(jobId, (x) => {
      for (const r of generationLedger(store, jobId)) {
        if (r.state !== 'reserved') continue;
        const st = x.requests.find((q) => q.n === r.n)?.state;
        if (st === 'sending') { markGenerationUnknown(store, jobId, r.n); this.setRequest(x, r.n, 'unknown'); sent = true; }
        else { releaseGeneration(store, jobId, r.n); this.setRequest(x, r.n, 'released'); }
      }
      if (x.requests.some((q) => q.state === 'unknown' || q.state === 'settled')) sent = true;
      for (const c of x.candidates) c.of = x.candidates.length;
      x.finishedAt = nowIso();
      x.warnings.push({ code: why === 'restarted' ? (sent ? 'restarted_after_send' : 'restarted_before_send') : (sent ? 'canceled_after_send' : 'canceled_before_send') });
      if (x.candidates.length) { x.state = 'held'; return; }
      if (why === 'canceled') { const s = sent ? CANCELED_AFTER : CANCELED_BEFORE; x.failure = failure('canceled', undefined, s.message, s.hint); x.state = 'canceled'; }
      else { x.failure = sent ? failure('answer_unknown', 'the editor restarted while the request was with the service; it is never sent again by itself') : failure('canceled', undefined, RESTARTED_BEFORE.message, RESTARTED_BEFORE.hint); x.state = sent ? 'failed' : 'canceled'; }
    });
    store.updateJob(jobId, { status: o.candidates.length ? 'succeeded' : o.state === 'canceled' ? 'canceled' : 'failed', stage: null });
  }

  /** Start-up: every open generate job ends (never resubmitted). */
  recover(): number {
    const open = this.d.store.openJobs(GENERATE_JOB_TYPE).filter((j) => !this.running.has(j.id));
    for (const j of open) this.finishOrphan(j.id, 'restarted');
    return open.length;
  }
  /** Shutdown: requests in flight are cut; their rows stay as they are for recover() (a request being sent becomes unknown there). */
  async stop(): Promise<void> {
    this.stopping = true;
    const all = [...this.running.values()];
    for (const r of all) { r.stopping = true; r.ac.abort(); }
    await Promise.allSettled(all.map((r) => r.done));
  }
  get isStopping() { return this.stopping; }
}
