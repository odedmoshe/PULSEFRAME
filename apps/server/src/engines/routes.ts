/**
 * The engine routes and the service the MCP tools share with them (wave 8 engines; contract.ts ENGINE_ROUTES and its RULES). The
 * pre-pass writes the order of checks and the two policy lines (E1 guarded, E2 reading) COMPLETE; W2 builds the rest (marked W2).
 *
 * Order of checks on every route: scope (need() for REST, run(scope) for MCP) → project (it exists; the grant covers it) → who may act:
 * an agent in guarded mode 403 engines_guarded (E1, actsAsOwner), a paused agent 403 engine_agents_paused, governance 'job' / 'edit'
 * (Observe and Propose credentials are refused) → body (core schemas: 400 invalid_request; 422 engine_bad_request with
 * details.problems for facts the schema cannot see: an unknown engine 404, a mode the engine does not offer, a placeholder naming
 * nothing, an input that is not in the project) → capacity (429 engine_busy) → the runner (W1; until wired, 501 engine_not_built).
 * The scan (core scanScript) never refuses: its findings come back as warnings with offsets in the 202 answer.
 *
 * Built (W2): recipe expansion (engines/recipes/*: waveform, ASS with `ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts` and a font
 * input, denoise), `then` applied when the job succeeds as the submitter (the made watchThen pattern; outcome in report.autoApply),
 * the link import's address check (the sources track's safe-downloader policy: loopback, link-local, the machine's own addresses refused
 * as a fact, engine_link_address), the recipe of an asset rebuilt from provenance.engine and its blobs (missing inputs named).
 */
import { scrubPaths } from '../pathScrub.ts';
import { spawn } from 'node:child_process';
import { lookup as dnsLookup } from 'node:dns/promises';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { z } from 'zod';
import * as T from '@pulseframe/time';
import {
  ENGINE_API, ENGINE_JOB_FAILURES, ENGINE_JOB_TYPE, ENGINE_LIMITS, ENGINE_WARNINGS, EngineApplyRequestSchema, EngineLinkRequestSchema, EngineRecipeRunRequestSchema,
  EngineRunRequestSchema, engineInputFile, engineOutputFile, findFont, scanScript, sequenceDuration, substituteArgs,
  type ApplyEngineResultOutput, type EngineAssetRecipe, type EngineInput, type EngineJobReport, type EngineRecord, type EngineRunRequest, type EngineThen, type EngineViewQuery,
  type EngineWarning, type ProjectDocument, type SourceWarning,
} from '@pulseframe/core';
import { engineDescriptor } from '@pulseframe/providers';
import type { Principal } from '../governance.ts';
import { actsAsOwner, stampOpen, type ServerMode } from '../autonomy.ts';
import type { Governance } from '../governance.ts';
import { classifyAddress, defaultAddressPolicy } from '../connectors/fetch.ts';
import type { AddressPolicy } from '../sources/contract.ts';
import { ApiError, type Store } from '../store.ts';
import { engineError, engineOutputHeaders, notBuiltEngineRunner, type EngineApp, type EngineListAnswer, type EngineRecipesAnswer, type EngineRouteDeps, type EngineRunAnswer, type EngineRunner } from './contract.ts';
import { assetExt } from './folders.ts';
import { isYouTubeHost, youTubeTermsWarning } from './link.ts';
import { ENGINE_RECIPES, expandRecipe } from './recipes/index.ts';

type SubmitWarning = EngineRunAnswer['warnings'][number];
/** A page of a run's log for view_engine_run (at most ENGINE_LIMITS.viewLogLines lines, cut to viewLogChars). */
export interface EngineLogPage { from: number; lines: string[]; totalLines: number; next: number | null; cut: boolean }
/** What a run's `then` came to (kept by this process; merged into the report as autoApply when the runner has none). */
export type EngineAutoApply = NonNullable<EngineJobReport['autoApply']>;

