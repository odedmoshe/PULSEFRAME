/**
 * The «יצירה» runtime (wave 8 generate; contract.ts GenerateRuntime). BUILDER W1 (with job.ts, validate.ts, prices.ts and their tests).
 * routes.ts (createGenerateService) makes every check first — scope, project, propose refused, guarded G1, governance 'job' (pause 423),
 * the body — then calls this. REST and MCP share the one instance index.ts builds.
 *
 * - list: GENERATORS × adapter.ready(keySet) × generateKeyFor's source; prices (owner rows of prices.ts win) with read dates and the
 *   30-day stale flag; terms. No network call.
 * - estimate: the model row (unknownModel), the size (badSize), for image-edit an image asset of the project (inputNotImage) read from its
 *   blob (scaled down to GEN_LIMITS.maxInputLongSide when larger); adapter.build(req) for the attachments (C5); estimateCents per provider
 *   request (built.requests rows; the variant from priceVariantFor); overLimit from the limits' sums; sentLine with the asset's name.
 *   `cents: null` when unpriced. No network call.
 * - start (C1, C3, C5, C6): idempotencyKey → the first job; unpriced → generate_price_unknown, not connected → generate_not_connected
 *   (nothing created, nothing reserved); then job.ts begin (the row, the reservation, the background send). Open mode, an agent:
 *   openWarning('agent_generate', {actor, service, count, cents, sent}) on the job row (GET /api/v1/open-warnings).
 * - cancel, get, candidate (range reads; 410 gen_candidate_gone), apply (gen_candidate_gone BEFORE the commit; ONE governance commit of
 *   apply_generation, allowInternal, as the caller, the record built from the job row: sent = attachments, cost, wireStatus, sha256 =
 *   the held blob's hash), dismiss.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import * as T from '@pulseframe/time';
import {
  estimateCents, GEN_LIMITS, GENERATE_API, GENERATE_JOB_TYPE, GENERATE_OP, GENERATION_V, priceStale, sentLine,
  type GenerateApplyAnswer, type GenerateApplyBody, type GenerateEstimateAnswer, type GenerateRequestBody, type GenerationJobView,
  type GenerationRecord, type GeneratorStateView, type GenBilingual,
} from '@pulseframe/core';
import { GenAdapterNotBuilt, GENERATORS, generatorById, generatorKeyId, priceVariantFor, type GenBuiltRequest, type GeneratorAdapter, type GeneratorDescriptor, type GenModelRow } from '@pulseframe/providers';
import { GENERATE_EN, GENERATE_HE, HE_GENERATE } from '../../../../packages/i18n/src/generate.ts';
import { AgentKeyStore } from '../agent/keys.ts';
import { openWarning } from '../autonomy-mode.ts';
import { actsAsOwner, OPEN_AGENTS_LEDGER } from '../autonomy.ts';
import { ConnectorKeyStore, type ConnectorKeyId } from '../connectors/keys.ts';
import type { Principal } from '../governance.ts';
import { ApiError, type CommitResult, type JobRow } from '../store.ts';
import { generateError, GENERATE_OWNER_LEDGER, type GenerateDeps, type GenerateRuntime } from './contract.ts';
import { candidateKept, GenerateJobs, type GenCandidateOut, type GenJobInput, type GenJobOutput, type GenPlan } from './job.ts';
import { generateKeyFor, generateRedactor } from './keys.ts';
import { generationGroup, generationLedger, generationMonthSpend, readGenerateLimits } from './limits.ts';
import { effectivePrice, readGeneratePrices, type EffectivePrice } from './prices.ts';
import { createGenerateTransport } from './transport.ts';
import { fitInputPicture } from './validate.ts';

/** True once W1 has built the runtime. */
export const GENERATE_RUNTIME_BUILT: boolean = true;

