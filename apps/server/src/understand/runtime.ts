/**
 * The runtime of «מה יש בקליפ» (wave 8 `understand`; contract.ts UnderstandRuntime, rules in contract.ts's header). BUILDER W2.
 * `createUnderstandRuntime(deps)` is what index.ts calls. Siblings: job.ts (the job), shots.ts, keyframes.ts, describer.ts,
 * settings.ts, testDescriber.ts (the labelled double, tests and proofs only).
 * - Settings in <dataDir>/understand.json (settings.ts); the describer's state from deps.providers.
 * - Auto-run on import (decision 4, C6): a store `revision` event whose ops hold import_asset (not one of this runtime's own commits)
 *   starts the project's job, or JOINS the open one (the work list is computed); never the `derivative` event. Owner, 2026-12-01: an
 *   automatic run never spends money by itself — shots always; descriptions only with a LOCAL describer (job.ts).
 * - Creating the runtime opens no process and no file except the tables (notesDb.ensureNotesTables).
 */
import { UNDERSTAND_ACTOR, UNDERSTAND_JOB_TYPE, understandStateOf, type AssetUnderstandState, type FootageNotesData, type ProjectDocument, type StartUnderstandAnswer, type StartUnderstandBody, type UnderstandAssetRow, type UnderstandStatusAnswer } from '@pulseframe/core';
import type { Principal } from '../governance.ts';
import type { RevisionEvent } from '../store.ts';
import { understandError, type UnderstandDeps, type UnderstandRuntime } from './contract.ts';
import { cutFramesOf, DESCRIBE_JOB_SPEND_LIMIT_CENTS, jobSpend, UnderstandJobs, type UnderstandJobInput, type UnderstandJobOutput } from './job.ts';
import { ensureNotesTables, getNotes } from './notesDb.ts';
import { applySettings, describerView, resolveDescriber } from './settings.ts';

const isPicture = (a: ProjectDocument['assets'][string]) => (a.kind === 'video' && !!a.video) || a.kind === 'image';

/** The transaction of the latest revision whose attach_footage_notes names each asset and is not undone (C7: «ביטול התיאורים»). */
function pointerTransactions(deps: UnderstandDeps, projectId: string): Map<string, string> {
  const out = new Map<string, string>();
  const rows = deps.store.db.prepare("SELECT id, ops FROM transactions WHERE project_id = ? AND undone_by IS NULL AND (kind IS NULL OR kind IN ('edit','background')) AND ops LIKE '%attach_footage_notes%' ORDER BY revision DESC").all(projectId) as { id: string; ops: string }[];
  for (const r of rows) {
    let ops: { op: string; args?: { items?: { assetId: string }[] } }[];
    try { ops = JSON.parse(r.ops); } catch { continue; }
    for (const o of ops) if (o.op === 'attach_footage_notes') for (const it of o.args?.items ?? []) if (!out.has(it.assetId)) out.set(it.assetId, r.id);
  }
  return out;
}

