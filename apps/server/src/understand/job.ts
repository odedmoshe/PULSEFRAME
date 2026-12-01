/**
 * The describe job of «מה יש בקליפ» (wave 8 understand, W2): a durable row of type UNDERSTAND_JOB_TYPE, progress {unit:'spans', done,
 * total}. Rules in contract.ts's header; what this file adds:
 * - ONE JOB AT A TIME on this machine: jobs of several projects wait queued behind each other (the chain below), and inside a job
 *   each describe call holds the compute lane for that call only, after `lane.waitForExportIdle` — so an export, a speech job or any
 *   of the owner's own jobs waits at most one call, and no call starts while an export runs.
 * - THE WORK LIST IS COMPUTED (C6): the job's assets (input.assetIds, or every asset of the project, plus what joined it) that still
 *   need something — a video with no scene cuts (own or a time-preserving source's), or, when describing, a picture file without a
 *   complete notes row for the current producer, or whose pointer does not name that row. A pass: shots of every file that needs them
 *   (one at a time, ONE commit of N attach_analysis ops, re-checked right before), then each file's spans described and stored, then
 *   ONE attach_footage_notes. A pass that found work is followed by another (a file imported meanwhile joins).
 * - MONEY (owner, 2026-12-01): an AUTOMATIC run never spends money by itself: it describes only with a LOCAL describer; with a cloud
 *   describer it measures shots and ends saying a request is needed. Every job has a spend limit (DESCRIBE_JOB_SPEND_LIMIT_CENTS,
 *   default 25 cents, in its input and output): before a call whose ledger bound would pass it, the job stops failed
 *   `spend_limit_reached` with the numbers; the described spans stay in the scratch table and the next start continues there.
 *   Cloud key frames are DESCRIBE_LONG_SIDE.cloud (512) on the long side, local ones 768 (the 768 bound is an upper limit).
 * - Canceled, failed and spend-stopped jobs attach nothing for the pass they stop in; a restart continues a running job (rows already
 *   described are not sent again; a call in flight at the crash is sent again once and its first ledger row is `unknown`).
 * - The core functions of W1 (understandSpans, cutsDigest, understandStateOf) are read through UNDERSTAND_CORE, which tests may point
 *   at a LABELLED stand-in until W1 is merged; the product never changes it.
 */
import * as T from '@pulseframe/time';
import {
  cutsDigest, sceneCutsFor, sourceFrameOfTime, understandSpans, understandStateOf, UNDERSTAND_ACTOR, UNDERSTAND_JOB_TYPE, UNDERSTAND_LANE_PREFIX, UNDERSTAND_LIMITS, UNDERSTAND_OP,
  validateDescribeReply, type Asset, type DescriberState, type FootageNotesData, type NoteFailure, type NoteSpan, type NotesProducer, type ProjectDocument, type SpanPlan,
} from '@pulseframe/core';
import { AgentProviderError } from '@pulseframe/providers';
import type { Grant, Principal } from '../governance.ts';
import { markModelCallUnknown } from '../agent/ledger.ts';
import { assertStorageRoom } from '../storage.ts';
import { ApiError, type JobRow } from '../store.ts';
import { assetFrames, frameSource } from '../tracking.ts';
import type { UnderstandDeps } from './contract.ts';
import { createDescriber, describeWithLedger, frameLabel, producerOf, spanBoundCents, type LedgerCtx } from './describer.ts';
import { decodeKeyframes } from './keyframes.ts';
import { clearSpans, getNotes, getSpans, hasNotes, putNotes, putSpan, spanKey } from './notesDb.ts';
import { resolveDescriber, UnderstandSettingsFile, type DescriberResolution } from './settings.ts';
import { measureShots, shotsOp, type MeasuredShots } from './shots.ts';