/** The engine operations behind the REST routes and the MCP tools. The caller has checked the scope. */
export interface EngineService {
  list(p: Principal): Promise<EngineListAnswer>;
  recipes(p: Principal): EngineRecipesAnswer;
  run(p: Principal, projectId: string, body: unknown): Promise<EngineRunAnswer>;
  link(p: Principal, projectId: string, body: unknown): Promise<EngineRunAnswer & { sourceWarnings?: SourceWarning[] }>;
  report(p: Principal, projectId: string, jobId: string): EngineJobReport;
  log(p: Principal, projectId: string, jobId: string): { path: string; bytes: number };
  /** one page of the log (view_engine_run; the agent's tool answers are cut at 6,000 characters) */
  logPage(p: Principal, projectId: string, jobId: string, q: EngineViewQuery): EngineLogPage;
  output(p: Principal, projectId: string, jobId: string, name: string): { path: string; bytes: number; kind: 'video' | 'audio' | 'image' | 'json'; ext: string };
  still(p: Principal, projectId: string, jobId: string, name: string, index: number): { png: Buffer };
  apply(p: Principal, projectId: string, jobId: string, body: unknown): Promise<{ revision: number; output: ApplyEngineResultOutput; warnings: { why: EngineWarning; message: string }[] }>;
  dismiss(p: Principal, projectId: string, jobId: string): { dismissed: true };
  recipe(p: Principal, projectId: string, assetId: string): EngineAssetRecipe;
  /** the generic cancel of an engine.run job (http.ts /jobs/:jobId/cancel and MCP cancel_job dispatch here, never to capabilities.cancel) */
  cancel(p: Principal, jobId: string): { jobId: string; status: string; outcome: string };
}
/** Options of the service: the registry flag and, for tests only, the link host lookup and address policy (never from the environment). */
export interface EngineServiceOptions {
  /** the server's autonomy mode now, read when a `then` is applied after a restart (open stamps an agent submitter as the owner's equal, as Auth does); default guarded */
  serverMode?: () => ServerMode;
  enginesTest?: boolean;
  /** TEST only: resolves a host name to its addresses (default node:dns lookup, all) */
  lookup?: (host: string) => Promise<string[]>;
  /** TEST only: the address policy (default: the sources track's defaultAddressPolicy) */
  addressPolicy?: AddressPolicy;
}

const parse = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> => {
  const r = schema.safeParse(body);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};