export function createUnderstandRuntime(deps: UnderstandDeps): UnderstandRuntime & { readonly jobs: UnderstandJobs } {
  ensureNotesTables(deps.store.db);
  const jobs = new UnderstandJobs(deps);
  const file = jobs.settingsFile;
  const resolveNow = () => resolveDescriber(deps.providers, file.read().describer);
  let stopped = false;

  /** Whether an automatic run would find something to do in this project now (so an import of a sound file starts no job). */
  const autoWork = (projectId: string): boolean => {
    const doc = deps.store.wholeProject(projectId).doc;
    const r = resolveNow();
    const local = r.state === 'ready' && r.local;
    const producer = r.state === 'ready' ? jobs.producerFor(r).id : null;
    return Object.values(doc.assets).some((a) => isPicture(a) && ((a.kind === 'video' && !cutFramesOf(doc, a)) || (local && doc.analyses?.[a.id]?.notes?.producer !== producer)));
  };
  const autoStart = (projectId: string) => {
    if (stopped || !file.read().auto) return;
    try {
      const open = jobs.openFor(projectId);
      if (open) return jobs.join(open, null);
      if (!autoWork(projectId)) return;
      jobs.create(projectId, UNDERSTAND_ACTOR, { assetIds: null, redescribe: false, auto: true, grant: null, spendLimitCents: DESCRIBE_JOB_SPEND_LIMIT_CENTS });
    } catch (e) {
      // a project deleted between the import and this line, or a store closing: nothing to start (never thrown into the commit path)
      if (!(e instanceof Error && /not found|closed|not open/i.test(e.message))) console.error('understand: the automatic run could not start', e instanceof Error ? e.message : '');
    }
  };
  const onRevision = (e: RevisionEvent) => {
    if (!e.ops?.includes('import_asset') || e.actor === UNDERSTAND_ACTOR) return;
    setImmediate(() => autoStart(e.projectId));
  };
  deps.store.events.on('revision', onRevision);

  const runtime: UnderstandRuntime & { readonly jobs: UnderstandJobs } = {
    jobs,
    async status(_p: Principal, projectId: string, doc: ProjectDocument): Promise<UnderstandStatusAnswer> {
      const r = resolveNow();
      const current = r.state === 'ready' ? jobs.producerFor(r).id : null;
      const open = jobs.openFor(projectId) ?? null;
      const txs = pointerTransactions(deps, projectId);
      const assets: UnderstandAssetRow[] = Object.values(doc.assets).filter((a) => a.kind !== 'lut').map((a) => {
        const ptr = doc.analyses?.[a.id]?.notes;
        let data: FootageNotesData | null = null;
        if (ptr) { const got = getNotes(deps.store.db, a.contentHash, ptr.producer); data = got && got.digest === ptr.data ? got.data : null; }
        const describing = !!open && open.status === 'running' && isPicture(a) && jobs.holds(open, a.id) && (!ptr || ptr.producer !== current);
        const state: AssetUnderstandState = understandStateOf(doc, a.id, data, current, describing);
        const cuts = a.kind === 'video' && a.video ? cutFramesOf(doc, a) : null;
        return { assetId: a.id, state, shots: cuts ? cuts.length + 1 : null, spans: ptr?.spans ?? 0, described: ptr?.described ?? 0, failed: ptr?.failed ?? 0, model: ptr?.model ?? null, transactionId: ptr ? txs.get(a.id) ?? null : null };
      });
      const o = open?.output as UnderstandJobOutput | null | undefined;
      const settings = file.read();
      const ended = deps.store.db.prepare("SELECT id FROM jobs WHERE project_id = ? AND type = ? AND status IN ('succeeded', 'failed', 'canceled') ORDER BY updated_at DESC, created_at DESC LIMIT 1").get(projectId, UNDERSTAND_JOB_TYPE) as { id: string } | undefined;
      let last: UnderstandStatusAnswer['last'] = null;
      if (ended) {
        const j = deps.store.getJob(ended.id);
        const jo = j.output as Partial<UnderstandJobOutput> | null;
        last = { jobId: j.id, status: j.status, state: jo?.state ?? null, error: (j.error as { code?: string } | null)?.code ?? null, spentCents: jobSpend(deps, j.id).spentCents, limitCents: (j.input as Partial<UnderstandJobInput>).spendLimitCents ?? null };
      }
      return { describer: describerView(r, settings.density), settings, assets, last, job: open ? { jobId: open.id, status: open.status, done: o?.progress?.done ?? 0, total: o?.progress?.total ?? 0, spentCents: jobSpend(deps, open.id).spentCents, limitCents: (open.input as UnderstandJobInput).spendLimitCents } : null, heuristic: true };
    },
    async start(p: Principal, projectId: string, body: StartUnderstandBody): Promise<StartUnderstandAnswer> {
      const { store } = deps;
      const doc = store.wholeProject(projectId).doc;
      let ids: string[] | null = null;
      if (body.assetIds) {
        const unknown = body.assetIds.filter((id) => !Object.hasOwn(doc.assets, id));
        if (unknown.length) throw understandError('assetNotFound', { unknown: unknown.slice(0, 20) });
        ids = [...new Set(body.assetIds)];
        if (!ids.some((id) => isPicture(doc.assets[id]!))) throw understandError('noPicture', { assetIds: ids.slice(0, 20) });
      }
      const state = resolveNow().state;
      if (body.idempotencyKey) {
        const prior = store.findJobByKey('understand', p.actor, body.idempotencyKey);
        if (prior && prior.projectId === projectId) return { jobId: prior.id, joined: false, describer: state };
      }
      const open = jobs.openFor(projectId);
      if (open) {
        if (((open.input as UnderstandJobInput).redescribe ?? false) !== (body.redescribe ?? false)) throw understandError('inProgress', { jobId: open.id, status: open.status });
        jobs.join(open, ids, true);
        return { jobId: open.id, joined: true, describer: state };
      }
      const grant = p.grant && p.grant.budgetCents > 0 ? { id: p.grant.id, budgetCents: p.grant.budgetCents } : null;
      const job = jobs.create(projectId, p.actor, { assetIds: ids, redescribe: body.redescribe ?? false, auto: false, grant, spendLimitCents: DESCRIBE_JOB_SPEND_LIMIT_CENTS, ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}) });
      return { jobId: job.id, joined: false, describer: state };
    },
    cancel(p: Principal, jobId: string) { return jobs.cancel(jobId, p.actor); },
    settings() { const settings = file.read(); return { settings, describer: describerView(resolveDescriber(deps.providers, settings.describer), settings.density) }; },
    setSettings(_p: Principal, body) { return applySettings(file, deps.providers, body); },
    recover() { return jobs.recover(); },
    async stop() { stopped = true; deps.store.events.off('revision', onRevision); await jobs.stop(); },
  };
  return runtime;
}