/** W1's pure functions, read through this object (tests may point it at a LABELLED stand-in until W1 is merged; the product never does). */
export const UNDERSTAND_CORE: { understandSpans: typeof understandSpans; cutsDigest: typeof cutsDigest; understandStateOf: typeof understandStateOf } = { understandSpans, cutsDigest, understandStateOf };

/** Default spend limit of one describe job, in US cents (owner, 2026-12-01: 0.25 USD; shown in the job's output). */
export const DESCRIBE_JOB_SPEND_LIMIT_CENTS = 25;
/** Key frames' long side: a cloud describer pays per picture token, so its frames are smaller; 768 is the upper bound (C4). */
export const DESCRIBE_LONG_SIDE = { cloud: 512, local: UNDERSTAND_LIMITS.longSide } as const;
/** Bytes a stored span takes at most, roughly (the storage check before each file; a heuristic). */
export const SPAN_BYTES = 1200;
const RETRIES = 3;
const PROXY_POLL_MS = 300;
const MAX_PASSES = 20;
const FINISHED = ['succeeded', 'failed', 'canceled'];
/** Provider errors that make every later call fail too: the job stops with them instead of storing every span failed. */
const JOB_STOPPING: ReadonlySet<string> = new Set(['unauthorized', 'no_credit', 'local_server_down', 'unreachable']);

export interface UnderstandJobInput {
  /** null = every asset of the project (an automatic run, or a start without assetIds) */
  assetIds: string[] | null;
  redescribe: boolean;
  /** started from an import commit (decision 4): describes only with a local describer, never spends money by itself */
  auto: boolean;
  /** the ledger group of the caller's grant (agent/ledger.ts ledgerGroup), null = the owner-wide agents' group */
  grant: { id: string; budgetCents: number } | null;
  spendLimitCents: number;
  idempotencyKey?: string;
}
export interface UnderstandJobOutput {
  progress: { unit: 'spans'; done: number; total: number };
  /** what the job is doing or how it ended: measuring · describing · shots_only (no describer ready) · needs_request (a cloud describer is set; an automatic run does not spend) · done */
  state: 'measuring' | 'describing' | 'shots_only' | 'needs_request' | 'done';
  describer: DescriberState;
  producer: string | null;
  model: string | null;
  files: { measured: number; described: number; skipped: { removed: number; no_picture: number } };
  spans: { described: number; failed: number; reused: number; calls: number };
  spend: { limitCents: number; spentCents: number; unknownCalls: number; heuristic: true };
  /** assets added by later starts while it ran ('all' = every asset of the project) */
  joined: string[] | 'all' | null;
  /** a start joined an automatic run: it describes as asked, also with a cloud model */
  requested: boolean;
  /** content hashes completed by this job (a redescribe counts only these as done) */
  redone: string[];
  shotsCommits: { revision: number; transactionId: string; assets: number }[];
  notesCommits: { revision: number; transactionId: string; assets: number }[];
  note: string;
}

class Stop extends Error { constructor(readonly why: 'canceled' | 'shutdown') { super(why); this.name = 'UnderstandStop'; } }
interface Running { projectId: string; wait: AbortController; hard: AbortController; canceled: boolean; shutdown: boolean; joined: Set<string> | 'all' | null; /** someone asked (a start while an automatic run was open): it may describe with a cloud model */ requested: boolean; done: Promise<void> }

const isPicture = (a: Asset): boolean => (a.kind === 'video' && !!a.video) || a.kind === 'image';
const own = (doc: ProjectDocument, id: string): Asset | null => (Object.hasOwn(doc.assets, id) ? doc.assets[id]! : null);
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason ?? new Error('aborted'));
  const t = setTimeout(() => { signal.removeEventListener('abort', on); resolve(); }, ms);
  const on = () => { clearTimeout(t); reject(signal.reason ?? new Error('aborted')); };
  signal.addEventListener('abort', on, { once: true });
});