const bad = (problems: string[], extra: Record<string, unknown> = {}) => engineError('badRequest', { problems, ...extra });
/** The statuses that hold a queue place (capacity, not permission). */
const ACTIVE = ['queued', 'running', 'cancel-requested'] as const;
const thenSequence = (then: EngineThen | undefined) => (then && 'sequenceId' in then ? then.sequenceId : undefined);
const defaultLookup = async (host: string) => (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** The checks of a run request that the schema cannot see (each a fact in words; empty = it may start). */
export function runProblems(req: EngineRunRequest, doc: ProjectDocument, opts: { enginesTest?: boolean } = {}): { problems: string[]; unknownEngine?: true } {
  const problems: string[] = [];
  const d = engineDescriptor(req.engine, { test: !!opts.enginesTest });
  if (!d || d.state === 'planned') return { problems: [`no engine named ${req.engine} in this editor`], unknownEngine: true };
  if (!(d.modes as string[]).includes(req.mode)) problems.push(ENGINE_JOB_FAILURES.modeNotOffered.message(req.engine, req.mode) + (d.modes.length ? '' : ' (it is run only by the editor\'s own command: import_video_link)'));
  if ((req.mode === 'graph' || req.mode === 'script') && req.script === undefined) problems.push(`a ${req.mode} run needs its script`);
  if (req.mode === 'argv' && (req.args === undefined || req.args.length === 0)) problems.push('an argv run needs its arguments (args)');
  if (req.mode === 'argv' && req.script !== undefined) problems.push('an argv run takes no script; put the command in args');
  if (req.mode !== 'argv' && req.args !== undefined) problems.push(`a ${req.mode} run takes no args; the server builds the command`);
  const inputs = req.inputs ?? {};
  if (Object.keys(inputs).length > ENGINE_LIMITS.inputs) problems.push(`at most ${ENGINE_LIMITS.inputs} inputs`);
  for (const [name, inp] of Object.entries(inputs)) {
    if ('assetId' in inp && !Object.hasOwn(doc.assets, inp.assetId)) problems.push(ENGINE_JOB_FAILURES.unknownInput.message(name));
    if ('font' in inp && !findFont(inp.font)) problems.push(ENGINE_JOB_FAILURES.unknownInput.message(name));
  }
  const names = req.outputs.map((o) => o.name);
  if (new Set(names).size !== names.length) problems.push('two outputs share a name');
  for (const o of req.outputs) {
    if ((d.outputs as string[]).indexOf(o.kind) < 0) problems.push(`the engine ${req.engine} does not write ${o.kind} outputs`);
    const of = o.expect?.sameLengthAs;
    if (of !== undefined) { const i = inputs[of]; if (!i || !('assetId' in i)) problems.push(`the output ${o.name} is to be as long as ${of}, which is not a file input`); }
    if (o.kind === 'json' && o.expect) problems.push(`the json output ${o.name} takes no expect`);
  }
  const media = req.outputs.filter((o) => o.kind !== 'json');
  if (req.primary !== undefined && !media.some((o) => o.name === req.primary)) problems.push(`the primary ${req.primary} is not a video, audio or picture output of this run`);
  if (req.then && !('library' in req.then) && media.length === 0) problems.push('then needs a video, audio or picture output; a json output is kept with the run only');
  const seqId = thenSequence(req.then) ?? doc.mainSequenceId;
  if (!Object.hasOwn(doc.sequences, seqId)) problems.push(`no sequence ${seqId} in this project`);
  if (req.mode === 'argv' && req.args) {
    const seq = doc.sequences[seqId] ?? doc.sequences[doc.mainSequenceId]!;
    const rate = doc.settings.frameRate;
    const ctx = {
      inputs: Object.fromEntries(Object.entries(inputs).flatMap(([n, inp]) => {
        const asset = 'assetId' in inp && Object.hasOwn(doc.assets, inp.assetId) ? doc.assets[inp.assetId] : undefined;
        const ext = asset ? assetExt(asset) : undefined; // the name the runner stages the copy under (folders.ts assetExt)
        const file = engineInputFile(n, inp, ext);
        return file ? [[n, { file }]] : [];
      })),
      outputs: Object.fromEntries(req.outputs.map((o) => [o.name, { file: engineOutputFile(o) }])),
      sequence: { width: seq.format?.width ?? doc.settings.width, height: seq.format?.height ?? doc.settings.height, fps: rate, frames: T.frameCount(sequenceDuration(doc, seq.id), rate) },
    };
    const r = substituteArgs(req.args!, ctx);
    if ('problems' in r) for (const x of r.problems) problems.push(ENGINE_JOB_FAILURES.badPlaceholder.message(x.placeholder) + ` (argument ${x.item + 1})`);
  }
  return { problems };
}

/** The scan of the command or script as warnings with offsets (verify C15: never a refusal). */
export function scanWarnings(req: Pick<EngineRunRequest, 'mode' | 'script' | 'args'>): SubmitWarning[] {
  const text = req.mode === 'argv' ? (req.args ?? []).join(' ') : req.script ?? '';
  return scanScript(text, req.mode).map((f) => { const row = f.kind === 'path' ? ENGINE_WARNINGS.path : ENGINE_WARNINGS.scan; return { why: row.why, message: row.message(f.what, f.at), at: f.at }; });
}

export function createEngineService(store: Store, gov: Governance, runner: EngineRunner, opts: EngineServiceOptions = {}): EngineService {
  const project = (p: Principal, projectId: string) => { store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe'); };
  /** E1 (guarded mode closes engines to agents; ADR-0036: guarded is the owner's chosen "today"), the pause brake, then governance */
  const mayRun = (p: Principal, projectId: string, need: 'job' | 'edit') => {
    if (!actsAsOwner(p)) throw engineError('guarded', { mode: 'guarded' });
    if (p.kind === 'agent' && gov.isPaused(projectId)) throw engineError('agentsPaused', { projectId });
    gov.assertMayAct(p, projectId, need);
  };
  /** E2 (the made reading rule M1): whoever acts as the owner, or the credential that submitted the run */
  const ownRun = (p: Principal, projectId: string, jobId: string): EngineJobReport => {
    const r = runner.report(projectId, jobId);
    if (!actsAsOwner(p) && r.submittedBy !== p.actor) throw engineError('notYours', { jobId });
    return r;
  };
  /** runs between the capacity check and their job row (start is async) */
  const starting: string[] = [];
  const autoApply = new Map<string, EngineAutoApply>();
  const capacity = (p: Principal) => {
    const rows = store.db.prepare(`SELECT actor FROM jobs WHERE type = ? AND status IN (${ACTIVE.map(() => '?').join(',')})`).all(ENGINE_JOB_TYPE, ...ACTIVE) as { actor: string }[];
    const actors = [...rows.map((r) => r.actor), ...starting];
    const mine = actors.filter((a) => a === p.actor).length;
    if (mine >= ENGINE_QUEUE_LIMITS.perCredential || actors.length >= ENGINE_QUEUE_LIMITS.total)
      throw engineError('busy', { retryAfterSeconds: ENGINE_BUSY_RETRY_SECONDS, queued: actors.length, queuedForYou: mine, limits: ENGINE_QUEUE_LIMITS });
  };
  /** the final outcome of a `then`: in memory for this process and on the job row, so a restart keeps it (and never applies it twice) */
  const settle = (jobId: string, a: EngineAutoApply) => {
    autoApply.set(jobId, a);
    try { const j = store.getJob(jobId); store.updateJob(jobId, { output: { ...j.output, autoApply: a } }); } catch { /* the row is gone: the memory copy answers */ }
  };
  /** apply `then` of a succeeded run as `p`, governance read now; never throws: the outcome is settled */
  const applyThen = async (p: Principal, projectId: string, jobId: string, then: EngineThen, primary: string | undefined) => {
    try {
      mayRun(p, projectId, 'edit');
      const r = await runner.apply(p, projectId, jobId, { then, ...(primary ? { primary } : {}) });
      settle(jobId, { status: 'applied', revision: r.revision });
    } catch (e) {
      if (e instanceof ApiError && e.code === ENGINE_API.alreadyApplied.code) settle(jobId, { status: 'applied' });
      else settle(jobId, { status: 'refused', error: e instanceof ApiError ? { code: e.code, message: e.message, ...(e.hint ? { hint: e.hint } : {}) } : { code: 'internal_error', message: 'the result could not be applied; it waits in its run' } });
    }
  };
  /** apply `then` once the job succeeds, as the submitter, against the document at finish (C3); governance is read again then */
  const watchThen = (p: Principal, projectId: string, jobId: string, then: EngineThen, primary: string | undefined) => {
    autoApply.set(jobId, { status: 'waiting' });
    const onJob = (row: { id?: string; status?: string }) => {
      if (row?.id !== jobId || !row.status || (ACTIVE as readonly string[]).includes(row.status)) return;
      store.events.off('job', onJob);
      if (row.status !== 'succeeded') { autoApply.delete(jobId); return; }
      void applyThen(p, projectId, jobId, then, primary);
    };
    store.events.on('job', onJob);
  };
  /** the submitter as a principal again, from the run row (the credential itself is not stored): null when its grant is gone */
  const submitterOf = (actor: string): Principal | null => {
    let p: Principal;
    if (!actor.startsWith('agent:')) p = { actor, kind: 'user', scopes: ['observe', 'edit'] };
    else {
      const g = gov.listGrants().find((x) => `agent:${x.name}` === actor);
      if (g) {
        if (g.revokedAt || (g.expiresAt && Date.parse(g.expiresAt) <= Date.now())) return null;
        p = { actor, kind: 'agent', scopes: g.mode === 'observe' || g.mode === 'propose' ? ['observe'] : ['observe', 'edit'], mode: g.mode, grant: g };
      } else p = { actor, kind: 'agent', scopes: ['observe', 'edit'] }; // the built-in agent token and the in-editor agent's runs
    }
    return stampOpen(p, opts.serverMode?.() ?? 'guarded');
  };
  /** at start, after the runner failed the cut-off runs: a run that succeeded with its `then` still waiting is applied now (the watcher died with the process) */
  const recoverThens = async (): Promise<void> => {
    const ids = (store.db.prepare("SELECT id FROM jobs WHERE type = ? AND status = 'succeeded' ORDER BY created_at").all(ENGINE_JOB_TYPE) as { id: string }[]).map((r) => r.id);
    for (const id of ids) {
      const j = store.getJob(id);
      const input = j.input as { then?: EngineThen; primary?: string; link?: unknown; submittedKind?: Principal['kind'] } | null;
      const out = (j.output ?? {}) as { autoApply?: unknown; appliedAssetIds?: Record<string, string>; dismissed?: boolean };
      if (!input?.then || input.link || out.autoApply || out.dismissed || (out.appliedAssetIds && Object.keys(out.appliedAssetIds).length)) continue;
      const p = submitterOf(j.actor);
      if (!p) { settle(id, { status: 'refused', error: { code: 'grant_revoked', message: 'the credential that started this run is no longer valid, so its result was not placed', hint: 'Place the result from the run card, or start the run again.' } }); continue; }
      await applyThen(p, j.projectId, id, input.then, input.primary);
    }
  };
  runner.onRecover?.(recoverThens);
  const lookup = opts.lookup ?? defaultLookup;
  const policy = opts.addressPolicy ?? defaultAddressPolicy;
  /** the link's host and every address it resolves to, through the sources track's address policy (refuse = a fact; private = a warning) */
  const checkLinkAddress = async (url: string): Promise<{ host: string; privateAddress: string | null }> => {
    let host: string;
    try { host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { throw bad(['the link is not a web address']); }
    if (!host) throw bad(['the link names no host']);
    const literal = classifyAddress(policy, host);
    let addresses: string[];
    if (literal.verdict !== 'refuse' || /^[0-9.]+$|:/.test(host)) addresses = [host];
    else {
      try { addresses = await lookup(host); } catch { throw bad([`the host ${host} could not be found (no address)`], { host }); }
      if (!addresses.length) throw bad([`the host ${host} could not be found (no address)`], { host });
    }
    let privateAddress: string | null = null;
    for (const a of addresses) {
      const v = classifyAddress(policy, a);
      if (v.verdict === 'refuse') { const r = ENGINE_JOB_FAILURES.linkRefused; throw new ApiError(422, r.code, r.message(host), { host, address: v.address, why: r.why }, r.hint); }
      if (v.verdict === 'private') privateAddress ??= v.address;
    }
    return { host, privateAddress };
  };
  const sequenceContext = (doc: ProjectDocument, then: EngineThen | undefined) => {
    const seq = doc.sequences[thenSequence(then) ?? doc.mainSequenceId] ?? doc.sequences[doc.mainSequenceId]!;
    return { width: seq.format?.width ?? doc.settings.width, height: seq.format?.height ?? doc.settings.height, fps: doc.settings.frameRate };
  };
  const readBlob = (hash: string): Buffer | null => { try { return fs.readFileSync(store.blobPath(hash)); } catch { return null; } };

  return {
    async list(_p) { return { engines: await runner.list() }; },
    recipes(_p) { return { recipes: ENGINE_RECIPES }; },
    async run(p, projectId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'job');
      const doc = store.getProject(projectId).doc;
      let req: EngineRunRequest, recipe: { id: string; version: number } | undefined;
      const asRecipe = EngineRecipeRunRequestSchema.safeParse(body);
      if (asRecipe.success) {
        const x = expandRecipe(asRecipe.data, { ...sequenceContext(doc, asRecipe.data.then), asset: (id) => (Object.hasOwn(doc.assets, id) ? doc.assets[id] : undefined) });
        if (!x) throw engineError('unknownRecipe', { recipe: asRecipe.data.recipe.id, recipes: ENGINE_RECIPES.map((r) => r.id) });
        if (x.problems.length) throw bad(x.problems, { recipe: x.recipe.id });
        req = parse(EngineRunRequestSchema, x.request);
        recipe = x.recipe;
      } else req = parse(EngineRunRequestSchema, body);
      const checked = runProblems(req, doc, { enginesTest: opts.enginesTest });
      if (checked.unknownEngine) throw engineError('unknownEngine', { engine: req.engine });
      if (checked.problems.length) throw bad(checked.problems);
      const warnings = scanWarnings(req);
      capacity(p);
      starting.push(p.actor);
      let jobId: string;
      try {
        ({ jobId } = await runner.start(p, projectId, req, { ...(recipe ? { recipe } : {}), warnings }));
      } finally { starting.splice(starting.indexOf(p.actor), 1); }
      if (req.then) watchThen(p, projectId, jobId, req.then, req.primary);
      return { jobId, warnings };
    },
    async link(p, projectId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'job');
      const req = parse(EngineLinkRequestSchema, body);
      const { host, privateAddress } = await checkLinkAddress(req.url);
      capacity(p);
      starting.push(p.actor);
      let jobId: string;
      try { ({ jobId } = await runner.startLink(p, projectId, req)); } finally { starting.splice(starting.indexOf(p.actor), 1); }
      const warnings: SubmitWarning[] = [{ why: ENGINE_WARNINGS.linkUnchecked.why, message: ENGINE_WARNINGS.linkUnchecked.message() }];
      if (isYouTubeHost(host)) warnings.push(youTubeTermsWarning());
      const sourceWarnings: SourceWarning[] = privateAddress ? [{ code: 'link_private_network', termIds: [], message: `the link leads to a home-network address (${host})` }] : [];
      return { jobId, warnings, ...(sourceWarnings.length ? { sourceWarnings } : {}) };
    },
    report(p, projectId, jobId) {
      project(p, projectId);
      const r = ownRun(p, projectId, jobId);
      const a = autoApply.get(jobId);
      return a && !r.autoApply ? { ...r, autoApply: a } : r;
    },
    log(p, projectId, jobId) { project(p, projectId); ownRun(p, projectId, jobId); return runner.log(projectId, jobId); },
    logPage(p, projectId, jobId, q) {
      project(p, projectId);
      ownRun(p, projectId, jobId);
      const f = runner.log(projectId, jobId);
      return logPageOf(fs.readFileSync(f.path, 'utf8'), q);
    },
    output(p, projectId, jobId, name) { project(p, projectId); ownRun(p, projectId, jobId); return runner.output(projectId, jobId, name); },
    still(p, projectId, jobId, name, index) {
      project(p, projectId);
      if (index !== 0 && index !== 1 && index !== 2) throw engineError('noOutput', { index });
      ownRun(p, projectId, jobId);
      return runner.still(projectId, jobId, name, index);
    },
    async apply(p, projectId, jobId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'edit');
      const req = parse(EngineApplyRequestSchema, body ?? {});
      ownRun(p, projectId, jobId);
      const r = await runner.apply(p, projectId, jobId, req);
      const warnings = [...r.warnings];
      if (r.output.unlinkedClipIds?.length && !warnings.some((w) => w.why === ENGINE_WARNINGS.soundUnlinked.why)) warnings.push({ why: ENGINE_WARNINGS.soundUnlinked.why, message: ENGINE_WARNINGS.soundUnlinked.message(r.output.unlinkedClipIds.join(', ')) });
      return { ...r, warnings };
    },
    dismiss(p, projectId, jobId) { project(p, projectId); ownRun(p, projectId, jobId); runner.dismiss(projectId, jobId, p.actor); return { dismissed: true }; },
    recipe(p, projectId, assetId) {
      project(p, projectId);
      const doc = store.getProject(projectId).doc;
      const asset = Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId]! : undefined;
      const record = asset?.provenance.engine;
      if (!asset || !record) throw engineError('noRecipe', { assetId });
      return recipeOf(assetId, asset.name, record, doc, readBlob);
    },
    cancel(p, jobId) {
      const j = store.getJob(jobId);
      if (j.type !== ENGINE_JOB_TYPE) throw engineError('jobNotFound', { jobId });
      ownRun(p, j.projectId, jobId);
      return runner.cancel(jobId, p.actor);
    },
  };
}