const DAY = 86_400_000;
const fill = (t: string, f: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in f ? String(f[k]) : m));
const say = (key: keyof typeof GENERATE_HE, f: Record<string, string | number> = {}): GenBilingual => ({ he: fill(GENERATE_HE[key], f), en: fill(GENERATE_EN[key], f) });
/** The Hebrew of a route refusal's fixed English (i18n HE_GENERATE), else the English. */
const heOf = (en: string): string => { for (const [re, f] of HE_GENERATE) { const m = re.exec(en); if (m) return f(m); } return en; };

/**
 * A request the adapter will not put on the wire (W2's typed `GeminiBuildRefused`, read by its `reason` so this file does not depend on
 * one adapter): a 4xx before any job or reservation exists — nothing was reserved, nothing sent.
 */
export function buildRefusal(e: unknown, f: { service: string; model: string; size: string; inputAssetId?: string | undefined }): unknown {
  const reason = e instanceof Error ? (e as Error & { reason?: unknown }).reason : undefined;
  const said = e instanceof Error ? e.message.slice(0, 300) : '';
  switch (reason) {
    case 'unknown_model': case 'task_not_supported': return generateError('unknownModel', { service: f.service, model: f.model, why: reason, said }, f.model);
    case 'bad_size': return generateError('badSize', { size: f.size, said }, f.size);
    case 'input_missing': case 'input_type': return generateError('inputNotImage', { assetId: f.inputAssetId ?? null, why: reason, said }, f.inputAssetId ?? '(none)');
    case 'too_large': return new ApiError(413, 'generate_request_too_large', `the request would be larger than the service takes: ${said}`, { service: f.service, why: reason }, 'Choose a smaller picture to change. Nothing was sent and nothing was reserved.');
    default: return e;
  }
}
/** What the runtime adds for index.ts and tests (start-up recovery, shutdown, the job service). */
export interface GenerateRuntimeImpl extends GenerateRuntime { recover(): number; stop(): Promise<void>; readonly jobs: GenerateJobs | null; readonly built: boolean }