/** Cut frames of a video (decode indices, ascending, inside the file) from its own or a time-preserving source's scene cuts; null = none. */
export function cutFramesOf(doc: ProjectDocument, asset: Asset): number[] | null {
  const s = sceneCutsFor(doc, asset.id);
  if (!s) return null;
  const n = assetFrames(asset);
  return [...new Set(s.cuts.map((t) => sourceFrameOfTime(asset, T.sub(t, s.offset))).filter((f) => f > 0 && f < n))].sort((a, b) => a - b);
}

/** Money spent so far by a job's calls (settled actual + held reserved/unknown), and the unknown calls. */
export function jobSpend(deps: UnderstandDeps, jobId: string): { spentCents: number; unknownCalls: number; lastN: number } {
  const rows = deps.store.db.prepare("SELECT job_id AS id, state, reserved_cents AS r, actual_cents AS a FROM budget_ledger WHERE job_id LIKE ? ESCAPE '\\'").all(`${jobId.replace(/[\\%_]/g, (c) => `\\${c}`)}:%`) as { id: string; state: string; r: number; a: number | null }[];
  let spent = 0, unknown = 0, lastN = 0;
  for (const x of rows) {
    lastN = Math.max(lastN, Number(x.id.slice(jobId.length + 1)) || 0);
    if (x.state === 'settled') spent += x.a ?? x.r;
    else if (x.state === 'reserved' || x.state === 'unknown') spent += x.r;
    if (x.state === 'unknown') unknown++;
  }
  return { spentCents: Math.round(spent * 10000) / 10000, unknownCalls: unknown, lastN };
}

export class UnderstandJobs {
  private running = new Map<string, Running>();
  private chain: Promise<void> = Promise.resolve();
  readonly settingsFile: UnderstandSettingsFile;
  constructor(private deps: UnderstandDeps) { this.settingsFile = new UnderstandSettingsFile(deps.cfg.dataDir); }

  openFor(projectId: string): JobRow | undefined {
    return this.deps.store.openJobs(UNDERSTAND_JOB_TYPE).find((j) => j.projectId === projectId);
  }
  /** Whether the open job of a project would still work on this asset (the status row's `describing`). */
  holds(job: JobRow, assetId: string): boolean {
    const input = job.input as UnderstandJobInput;
    const joined = this.running.get(job.id)?.joined ?? (job.output as UnderstandJobOutput | null)?.joined ?? null;
    return input.assetIds === null || joined === 'all' || input.assetIds.includes(assetId) || (Array.isArray(joined) ? joined.includes(assetId) : joined?.has(assetId) ?? false);
  }

  /** Create a job (the caller checked the project and governance). */
  create(projectId: string, actor: string, input: UnderstandJobInput): JobRow {
    const job = this.deps.store.createJob(projectId, UNDERSTAND_JOB_TYPE, actor, input);
    if (input.redescribe) {
      // «תארו שוב»: the scratch of the current producer is dropped for the job's files, so every span is described again
      const r = resolveDescriber(this.deps.providers, this.settingsFile.read().describer);
      if (r.state === 'ready') {
        const p = this.producerFor(r);
        const doc = this.deps.store.wholeProject(projectId).doc;
        for (const id of input.assetIds ?? Object.keys(doc.assets)) { const a = own(doc, id); if (a && isPicture(a)) clearSpans(this.deps.store.db, a.contentHash, p.id); }
      }
    }
    this.run(job.id);
    return job;
  }
  /** Add assets to the open job (a second start, an import while it runs). */
  join(job: JobRow, assetIds: string[] | null, requested = false): void {
    const r = this.running.get(job.id);
    if (!r) return;
    if (requested) r.requested = true;
    if (assetIds === null) r.joined = 'all';
    else if (r.joined !== 'all') { const s = r.joined ?? new Set<string>(); for (const id of assetIds) s.add(id); r.joined = s; }
  }