/**
 * What the project's event stream adds to an engine.run job event (http.ts /events): the project, the submitter, the run's name and
 * its engine, so the web's «הרצות אחרונות» lists runs an agent started (web engines.logic.ts noteEngineJob reads exactly these).
 * Nothing for other job types; never the script, the inputs or the command.
 */
export function engineJobEventFields(j: { type?: string; projectId?: string; actor?: string; input?: unknown }): { projectId: string; actor: string; name: string; engine: string } | null {
  if (j.type !== ENGINE_JOB_TYPE) return null;
  const input = (j.input ?? {}) as { name?: unknown; engine?: unknown };
  return { projectId: String(j.projectId ?? ''), actor: String(j.actor ?? ''), name: typeof input.name === 'string' ? input.name.slice(0, 80) : '', engine: typeof input.engine === 'string' ? input.engine : '' };
}

/** One page of a log text (EngineViewQuerySchema: logFrom a line index, negative from the end; logLines ≤ viewLogLines; cut to viewLogChars). */
export function logPageOf(text: string, q: EngineViewQuery): EngineLogPage {
  const all = text.length ? text.replace(/\n$/, '').split('\n') : [];
  const want = Math.min(q.logLines ?? ENGINE_LIMITS.viewLogLines, ENGINE_LIMITS.viewLogLines);
  if (q.logFrom === undefined) {
    // the default page is the END of the log: the last lines (at most `want`) that fit the character budget
    const lines: string[] = [];
    let chars = 0, cut = false;
    for (let i = all.length - 1; i >= 0 && lines.length < want; i--) {
      const line = all[i]!;
      if (chars + line.length + 1 > ENGINE_LIMITS.viewLogChars) { if (lines.length === 0) lines.unshift(line.slice(-ENGINE_LIMITS.viewLogChars)); cut = true; break; }
      lines.unshift(line); chars += line.length + 1;
    }
    return { from: all.length - lines.length, lines, totalLines: all.length, next: null, cut };
  }
  const raw = q.logFrom;
  const from = Math.max(0, Math.min(all.length, raw < 0 ? all.length + raw : raw));
  const lines: string[] = [];
  let chars = 0, cut = false;
  for (let i = from; i < Math.min(all.length, from + want); i++) {
    const line = all[i]!;
    if (chars + line.length + 1 > ENGINE_LIMITS.viewLogChars) {
      if (lines.length === 0) { lines.push(line.slice(0, ENGINE_LIMITS.viewLogChars)); }
      cut = true; break;
    }
    lines.push(line); chars += line.length + 1;
  }
  const end = from + lines.length;
  return { from, lines, totalLines: all.length, next: end < all.length ? end : null, cut };
}