export function createGenerateRuntime(deps: GenerateDeps): GenerateRuntimeImpl {
  const { cfg, store, gov } = deps;
  const adapters: Readonly<Record<string, GeneratorAdapter>> = deps.adapters ?? {};
  const transport = deps.transport ?? createGenerateTransport();
  const connectors = new ConnectorKeyStore(cfg.dataDir);
  const agentKeys = new AgentKeyStore(cfg.dataDir);
  const sharedIds = [...new Set(GENERATORS.flatMap((d) => (d.auth.kind === 'key' && d.auth.sharesAgentKey ? [d.auth.sharesAgentKey] : [])))];
  // the adapter's own descriptor is the one a request is sent with (with the labelled double its apiHosts are the double's host); the catalog row otherwise
  const descriptorOf = (id: string): GeneratorDescriptor | null => (Object.hasOwn(adapters, id) ? adapters[id]!.descriptor : generatorById(id));
  const adapterFor = (id: string): GeneratorAdapter | null => (Object.hasOwn(adapters, id) ? adapters[id]! : null);
  const keyFor = (d: GeneratorDescriptor) => generateKeyFor(d, connectors, agentKeys);
  const redactorFor = (key: string | null) => generateRedactor(connectors, agentKeys, sharedIds, [key]);
  const agentBudgetCents = () => deps.autonomy?.agentBudgetCents ?? null;
  const jobs = new GenerateJobs({
    store, dataDir: cfg.dataDir, transport, ...(deps.addressPolicy ? { addressPolicy: deps.addressPolicy } : {}),
    adapterFor, keyFor, redactorFor, agentBudgetCents, readLimits: () => readGenerateLimits(cfg.dataDir),
  });

  const keyState = (d: GeneratorDescriptor): { source: 'generate' | 'agent' | null; at: string | null } => {
    const k = keyFor(d);
    if (!k) return { source: null, at: null };
    if (k.source === 'generate') return { source: 'generate', at: connectors.state(generatorKeyId(d.id) as ConnectorKeyId).keyAddedAt };
    const st = d.auth.kind === 'key' && d.auth.sharesAgentKey ? agentKeys.keyState(d.auth.sharesAgentKey) : null;
    return { source: 'agent', at: st?.keyAddedAt ?? null };
  };
  const modelRow = (d: GeneratorDescriptor, task: string, model?: string): GenModelRow | null =>
    d.models.find((m) => (model === undefined || m.id === model) && (m.tasks as string[]).includes(task)) ?? null;

  /** The estimate's computation, shared by estimate and start (no network call; build only). */
  async function plan(p: Principal, projectId: string, body: GenerateRequestBody, clientRequestId: string) {
    const d = descriptorOf(body.service);
    if (!d) throw generateError('unknownService', { service: body.service.slice(0, 40) }, body.service.slice(0, 40));
    const row = modelRow(d, body.task, body.model);
    if (!row) throw generateError('unknownModel', { service: d.id, model: (body.model ?? '').slice(0, 80), task: body.task }, body.model ?? `(none for ${body.task})`);
    const size = body.size ?? row.sizes[0]!;
    if (!row.sizes.includes(size)) throw generateError('badSize', { size, sizes: row.sizes }, size);
    const candidates = body.candidates ?? Math.min(GEN_LIMITS.candidates.default, row.limits.candidates.max);
    if (candidates > row.limits.candidates.max) throw new ApiError(400, 'invalid_request', `the model gives at most ${row.limits.candidates.max} candidates per request`, { candidates, max: row.limits.candidates.max }, 'Ask for fewer candidates.');
    if (body.prompt.length > row.limits.maxPromptChars) throw new ApiError(400, 'invalid_request', `the model takes at most ${row.limits.maxPromptChars} characters of words`, { chars: body.prompt.length, max: row.limits.maxPromptChars }, 'Shorten the words.');
    const doc = store.getProject(projectId).doc;
    let input: { assetId: string; bytes: Uint8Array; mimeType: string; w: number; h: number; sha256: string } | null = null;
    const names: Record<string, string> = {};
    if (body.task === 'image-edit') {
      const id = body.inputAssetId!;
      const a = Object.hasOwn(doc.assets, id) ? doc.assets[id]! : null;
      if (!a || a.kind !== 'image' || !a.image || !row.limits.inputImage) throw generateError('inputNotImage', { assetId: id.slice(0, 80), kind: a?.kind ?? null }, id.slice(0, 80));
      let file: string;
      try { file = store.blobPath(a.contentHash); if (!fs.existsSync(file)) throw new Error('missing'); } catch { throw generateError('inputNotImage', { assetId: id, missing: true }, id); }
      const fitted = await fitInputPicture(file, a.image.width, a.image.height, { tmpDir: store.tmpDir });
      const bytes = fitted ? fitted.bytes : fs.readFileSync(file);
      input = { assetId: id, bytes, mimeType: fitted ? 'image/png' : a.mimeType, w: fitted?.w ?? a.image.width, h: fitted?.h ?? a.image.height, sha256: `sha256:${createHash('sha256').update(bytes).digest('hex')}` };
      names[id] = a.name;
    }
    const adapter = adapterFor(d.id);
    if (!adapter) throw generateError('notBuilt', { service: d.id });
    let built: GenBuiltRequest;
    try {
      built = adapter.build({ task: body.task, model: row.id, prompt: body.prompt, candidates, size, input, clientRequestId });
    } catch (e) {
      if (e instanceof GenAdapterNotBuilt) throw generateError('notBuilt', { service: d.id, fn: e.fn });
      throw buildRefusal(e, { service: d.id, model: row.id, size, inputAssetId: body.inputAssetId });
    }
    const requests = Math.max(1, Math.floor(built.requests));
    const variant = priceVariantFor(size);
    const price = effectivePrice(d, row, variant, readGeneratePrices(cfg.dataDir));
    const unitsPerRequest = price?.unit === 'request' ? 1 : price?.unit === 'kchar' ? Math.ceil(body.prompt.length / 1000) : Math.ceil(candidates / requests);
    const per = price && price.unit !== 'second' ? estimateCents(price, unitsPerRequest, 1) : null;
    const requestCents = per === null ? null : Array.from({ length: requests }, () => per);
    const cents = requestCents ? requestCents.reduce((a, b) => a + b, 0) : null;
    return { d, adapter, row, size, candidates, built, price, unitsPerRequest, requestCents, cents, line: sentLine(d.name, built.attachments, names) };
  }

  function overLimitOf(p: Principal, cents: number | null): GenerateEstimateAnswer['overLimit'] {
    if (cents === null) return null;
    const limits = readGenerateLimits(cfg.dataDir);
    if (cents > limits.perRequestCents) return 'per_request';
    if (limits.monthlyCents !== null) { const m = generationMonthSpend(store); if (m.spentCents + m.heldCents + cents > limits.monthlyCents) return 'monthly'; }
    const group = generationGroup(p);
    if (group !== GENERATE_OWNER_LEDGER) {
      const budget = group === OPEN_AGENTS_LEDGER ? agentBudgetCents() : p.grant?.budgetCents ?? null;
      const used = (store.db.prepare("SELECT COALESCE(SUM(CASE WHEN state = 'settled' THEN actual_cents WHEN state IN ('reserved','unknown') THEN reserved_cents ELSE 0 END),0) AS n FROM budget_ledger WHERE grant_id = ?").get(group) as { n: number }).n;
      if (budget !== null && used + cents > budget) return 'agents_budget';
    }
    return null;
  }
  const priceLines = (price: EffectivePrice | null, cents: number | null): GenBilingual[] => {
    const out: GenBilingual[] = [];
    if (cents === null || !price || price.usd === null) out.push(say('generate.priceUnknown'));
    else {
      out.push(say('generate.estimate', { cents }));
      out.push(priceStale(price.readAt, new Date()) ? say('generate.priceStale', { date: price.readAt }) : say('generate.priceRead', { date: price.readAt }));
    }
    return out;
  };

  // ------------------------------------------------------------------ job rows
  const outOf = (j: JobRow): GenJobOutput => {
    const o = (j.output ?? {}) as Partial<GenJobOutput>;
    return { state: o.state ?? 'queued', requests: o.requests ?? [], candidates: o.candidates ?? [], refused: o.refused ?? null, failure: o.failure ?? null, warnings: o.warnings ?? [], providerRequestId: o.providerRequestId ?? null, finishedAt: o.finishedAt ?? null };
  };
  function own(p: Principal, projectId: string, jobId: string): JobRow {
    let j: JobRow;
    try { j = store.getJob(jobId); } catch { throw generateError('jobNotFound', { jobId: jobId.slice(0, 80) }); }
    if (j.type !== GENERATE_JOB_TYPE || j.projectId !== projectId) throw generateError('jobNotFound', { jobId: jobId.slice(0, 80) });
    if (!actsAsOwner(p) && j.actor !== p.actor) throw generateError('notYours', { jobId }); // guarded mode: an agent reads its own requests
    return j;
  }
  function costOf(j: JobRow, o: GenJobOutput) {
    const ledger = generationLedger(store, j.id).map((r) => ({ id: r.id, state: r.state, reservedCents: r.reservedCents, actualCents: r.state === 'settled' ? r.actualCents : null }));
    const settled = ledger.filter((r) => r.state === 'settled');
    const actualCents = settled.length ? settled.reduce((a, r) => a + (r.actualCents ?? 0), 0) : null;
    const reported = settled.length > 0 && settled.every((r) => o.requests.find((q) => `${j.id}:gen${q.n}` === r.id)?.providerUnits === true);
    return { estimatedCents: (j.input as GenJobInput).estimatedCents ?? null, actualCents, basis: (settled.length ? (reported ? 'provider-reported' : 'price-table') : 'price-table') as GenerationJobView['cost']['basis'], ledger };
  }
  function view(j: JobRow): GenerationJobView {
    const input = j.input as GenJobInput;
    const o = outOf(j);
    const fin = o.finishedAt ? Date.parse(o.finishedAt) : NaN;
    const keepUntil = Number.isFinite(fin) ? new Date(fin + GEN_LIMITS.keepDays * DAY).toISOString() : '';
    const elapsed = Math.max(0, Math.round(((Number.isFinite(fin) ? fin : Date.now()) - Date.parse(j.createdAt)) / 1000));
    return {
      jobId: j.id, projectId: j.projectId, status: j.status, state: o.state, stage: j.stage,
      service: input.service, model: input.model, task: input.task, prompt: input.prompt, requestedBy: j.actor,
      sent: input.attachments ?? [], sentLine: input.sentLine,
      cost: costOf(j, o),
      candidates: o.candidates.map((c) => ({
        index: c.index, of: c.of, kind: 'image' as const, contentHash: c.sha256, bytes: c.bytes, mimeType: c.mimeType, w: c.w, h: c.h,
        appliedAssetId: c.appliedAssetId, dismissed: c.dismissed,
        url: j.status === 'succeeded' && candidateKept(store, o, c) ? `/api/v1/projects/${j.projectId}/generate/${j.id}/candidates/${c.index}` : null,
        keepUntil,
      })),
      refused: o.refused,
      failure: o.failure ? { code: o.failure.code, message: o.failure.detail ? `${o.failure.message}: ${o.failure.detail}` : o.failure.message, hint: o.failure.hint } : null,
      warnings: o.warnings, elapsedSeconds: elapsed, wireStatus: input.wireStatus,
    };
  }
  const writeCandidates = (jobId: string, f: (cs: GenCandidateOut[]) => void) => {
    const j = store.getJob(jobId);
    const o = outOf(j);
    f(o.candidates);
    store.updateJob(jobId, { output: o });
  };
  const heldCandidate = (j: JobRow, index: number): { o: GenJobOutput; c: GenCandidateOut } => {
    const o = outOf(j);
    if (j.status !== 'succeeded' || !o.candidates.length) throw generateError('notHeld', { jobId: j.id, status: j.status });
    const c = o.candidates.find((x) => x.index === index);
    if (!c) throw generateError('candidateUnknown', { index }, index);
    if (!candidateKept(store, o, c)) throw generateError('candidateGone', { index, dismissed: c.dismissed }, index);
    return { o, c };
  };

  const runtime: GenerateRuntimeImpl = {
    built: true, jobs,
    list(_p) {
      return GENERATORS.map((d): GeneratorStateView => {
        const adapter = adapterFor(d.id);
        const k = keyState(d);
        const r = adapter ? adapter.ready(k.source !== null) : { ok: false as const, state: 'not_built' as const };
        const state: GeneratorStateView['state'] = r.ok ? 'ready' : r.state;
        const owner = readGeneratePrices(cfg.dataDir);
        const next: GenBilingual | null = state === 'not_connected' ? { he: heOf(GENERATE_API.notConnected.message(d.name.en)), en: `${GENERATE_API.notConnected.message(d.name.en)}. ${GENERATE_API.notConnected.hint}` }
          : state === 'not_built' ? { he: heOf(GENERATE_API.notBuilt.message()), en: `${GENERATE_API.notBuilt.message()}. ${GENERATE_API.notBuilt.hint}` } : null;
        return {
          id: d.id, name: d.name, where: d.where, state, keySource: k.source, keyAddedAt: k.at, next,
          models: d.models.map((m) => {
            const pr = m.sizes[0] ? effectivePrice(d, m, priceVariantFor(m.sizes[0]), owner) : null;
            return { id: m.id, label: m.label, tasks: [...m.tasks], sizes: [...m.sizes], watermark: m.watermark,
              price: pr ? { usd: pr.usd, unit: pr.unit, readAt: pr.readAt, source: pr.source, confirmed: pr.confirmed, stale: priceStale(pr.readAt, new Date()) } : null };
          }),
          terms: d.terms.map((t) => ({ id: t.id, text: t.text, source: t.source, readAt: t.readAt, verify: t.verify })),
          wireStatus: d.wireStatus, cancel: d.cancel,
        };
      });
    },
    async estimate(p, projectId, body) {
      const pl = await plan(p, projectId, body, randomUUID());
      const limits = readGenerateLimits(cfg.dataDir);
      const overLimit = overLimitOf(p, pl.cents);
      const lines = priceLines(pl.price, pl.cents);
      if (overLimit === 'per_request') lines.push(say('generate.overLimit.per_request', { limit: limits.perRequestCents }));
      if (overLimit === 'monthly') lines.push(say('generate.overLimit.monthly', { limit: limits.monthlyCents ?? 0 }));
      if (overLimit === 'agents_budget') lines.push(say('generate.overLimit.agents_budget'));
      if (pl.d.wireStatus === 'documented-unverified') lines.push(say('generate.notTried'));
      return {
        service: pl.d.id, model: pl.row.id, task: body.task, candidates: pl.candidates, cents: pl.cents,
        basis: pl.cents === null ? 'unknown' : 'price-table', priceReadAt: pl.price?.readAt ?? null, priceStale: pl.price ? priceStale(pl.price.readAt, new Date()) : false,
        limits, overLimit, sent: pl.built.attachments, sentLine: pl.line, lines, wireStatus: pl.d.wireStatus,
      };
    },
    async start(p, projectId, body) {
      if (body.idempotencyKey) {
        const first = store.findJobByKey(GENERATE_JOB_TYPE, p.actor, body.idempotencyKey);
        if (first) { if (first.projectId !== projectId) throw generateError('jobNotFound', { idempotencyKey: true }); return view(first); }
      }
      const clientRequestId = randomUUID();
      const pl = await plan(p, projectId, body, clientRequestId);
      if (pl.cents === null || pl.requestCents === null || !pl.price || pl.price.usd === null) throw generateError('priceUnknown', { service: pl.d.id, model: pl.row.id, variant: pl.price?.variant ?? null }, pl.row.id);
      if (!keyFor(pl.d)) throw generateError('notConnected', { service: pl.d.id }, pl.d.name.en);
      const ready = pl.adapter.ready(true);
      if (!ready.ok) throw ready.state === 'not_connected' ? generateError('notConnected', { service: pl.d.id }, pl.d.name.en) : generateError('notBuilt', { service: pl.d.id });
      const gp: GenPlan = {
        d: pl.d, adapter: pl.adapter, model: pl.row.id, task: body.task, prompt: body.prompt, candidates: pl.candidates, size: pl.size,
        ...(body.inputAssetId ? { inputAssetId: body.inputAssetId } : {}), clientRequestId, built: pl.built,
        price: { ...pl.price, usd: pl.price.usd }, requestCents: pl.requestCents, totalCents: pl.cents, unitsPerRequest: pl.unitsPerRequest,
        sentLine: pl.line, watermark: pl.row.watermark,
      };
      // open mode: an agent generated with no step that waits for the owner — recorded in the open-mode warnings list (a log, not a stop)
      const openWarnings = p.open === true ? [(() => {
        const facts = { actor: p.actor, service: pl.d.name.en, count: pl.candidates, cents: pl.cents };
        return { ...openWarning('agent_generate', { ...facts, sent: pl.line.en }), he: openWarning('agent_generate', { ...facts, sent: pl.line.he }).he };
      })()] : undefined;
      const j = jobs.begin(p, projectId, gp, { ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}), terms: pl.d.terms.map((t) => t.id), ...(openWarnings ? { openWarnings } : {}) });
      return view(j);
    },
    get(p, projectId, jobId) { return view(own(p, projectId, jobId)); },
    async cancel(p, projectId, jobId) {
      own(p, projectId, jobId);
      await jobs.cancel(jobId);
      return view(store.getJob(jobId));
    },
    async candidate(p, projectId, jobId, index, range) {
      const j = own(p, projectId, jobId);
      const { c } = heldCandidate(j, index);
      const bytes = fs.readFileSync(store.blobPath(c.sha256));
      const headers: Record<string, string> = { 'content-type': c.mimeType, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
      const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
      if (m && (m[1] || m[2])) {
        const size = bytes.length;
        // bytes=a-b, bytes=a- (to the end), bytes=-n (the last n bytes)
        const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
        return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) } });
      }
      return new Response(bytes, { status: 200, headers: { ...headers, 'content-length': String(bytes.length) } });
    },
    async apply(p, projectId, jobId, body: GenerateApplyBody): Promise<GenerateApplyAnswer> {
      const j = own(p, projectId, jobId);
      const { o, c } = heldCandidate(j, body.candidate); // gen_candidate_gone BEFORE the commit
      const input = j.input as GenJobInput;
      const cost = costOf(j, o);
      const record: GenerationRecord = {
        v: GENERATION_V, jobId: j.id, service: input.service, model: input.model, task: input.task, prompt: input.prompt,
        params: { size: input.size, candidates: input.candidates, variant: input.price.variant },
        sent: input.attachments, candidate: { index: c.index, of: Math.max(c.of, c.index + 1) },
        cost: { estimatedCents: cost.estimatedCents, actualCents: cost.actualCents, basis: cost.basis },
        watermark: input.watermark, terms: input.terms.slice(0, 12), providerRequestId: o.providerRequestId, wireStatus: input.wireStatus,
        requestedAt: j.createdAt, finishedAt: o.finishedAt ?? new Date().toISOString(), sha256: c.sha256,
      };
      const meta = c.meta;
      const asset = {
        kind: 'image', container: meta.container, mimeType: meta.mimeType, duration: T.ZERO, ...(meta.image ? { image: meta.image } : {}),
        name: `${input.prompt.replace(/\s+/g, ' ').slice(0, 80)} (${c.index + 1}/${record.candidate.of})`.slice(0, 256),
        contentHash: c.sha256, byteSize: c.bytes,
        provenance: { origin: 'generated', importedAt: new Date().toISOString(), importedBy: p.actor, generation: record },
      };
      const args = { asset, ...(body.sequenceId !== undefined ? { sequenceId: body.sequenceId } : {}), ...(body.place ? { place: body.place } : {}), ...(body.replaceClipId !== undefined ? { replaceClipId: body.replaceClipId } : {}) };
      const res = gov.commitAs(p, { projectId, ops: [{ op: GENERATE_OP, args }], allowInternal: true, label: `Generated: ${input.prompt.slice(0, 80)}`.slice(0, 120), ...(body.expectedRevision !== undefined ? { expectedRevision: body.expectedRevision } : {}) });
      if (!('results' in res)) throw generateError('proposeOnly', { mode: 'propose' });
      const r = res as CommitResult;
      const out = (r.results[0]?.output ?? {}) as { assetId?: string; clipId?: string; trackId?: string; deduplicated?: boolean };
      writeCandidates(j.id, (cs) => { const x = cs.find((y) => y.index === c.index); if (x) x.appliedAssetId = out.assetId ?? null; });
      return { revision: r.revision, transactionId: r.transactionId ?? '', assetId: out.assetId ?? '', clipId: out.clipId ?? null, trackId: out.trackId ?? null, deduplicated: out.deduplicated === true };
    },
    dismiss(p, projectId, jobId, candidates) {
      const j = own(p, projectId, jobId);
      const o = outOf(j);
      if (j.status !== 'succeeded' || !o.candidates.length) throw generateError('notHeld', { jobId: j.id, status: j.status });
      for (const i of candidates ?? []) if (!o.candidates.some((c) => c.index === i)) throw generateError('candidateUnknown', { index: i }, i);
      writeCandidates(j.id, (cs) => { for (const c of cs) if (candidates === null || candidates.includes(c.index)) c.dismissed = true; });
      return view(store.getJob(j.id));
    },
    recover: () => jobs.recover(),
    stop: () => jobs.stop(),
  };
  return runtime;
}