  cancel(jobId: string, actor: string): { jobId: string; status: string; outcome: string } {
    const { store } = this.deps;
    const j = store.getJob(jobId);
    if (FINISHED.includes(j.status)) return { jobId, status: j.status, outcome: 'already-finished' };
    const run = this.running.get(jobId);
    const message = `canceled by ${actor}; spans already described stay stored and are reused by the next run; nothing was attached for this pass`;
    if (j.status === 'queued' || !run) {
      store.updateJob(jobId, { status: 'canceled', stage: null, error: { code: 'canceled', message } });
      if (run) { run.canceled = true; run.wait.abort(); }
      return { jobId, status: 'canceled', outcome: j.status === 'queued' ? 'removed-from-queue' : 'stopped' };
    }
    store.updateJob(jobId, { status: 'cancel-requested' });
    run.canceled = true;
    run.wait.abort(); // waits stop at once; a describe call in flight finishes (span boundary)
    return { jobId, status: 'cancel-requested', outcome: 'stopping' };
  }

  recover(): number {
    const { store } = this.deps;
    for (const j of store.openJobs(UNDERSTAND_JOB_TYPE)) {
      // a call in flight at the crash: its row stays unknown (never released by itself); it is sent again once
      const rows = store.db.prepare("SELECT job_id AS id FROM budget_ledger WHERE state = 'reserved' AND job_id LIKE ?").all(`${j.id}:%`) as { id: string }[];
      for (const r of rows) markModelCallUnknown(store, j.id, Number(r.id.slice(j.id.length + 1)));
      if (j.status === 'cancel-requested') store.updateJob(j.id, { status: 'canceled', stage: null, error: { code: 'canceled', message: 'canceled; spans already described stay stored' } });
    }
    const jobs = store.recoverJobs(UNDERSTAND_JOB_TYPE);
    for (const j of jobs) this.run(j.id);
    return jobs.length;
  }

  async stop(): Promise<void> {
    const all = [...this.running.values()];
    for (const r of all) { r.shutdown = true; r.wait.abort(); r.hard.abort(); }
    await Promise.all(all.map((r) => r.done.catch(() => {})));
  }
  settled(jobId: string): Promise<void> { return this.running.get(jobId)?.done ?? Promise.resolve(); }

  /** The producer of a ready describer under the current settings. */
  producerFor(r: Extract<DescriberResolution, { state: 'ready' }>): NotesProducer {
    return producerOf(r.resolved, r.framesPerSpan, this.settingsFile.read().density, r.local ? DESCRIBE_LONG_SIDE.local : DESCRIBE_LONG_SIDE.cloud);
  }

  private run(jobId: string): void {
    if (this.running.has(jobId)) return;
    const { store } = this.deps;
    const row = store.getJob(jobId);
    const prev = (row.output as UnderstandJobOutput | null)?.joined ?? null;
    const r: Running = { projectId: row.projectId, wait: new AbortController(), hard: new AbortController(), canceled: false, shutdown: false, joined: prev === 'all' ? 'all' : prev ? new Set(prev) : null, requested: (row.output as UnderstandJobOutput | null)?.requested ?? false, done: Promise.resolve() };
    this.running.set(jobId, r);
    const mine = this.chain.then(async () => {
      try { await this.work(jobId, r); }
      catch (e) {
        if (r.shutdown) return;
        try {
          if (FINISHED.includes(store.getJob(jobId).status)) return;
          if (e instanceof Stop || r.canceled || store.getJob(jobId).status === 'cancel-requested') store.updateJob(jobId, { status: 'canceled', stage: null, error: { code: 'canceled', message: 'canceled; spans already described stay stored and are reused by the next run; nothing was attached for this pass' } });
          else {
            if (!(e instanceof ApiError)) console.error('understand job failed unexpectedly', e instanceof Error ? `${e.name}: ${e.message}` : 'error');
            store.updateJob(jobId, { status: 'failed', stage: null, error: e instanceof ApiError ? e.toJSON().error : { code: 'internal_error', message: 'the describe job failed unexpectedly' } });
          }
        } catch (e2) { console.error('understand job: the row could not be updated', e2 instanceof Error ? e2.message : ''); }
      } finally { this.running.delete(jobId); }
    });
    this.chain = mine.catch(() => {});
    r.done = mine;
  }