/** The run request an engine record makes again (GET …/engines/assets/:assetId/recipe; C1 note: missing inputs are named, not refused). */
export function recipeOf(assetId: string, name: string, record: EngineRecord, doc: ProjectDocument, readBlob: (hash: string) => Buffer | null): EngineAssetRecipe {
  const missing: string[] = [];
  const need = (hash: string, what: string): string => {
    const b = readBlob(hash);
    if (!b) throw engineError('noRecipe', { assetId, missing: what, sha256: hash, reason: `the ${what} of this result is no longer in storage` });
    return b.toString('utf8');
  };
  const inputs: Record<string, EngineInput> = {};
  for (const [n, inp] of Object.entries(record.inputs)) {
    if ('assetId' in inp) { if (!Object.hasOwn(doc.assets, inp.assetId)) missing.push(n); inputs[n] = { assetId: inp.assetId }; }
    else if ('textSha256' in inp) { const b = readBlob(inp.textSha256); if (!b) missing.push(n); inputs[n] = { text: b ? b.toString('utf8') : '', ext: inp.ext }; }
    else inputs[n] = { font: inp.font };
  }
  let args: string[] | undefined;
  if (record.argsSha256) {
    const parsed: unknown = JSON.parse(need(record.argsSha256, 'argument template'));
    if (!Array.isArray(parsed) || !parsed.every((x) => typeof x === 'string')) throw engineError('noRecipe', { assetId, reason: 'the stored argument template is not a list of strings' });
    args = parsed;
  }
  const rec = record.recipe;
  const values = rec ? ('values' in rec ? rec.values : JSON.parse(need(rec.valuesSha256, 'recipe values')) as Record<string, string>) : undefined;
  const request: EngineRunRequest = {
    engine: record.engine, mode: record.mode, name: name.slice(0, 80) || record.output,
    ...(record.scriptSha256 ? { script: need(record.scriptSha256, 'script') } : {}),
    ...(args ? { args } : {}),
    inputs, outputs: record.outputs, primary: record.output,
    ...(rec && values ? { recipe: { id: rec.id, values } } : {}),
    then: { replaceAssetId: assetId },
  };
  return { assetId, record, request, missingInputs: missing };
}

/** A still made smaller for an agent's answer (view_engine_run: scale 0.25 by the FFmpeg the server already uses); the original when that fails. */
export async function scalePng(png: Buffer, scale: number, ffmpeg = 'ffmpeg'): Promise<Buffer> {
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    let child: ReturnType<typeof spawn>;
    try { child = spawn(ffmpeg, ['-hide_banner', '-v', 'error', '-f', 'image2pipe', '-c:v', 'png', '-i', 'pipe:0', '-vf', `scale=trunc(iw*${scale}/2)*2:-2`, '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); } catch { resolve(png); return; }
    child.stdout!.on('data', (b: Buffer) => out.push(b));
    child.on('error', () => resolve(png));
    child.on('close', (code) => resolve(code === 0 && out.length ? Buffer.concat(out) : png));
    child.stdin!.on('error', () => { /* the child ended first */ });
    child.stdin!.end(png);
  });
}

/** Registers the routes and returns their service: createApp hands it to the MCP endpoint (mcp.ts bindEngines), so REST and MCP share one runner. */
export function registerEngineRoutes(app: EngineApp, deps: EngineRouteDeps): EngineService {
  const { store, gov, need } = deps;
  const svc = createEngineService(store, gov, deps.runner ?? notBuiltEngineRunner, { enginesTest: deps.cfg.enginesTest, ...(deps.serverMode ? { serverMode: deps.serverMode } : {}) });
  const P = '/api/v1/projects/:id';
  const json = async (c: { req: { json: () => Promise<unknown> } }) => c.req.json().catch(() => undefined);
  const stream = (path: string) => Readable.toWeb(fs.createReadStream(path)) as unknown as ReadableStream<Uint8Array>;

  app.get('/api/v1/engines', async (c) => { const p = need(c, 'observe'); return c.json(await svc.list(p)); });
  app.get('/api/v1/engines/recipes', (c) => { const p = need(c, 'observe'); return c.json(svc.recipes(p)); });
  app.post(`${P}/engines/runs`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.run(p, c.req.param('id'), await json(c)), 202); });
  app.post(`${P}/engines/link`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.link(p, c.req.param('id'), await json(c)), 202); });
  app.get(`${P}/engines/runs/:jobId`, (c) => { const p = need(c, 'observe'); return c.json(svc.report(p, c.req.param('id'), c.req.param('jobId'))); });
  app.get(`${P}/engines/runs/:jobId/log`, (c) => {
    const p = need(c, 'observe');
    const f = svc.log(p, c.req.param('id'), c.req.param('jobId'));
    // the engine's own output names this machine's folders (its run folder is in the data folder): placeholders instead (pathScrub.ts);
    // the log is at most ENGINE_LIMITS.logBytes (32 MiB), so it is read whole
    const text = Buffer.from(scrubPaths(fs.readFileSync(f.path, 'utf8')), 'utf8');
    return c.body(new Uint8Array(text), 200, engineOutputHeaders({ kind: 'log', name: `log-${c.req.param('jobId')}`, download: c.req.query('download') === '1' }, text.length));
  });
  app.get(`${P}/engines/runs/:jobId/output/:name`, (c) => {
    const p = need(c, 'observe');
    const f = svc.output(p, c.req.param('id'), c.req.param('jobId'), c.req.param('name'));
    return c.body(stream(f.path), 200, engineOutputHeaders({ kind: f.kind, ext: f.ext, name: c.req.param('name') }, f.bytes));
  });
  app.get(`${P}/engines/runs/:jobId/output/:name/still/:index`, (c) => {
    const p = need(c, 'observe');
    const raw = c.req.param('index');
    const { png } = svc.still(p, c.req.param('id'), c.req.param('jobId'), c.req.param('name'), /^[0-2]$/.test(raw) ? Number(raw) : -1);
    return c.body(new Uint8Array(png), 200, engineOutputHeaders({ kind: 'still' }, png.length));
  });
  app.post(`${P}/engines/runs/:jobId/apply`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.apply(p, c.req.param('id'), c.req.param('jobId'), await json(c))); });
  app.post(`${P}/engines/runs/:jobId/dismiss`, (c) => { const p = need(c, 'edit'); return c.json(svc.dismiss(p, c.req.param('id'), c.req.param('jobId'))); });
  app.get(`${P}/engines/assets/:assetId/recipe`, (c) => { const p = need(c, 'observe'); return c.json(svc.recipe(p, c.req.param('id'), c.req.param('assetId'))); });
  return svc;
}
/** Retry-After of engine_busy, a polling interval (not an estimate). W2 uses it with ENGINE_LIMITS.queuedPerCredential / queuedTotal. */
export const ENGINE_BUSY_RETRY_SECONDS = 15;
export const ENGINE_QUEUE_LIMITS = { perCredential: ENGINE_LIMITS.queuedPerCredential, total: ENGINE_LIMITS.queuedTotal } as const;