  private async waitProxy(asset: Asset, r: Running): Promise<void> {
    if (asset.kind !== 'video') return;
    for (;;) {
      let row = this.deps.derivatives.get(asset.contentHash, 'proxy');
      if (!row) { this.deps.derivatives.ensure(asset); row = this.deps.derivatives.get(asset.contentHash, 'proxy'); }
      if (!row || ['ready', 'failed', 'not-applicable'].includes(row.status)) return;
      await sleep(PROXY_POLL_MS, r.wait.signal).catch(() => { throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); });
    }
  }

  private async work(jobId: string, r: Running): Promise<void> {
    const { store } = this.deps;
    const job = store.getJob(jobId);
    if (job.status !== 'queued' && job.status !== 'running') return;
    const input = job.input as UnderstandJobInput;
    const prior = job.output as UnderstandJobOutput | null;
    const check = () => {
      if (r.shutdown) throw new Stop('shutdown');
      if (r.canceled || r.wait.signal.aborted) throw new Stop('canceled');
      const st = store.getJob(jobId).status;
      if (st !== 'queued' && st !== 'running') throw new Stop('canceled');
    };
    const settings = this.settingsFile.read();
    const res = resolveDescriber(this.deps.providers, settings.describer);
    const ready = res.state === 'ready' ? res : null;
    const mayDescribe = () => !!ready && (!input.auto || ready.local || r.requested);
    const producer = ready ? this.producerFor(ready) : null;
    const describer = ready ? createDescriber(ready.resolved, ready.framesPerSpan) : null;
    const principal: Principal = { actor: job.actor, kind: 'agent', scopes: ['observe', 'edit'], ...(input.grant ? { grant: input.grant as unknown as Grant } : {}) };
    const ledger: LedgerCtx | null = ready ? { store, principal, jobId, ownerBudgetCents: this.deps.ownerBudgetCents?.() ?? null, row: ready.resolved.row } : null;
    const spend0 = jobSpend(this.deps, jobId);
    let n = spend0.lastN;
    const out: UnderstandJobOutput = {
      progress: { unit: 'spans', done: 0, total: 0 }, state: 'measuring', describer: res.state, producer: producer?.id ?? null, model: ready?.resolved.endpoint.model ?? null,
      files: { measured: 0, described: 0, skipped: { removed: 0, no_picture: 0 } }, spans: { described: 0, failed: 0, reused: 0, calls: 0 },
      spend: { limitCents: input.spendLimitCents, spentCents: spend0.spentCents, unknownCalls: spend0.unknownCalls, heuristic: true },
      joined: null, requested: r.requested, redone: prior?.redone ?? [], shotsCommits: prior?.shotsCommits ?? [], notesCommits: prior?.notesCommits ?? [], note: '',
    };
    const redone = new Set(out.redone);
    const save = (stage: string) => { out.requested = r.requested; out.joined = r.joined === 'all' ? 'all' : r.joined ? [...r.joined] : null; out.redone = [...redone]; store.updateJob(jobId, { status: 'running', stage, output: out }); };
    save('starting');
    const scope = (doc: ProjectDocument): Asset[] => {
      const ids = input.assetIds === null || r.joined === 'all' ? Object.keys(doc.assets).sort() : [...new Set([...input.assetIds, ...(r.joined ?? [])])];
      const list: Asset[] = [];
      out.files.skipped = { removed: 0, no_picture: 0 };
      for (const id of ids) { const a = own(doc, id); if (!a) out.files.skipped.removed++; else if (!isPicture(a)) out.files.skipped.no_picture++; else list.push(a); }
      return list;
    };
    const complete = (a: Asset) => !!producer && hasNotes(store.db, a.contentHash, producer.id) && (!input.redescribe || redone.has(a.contentHash));

    for (let pass = 0; pass < MAX_PASSES; pass++) {
      check();
      let worked = false;
      // ---- shots: every video without scene cuts, one at a time, ONE commit ----
      const needShots = scope(store.wholeProject(job.projectId).doc).filter((a) => a.kind === 'video' && !cutFramesOf(store.wholeProject(job.projectId).doc, a));
      const measured: MeasuredShots[] = [];
      for (const a of needShots) {
        check(); out.state = 'measuring'; save(`measuring shots ${measured.length + 1}/${needShots.length}`);
        await this.waitProxy(a, r);
        check();
        try { measured.push(await measureShots(store, this.deps.derivatives, a, r.wait.signal)); }
        catch (e) { if (r.wait.signal.aborted) throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); throw e; }
      }
      check();
      if (measured.length) {
        // re-read right before the commit: a file removed or given scenes meanwhile (a hand edit included) is left as it is
        const doc = store.wholeProject(job.projectId).doc;
        const at = new Date().toISOString();
        const ops = measured.filter((m) => { const a = own(doc, m.assetId); return a && !doc.analyses?.[m.assetId]?.scenes && !sceneCutsFor(doc, m.assetId); }).map((m) => shotsOp(m, at));
        if (ops.length) {
          const c = store.commit({ projectId: job.projectId, actor: job.actor, label: 'Find scene cuts', allowInternal: true, ops });
          if (c.transactionId) out.shotsCommits.push({ revision: c.revision, transactionId: c.transactionId, assets: ops.length });
          out.files.measured += ops.length;
          worked = true;
        }
      }
      if (!ready || !producer || !describer || !ledger) { out.state = 'shots_only'; break; }
      if (!mayDescribe()) { out.state = 'needs_request'; break; }
      // ---- describe: each file without a complete row for this producer ----
      const doc = store.wholeProject(job.projectId).doc;
      const files = new Map<string, Asset>();
      for (const a of scope(doc)) if (!complete(a) && !files.has(a.contentHash) && (a.kind === 'image' || cutFramesOf(doc, a))) files.set(a.contentHash, a);
      const plans = new Map<string, { spans: SpanPlan[]; truncated: boolean; cuts: number[] }>();
      out.progress.total = out.progress.done;
      for (const [h, a] of files) {
        const cuts = a.kind === 'image' ? [] : cutFramesOf(doc, a)!;
        const p = a.kind === 'image'
          ? UNDERSTAND_CORE.understandSpans([], 1, null, { densitySeconds: settings.density, minSpanSeconds: UNDERSTAND_LIMITS.minSpanSeconds, framesPerSpan: producer.framesPerSpan })
          : UNDERSTAND_CORE.understandSpans(cuts, assetFrames(a), a.video!.frameRate, { densitySeconds: settings.density, minSpanSeconds: UNDERSTAND_LIMITS.minSpanSeconds, framesPerSpan: producer.framesPerSpan });
        plans.set(h, { ...p, cuts });
        out.progress.total += p.spans.length;
      }
      for (const [h, a] of files) {
        check();
        out.state = 'describing';
        const plan = plans.get(h)!;
        assertStorageRoom(store, plan.spans.length * SPAN_BYTES, 'describe footage');
        const scratch = getSpans(store.db, h, producer.id);
        const pending = plan.spans.filter((s) => !scratch.has(spanKey(s.keys)));
        out.spans.reused += plan.spans.length - pending.length;
        out.progress.done += plan.spans.length - pending.length;
        save(`describing ${out.progress.done}/${out.progress.total}`);
        await this.waitProxy(a, r);
        const src = a.kind === 'image' ? { file: store.blobPath(a.contentHash) } : frameSource(store, this.deps.derivatives, a, 'proxy');
        // chunks of whole spans, ≤ keyframeChunk frames each
        const chunks: SpanPlan[][] = [];
        for (const s of pending) {
          const last = chunks[chunks.length - 1];
          if (last && last.reduce((k, x) => k + x.keys.length, 0) + s.keys.length <= UNDERSTAND_LIMITS.keyframeChunk) last.push(s); else chunks.push([s]);
        }
        for (const chunk of chunks) {
          check();
          const targets = [...new Set(chunk.flatMap((s) => s.keys))].sort((x, y) => x - y);
          let dec;
          try { dec = await decodeKeyframes(src.file, targets, r.wait.signal, producer.longSide); }
          catch (e) { if (r.wait.signal.aborted) throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); throw e; }
          for (const s of chunk) {
            check();
            let span: NoteSpan;
            if (!dec.ok) span = { ...this.base(s), state: 'failed', why: 'decode_failed' };
            else {
              const frames = s.keys.map((k) => ({ jpeg: dec.frames.get(k)!, label: frameLabel(a, k) }));
              const result = await this.describeSpan(jobId, r, out, ledger, describer, frames, () => ++n);
              span = result.ok ? { ...this.base(s), state: 'described', ...result.fields } : { ...this.base(s), state: 'failed', why: result.why };
            }
            putSpan(store.db, h, producer.id, span);
            if (span.state === 'described') out.spans.described++; else out.spans.failed++;
            out.progress.done++;
            save(`describing ${out.progress.done}/${out.progress.total}`);
          }
        }
        check();
        // the file is complete when every span has a row: compose, check, store
        const rows = getSpans(store.db, h, producer.id);
        const spans: NoteSpan[] = plan.spans.map((s) => { const x = rows.get(spanKey(s.keys)); if (!x) throw new ApiError(500, 'understand_incomplete', 'a span of the file has no stored row', { span: s.i }); return { ...x, ...this.base(s) }; });
        const data: FootageNotesData = {
          format: 1, contentHash: h, producer, rate: a.kind === 'image' ? null : { ...a.video!.frameRate }, frameCount: a.kind === 'image' ? 1 : assetFrames(a),
          cuts: UNDERSTAND_CORE.cutsDigest(plan.cuts), spans, ...(plan.truncated ? { truncated: true as const } : {}),
        };
        const described = spans.filter((x) => x.state === 'described').length;
        if (described + spans.filter((x) => x.state === 'failed').length !== spans.length || spans.some((x, i) => spanKey(x.keys) !== spanKey(plan.spans[i]!.keys))) throw new ApiError(500, 'understand_incomplete', 'the composed notes do not match the planned spans');
        putNotes(store.db, data);
        redone.add(h);
        out.files.described++;
        worked = true;
        save(`described ${out.files.described}/${files.size} files`);
      }
      // ---- ONE attach_footage_notes for every asset whose pointer differs (re-read right before) ----
      check();
      const now = store.wholeProject(job.projectId).doc;
      const items = scope(now).flatMap((a) => {
        if (!complete(a)) return [];
        const got = getNotes(store.db, a.contentHash, producer.id);
        if (!got) return [];
        const ptr = now.analyses?.[a.id]?.notes;
        if (ptr && ptr.producer === producer.id && ptr.data === got.digest) return [];
        const d = got.data.spans.filter((x) => x.state === 'described').length;
        return [{ assetId: a.id, producer: producer.id, model: producer.model, data: got.digest, spans: got.data.spans.length, described: d, failed: got.data.spans.length - d, ...(got.data.truncated ? { truncated: true as const } : {}) }];
      });
      if (items.length) {
        const c = store.commit({ projectId: job.projectId, actor: job.actor, label: 'Attach footage notes', allowInternal: true, ops: [{ op: UNDERSTAND_OP, args: { method: `${producer.describer} ${producer.providerId} ${producer.model}, ${producer.prompt}`.slice(0, 200), createdAt: new Date().toISOString(), items } }] });
        if (c.transactionId) out.notesCommits.push({ revision: c.revision, transactionId: c.transactionId, assets: items.length });
        worked = true;
      }
      out.state = 'done';
      if (!worked) break;
    }
    check();
    out.note = out.state === 'shots_only' ? 'Shots were measured without a model (a heuristic). No describing model is ready, so nothing was described.'
      : out.state === 'needs_request' ? 'Shots were measured without a model. The chosen describer is a cloud model, which costs money: an automatic run does not describe with it; start «תארו את הצילומים» (understand_footage) to describe.'
      : 'Descriptions were written by a model and were not checked; shots were found without a model (a heuristic).';
    out.joined = r.joined === 'all' ? 'all' : r.joined ? [...r.joined] : null;
    out.redone = [...redone];
    store.updateJob(jobId, { status: 'succeeded', stage: null, output: out });
  }

  private base(s: SpanPlan) { return { i: s.i, shots: [s.shots[0], s.shots[1]] as [number, number], start: s.start, end: s.end, keys: [...s.keys] }; }

  /** One span's call with retries; a stopping provider error, the spend limit or the budget stops the job (thrown). */
  private async describeSpan(jobId: string, r: Running, out: UnderstandJobOutput, ledger: LedgerCtx, describer: NonNullable<ReturnType<typeof createDescriber>>, frames: { jpeg: Uint8Array; label: string }[], nextN: () => number): Promise<{ ok: true; fields: Pick<NoteSpan, 'caption' | 'tags' | 'text' | 'size'> } | { ok: false; why: NoteFailure }> {
    const { lane } = this.deps;
    for (let attempt = 0; ; attempt++) {
      // the spend limit of this job, against the ledger (settled + held), before the call is reserved
      const spend = jobSpend(this.deps, jobId);
      out.spend.spentCents = spend.spentCents; out.spend.unknownCalls = spend.unknownCalls;
      const bound = spanBoundCents(ledger.row, frames);
      if (bound > 0 && spend.spentCents + bound > out.spend.limitCents) {
        throw new ApiError(402, 'spend_limit_reached', `this describe job reached its spend limit of ${out.spend.limitCents} cents: ${spend.spentCents} cents spent or held, and the next call is estimated at up to ${bound} cents (estimates until settled)`, { limitCents: out.spend.limitCents, spentCents: spend.spentCents, nextCallBoundCents: bound, unknownCalls: spend.unknownCalls }, 'The spans described so far are kept. Start the describe job again to continue from there with a new limit.');
      }
      await lane.waitForExportIdle(r.wait.signal).catch(() => { throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); });
      const release = await lane.acquire(`${UNDERSTAND_LANE_PREFIX}${r.projectId}`, r.wait.signal).catch(() => { throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); });
      let o;
      try { out.spans.calls++; o = await describeWithLedger(ledger, nextN(), describer, frames, r.hard.signal); }
      catch (e) { if (r.hard.signal.aborted) throw new Stop('shutdown'); throw e; }
      finally { release(); }
      if (o.ok) return validateDescribeReply(o.res.text, o.res.finish);
      const e: AgentProviderError = o.error;
      if (r.hard.signal.aborted) throw new Stop('shutdown');
      if (e.code === 'refused') return { ok: false, why: 'refused' };
      if (e.retryable && attempt < RETRIES) { await sleep(Math.min(30, e.retryAfterSeconds ?? 2 * (attempt + 1)) * 1000, r.wait.signal).catch(() => { throw new Stop(r.shutdown ? 'shutdown' : 'canceled'); }); continue; }
      if (JOB_STOPPING.has(e.code)) throw new ApiError(502, `describer_${e.code}`, `the describing model answered ${e.code}: ${e.message.slice(0, 300)}`, { code: e.code }, 'Check the provider in the «סוכן» tab, then start the describe job again: described spans are kept.');
      return { ok: false, why: 'engine_failed' };
    }
  }
}
