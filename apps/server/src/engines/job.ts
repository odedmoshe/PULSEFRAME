/**
 * The durable job `engine.run` («מנועים», wave 8 engines W1; contract.ts RULES, plan §3.4 as corrected by verify C3, C5–C13).
 *
 * - A run: the script, the argument template and every text input are stored as blobs AT SUBMIT (C7), so the row's input holds hashes.
 *   The run holds the compute lane for its whole length (lane.ts; the report says how long it waited), stages its folder (folders.ts),
 *   spawns the engine (run.ts) with the minimal environment (env.ts), checks the outputs (validate.ts, timed apart: checkSeconds), stores
 *   them and their stills as blobs, and keeps the result in the job row until it is applied or dismissed (storage.ts jobPins).
 * - Facts fail the run (ENGINE_JOB_FAILURES, keys on the wire as `why`, the row's `code` too); the rest are warnings (ENGINE_WARNINGS).
 *   A failed or canceled row names only its log blob; the failure quotes the last ENGINE_LIMITS.logTailLines lines of the log.
 * - After success OR failure the run folder is removed, keeping only log.txt until it is stored as a blob (C6).
 * - Cancel: the tree is killed, the folder removed, the log kept, status canceled. Shutdown: running engines are killed and their rows
 *   left running; recover() at the next start fails them engine_restarted (never run again) and kills a recorded process group only when
 *   its pid still has the recorded start time (C5).
 * - `then` is applied by the routes' watcher (W2) as the submitter; apply() here builds each output's asset with its engine record and
 *   commits apply_engine_result in ONE transaction (the op body is W2's).
 * - A link import (startLink) is a run of the yt-dlp engine with the server's fixed command (core YTDLP_ARGV); the runner watches out/
 *   and kills the tree at the download limit, then hands the file to the injected EngineLinkImporter inside the job.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  ENGINE_DESCRIPTOR_VERSION, ENGINE_JOB_FAILURES, ENGINE_JOB_TYPE, ENGINE_LIMITS, ENGINE_OP, ENGINE_V, ENGINE_WARNINGS, YTDLP_ARGV,
  engineGraphArgv, engineInputFile, engineOutputFile, frameOf, sequenceDuration, substituteArgs, type ApplyEngineResultArgs, type ApplyEngineResultOutput,
  type EngineApplyRequest, type EngineJobFailure, type EngineJobReport, type EngineLinkRequest, type EngineMode, type EngineOutput, type EngineRecord,
  type EngineRunOutput, type EngineRunRequest, type EngineStage, type EngineThen, type EngineWarning, type EngineWarningKey, type EngineJobFailureKey,
} from '@pulseframe/core';
import type { ComputeLane } from '../aiContracts.ts';
import type { Config } from '../config.ts';
import type { Principal } from '../governance.ts';
import { ConformError } from '../ingest.ts';
import { assertStorageRoom, freeDiskBytes } from '../storage.ts';
import { ApiError, type JobRow, type Store } from '../store.ts';
import { engineError, type EngineLinkImporter } from './contract.ts';
import type { DetectedEngine, EngineDetector } from './detect.ts';
import { enginesEnv } from './env.ts';
import { assetExt, catalogueFontFiles, enginesRoot, makeRunFolder, removeRunFolder, runDirOf, sameDevice, sha256File, storeBytesBlob, storeFileBlob } from './folders.ts';
import { killIfSame, type EngineProcessId, type EngineSpawner } from './kill.ts';
import { EngineLog, runEngineProcess, type EngineSpawn } from './run.ts';
import { checkOutputs, type CheckWarning } from './validate.ts';

type WarningOut = { why: EngineWarning; message: string; at?: number };
export interface EngineFailureOut { code: string; why: EngineJobFailure; message: string; hint: string; detail?: string; logTail?: string[] }
const msg = (row: { message: (...a: never[]) => string }, args: readonly unknown[]): string => (row.message as (...x: unknown[]) => string)(...args);
/** A warning as the wire carries it: `why` is the row's code (core EngineWarning), looked up by its key. */
export const engineWarn = (k: EngineWarningKey, ...a: unknown[]): WarningOut => ({ why: ENGINE_WARNINGS[k].why, message: msg(ENGINE_WARNINGS[k], a) });
/** A failure as the wire carries it: `why` is the row's code (core EngineJobFailure), looked up by its key. */
export const engineFail = (k: EngineJobFailureKey, a: readonly unknown[] = [], detail?: string): EngineFailureOut => {
  const r = ENGINE_JOB_FAILURES[k];
  return { code: r.code, why: r.why, message: msg(r, a), hint: r.hint, ...(detail ? { detail: detail.slice(0, 600) } : {}) };
};
class JobFailure extends Error { constructor(readonly out: EngineFailureOut) { super(out.message); } }

/** An input as the job row keeps it: text inputs by their blob (C7). */
export type EngineJobInputValue = { assetId: string } | { textSha256: string; ext: string; bytes: number } | { font: string };
/** What the job row's input holds. */
export interface EngineJobInput {
  engine: string; mode: EngineMode; name: string; seconds: number;
  scriptSha256?: string; scriptBytes?: number;
  /** argv mode: the argument template BEFORE substitution, a JSON array blob (C8) */ argsSha256?: string; argCount?: number;
  inputs: Record<string, EngineJobInputValue>;
  outputs: EngineOutput[]; primary?: string; then?: EngineThen;
  recipe?: { id: string; version: number; values: Record<string, string> };
  submittedKind: Principal['kind'];
  /** warnings found at submit (the scan; W2's route) */ warnings: WarningOut[];
  /** a link import (the yt-dlp engine's fixed command) */ link?: { url: string; name?: string; then?: EngineLinkRequest['then'] };
}
/** What a finished run's row output holds (failed rows: logSha256 and the timings only). */
export interface EngineJobOutput {
  outputs: EngineRunOutput[]; warnings: WarningOut[]; logSha256: string; seconds: number; checkSeconds: number;
  stills: Record<string, string[]>; waitedSeconds: number;
  engineVersion: string; engineSha256: string | null; graphInputs?: string[];
  /** the record inputs (fonts with their files) */ recordInputs: EngineRecord['inputs'];
  /** link import: the asset the importer made */ assetId?: string;
  /** what `then` came to, kept by the service so a restart does not lose it (a final outcome only: applied or refused) */ autoApply?: NonNullable<EngineJobReport['autoApply']>;
}

export interface EngineJobsDeps {
  store: Store; lane: ComputeLane; cfg: Pick<Config, 'dataDir' | 'enginesDir' | 'enginesExtraEnv'>;
  detector: EngineDetector;
  importLink?: EngineLinkImporter;
  /** the download limit of a link import in bytes (core sourcesMaxBytes; null = none of its own) */ linkMaxBytes?: () => number | null;
  /** seams for tests (labelled where used) */
  spawn?: EngineSpawn; spawner?: EngineSpawner; rename?: (a: string, b: string) => void; platform?: NodeJS.Platform;
  serverEnv?: Readonly<Record<string, string | undefined>>;
}

const ACTIVE = ['queued', 'running', 'cancel-requested'];
const STAGES: readonly EngineStage[] = ['queued', 'staging', 'running', 'checking', 'importing', 'done'];
const isMedia = (o: Pick<EngineOutput, 'kind'>) => o.kind !== 'json';

export class EngineJobs {
  private running = new Map<string, AbortController>();
  private runs = new Set<Promise<void>>();
  private stopping = false;
  constructor(private readonly d: EngineJobsDeps) {}

  get root(): string { return enginesRoot(this.d.cfg); }
  private get platform(): NodeJS.Platform { return this.d.platform ?? process.platform; }

  // ------------------------------------------------------------------ submit
  /** Store the script, the argument template and the text inputs as blobs, create the row and start it (the route checked the request). */
  start(p: Principal, projectId: string, req: EngineRunRequest, meta: { recipe?: { id: string; version: number }; warnings: WarningOut[] }): { jobId: string } {
    const store = this.d.store;
    const inputs: Record<string, EngineJobInputValue> = {};
    for (const [name, v] of Object.entries(req.inputs ?? {})) {
      if ('text' in v) { const b = Buffer.from(v.text, 'utf8'); inputs[name] = { textSha256: storeBytesBlob(store, b, 'text/plain; charset=utf-8'), ext: v.ext, bytes: b.length }; }
      else inputs[name] = v;
    }
    const script = req.script !== undefined && req.mode !== 'argv' ? Buffer.from(req.script, 'utf8') : null;
    const args = req.mode === 'argv' ? Buffer.from(JSON.stringify(req.args ?? []), 'utf8') : null;
    const input: EngineJobInput = {
      engine: req.engine, mode: req.mode, name: req.name, seconds: req.seconds ?? ENGINE_LIMITS.defaultSeconds,
      ...(script ? { scriptSha256: storeBytesBlob(store, script, 'text/plain; charset=utf-8'), scriptBytes: script.length } : {}),
      ...(args ? { argsSha256: storeBytesBlob(store, args, 'application/json'), argCount: (req.args ?? []).length } : {}),
      inputs, outputs: req.outputs, ...(req.primary ? { primary: req.primary } : {}), ...(req.then ? { then: req.then } : {}),
      ...(req.recipe ? { recipe: { id: req.recipe.id, version: meta.recipe?.version ?? 1, values: req.recipe.values } } : {}),
      submittedKind: p.kind, warnings: meta.warnings,
    };
    return this.create(projectId, p.actor, input);
  }
  /** A link import: a run of the yt-dlp engine with the server's fixed command (the route checked the address). */
  startLink(p: Principal, projectId: string, req: EngineLinkRequest): { jobId: string } {
    let host = req.url;
    try { host = new URL(req.url).host; } catch { /* the route checked it */ }
    const input: EngineJobInput = {
      engine: 'yt-dlp', mode: 'argv', name: (req.name ?? host).slice(0, 80), seconds: 3_600, inputs: {}, outputs: [],
      submittedKind: p.kind, warnings: [], link: { url: req.url, ...(req.name ? { name: req.name } : {}), ...(req.then ? { then: req.then } : {}) },
    };
    return this.create(projectId, p.actor, input);
  }
  private create(projectId: string, actor: string, input: EngineJobInput): { jobId: string } {
    const job = this.d.store.createJob(projectId, ENGINE_JOB_TYPE, actor, input);
    this.d.store.updateJob(job.id, { stage: 'queued', output: { progress: null, warnings: input.warnings } });
    const r = this.run(job.id).catch(() => {});
    this.runs.add(r); void r.finally(() => this.runs.delete(r));
    return { jobId: job.id };
  }

  // ------------------------------------------------------------------ cancel, dismiss, stop, recover
  cancel(jobId: string, actor: string): { jobId: string; status: string; outcome: string } {
    const j = this.d.store.getJob(jobId);
    if (['succeeded', 'failed', 'canceled'].includes(j.status)) return { jobId, status: j.status, outcome: 'already-finished' };
    const ac = this.running.get(jobId);
    this.d.store.updateJob(jobId, { status: 'cancel-requested', output: { ...j.output, cancel: { by: actor } } });
    if (ac) { ac.abort(new Error('canceled')); return { jobId, status: 'cancel-requested', outcome: 'interrupt-requested' }; }
    this.d.store.updateJob(jobId, { status: 'canceled', stage: null, error: engineFail('canceled') });
    return { jobId, status: 'canceled', outcome: 'removed-from-queue' };
  }
  dismiss(jobId: string, actor: string): void {
    const j = this.d.store.getJob(jobId);
    if (ACTIVE.includes(j.status)) this.cancel(jobId, actor);
    const now = this.d.store.getJob(jobId);
    this.d.store.updateJob(jobId, { output: { ...now.output, dismissed: true, dismissedBy: actor } });
  }
  /** Wait for the runs started so far to end (tests). */
  async idle(): Promise<void> { while (this.runs.size) await Promise.allSettled([...this.runs]); }
  /** Server shutdown: running engines are killed (tree) and their rows left as they are, for recover() at the next start. */
  async stop(): Promise<void> {
    this.stopping = true;
    for (const ac of this.running.values()) ac.abort(new Error('shutdown'));
    await Promise.allSettled([...this.runs]);
  }
  /**
   * Runs cut off by a restart end failed engine_restarted (never run again). A recorded process group is killed only when its pid still
   * has the recorded start time; the run folder is removed, its log stored first.
   */
  async recover(): Promise<number> {
    let n = 0;
    for (const j of this.d.store.openJobs(ENGINE_JOB_TYPE)) {
      const rec = j.output?.pid as EngineProcessId | undefined;
      const killed = rec ? await killIfSame(rec, this.d.spawner) : undefined;
      let logSha256: string | undefined;
      let dir: string | null = null;
      try { dir = runDirOf(this.root, j.id); } catch { /* not an ASCII id: no folder */ }
      if (dir) {
        const log = path.join(dir, 'log.txt');
        if (fs.existsSync(log)) {
          try { fs.appendFileSync(log, `[log] the editor restarted during this run; recovery: ${killed ?? 'no process recorded'}\n`); logSha256 = (await storeFileBlob(this.d.store, log, 'text/plain; charset=utf-8')).sha256; } catch { /* kept on disk */ }
        }
        try { removeRunFolder(dir, logSha256 ? [] : ['log.txt']); } catch { /* the collector of a later start */ }
      }
      this.d.store.updateJob(j.id, { status: 'failed', stage: null, output: { ...(logSha256 ? { logSha256 } : {}), ...(killed ? { recovery: killed } : {}) }, error: engineFail('restarted') });
      n++;
    }
    return n;
  }

  // ------------------------------------------------------------------ reading
  report(j: JobRow): EngineJobReport {
    const o = j.output ?? {}; const input = j.input as EngineJobInput;
    const status = j.status === 'cancel-requested' ? 'running' : (j.status as EngineJobReport['status']);
    const stage = (j.status === 'succeeded' ? 'done' : STAGES.includes(j.stage as EngineStage) ? j.stage : 'queued') as EngineStage;
    const e = j.error && j.status !== 'succeeded' ? j.error as EngineFailureOut : null;
    return {
      jobId: j.id, status, stage, engine: input.engine, mode: input.mode, name: input.name, submittedBy: j.actor,
      progress: o.progress ?? null,
      ...(typeof o.waitedSeconds === 'number' ? { waitedSeconds: o.waitedSeconds } : {}),
      ...(o.outputs ? { outputs: o.outputs } : {}),
      warnings: (o.warnings ?? input.warnings ?? []) as WarningOut[],
      ...(e ? { failure: { why: e.why, message: e.message, hint: e.hint, ...(e.logTail ? { logTail: e.logTail } : {}) } } : {}),
      ...(o.logSha256 ? { logSha256: o.logSha256 } : {}),
      ...(o.appliedAssetIds ? { appliedAssetIds: o.appliedAssetIds } : {}),
      ...(o.autoApply ? { autoApply: o.autoApply } : {}),
      ...(typeof o.seconds === 'number' ? { seconds: o.seconds } : {}),
      ...(typeof o.checkSeconds === 'number' ? { checkSeconds: o.checkSeconds } : {}),
    };
  }
  /** The log: the stored blob once there is one, else the live log.txt of a running job. */
  logFile(j: JobRow): { path: string; bytes: number } {
    const sha = j.output?.logSha256 as string | undefined;
    const p = sha ? this.d.store.blobPath(sha) : path.join(runDirOf(this.root, j.id), 'log.txt');
    let bytes: number;
    try { bytes = fs.statSync(p).size; } catch { throw engineError('noOutput', { jobId: j.id, log: 'none yet' }); }
    return { path: p, bytes };
  }

  // ------------------------------------------------------------------ apply
  /** The arguments of apply_engine_result built from a finished job (never from caller pixels); unit-tested against the schemas. */
  applyArgs(j: JobRow, actor: string, req: EngineApplyRequest): ApplyEngineResultArgs {
    const o = j.output as EngineJobOutput; const input = j.input as EngineJobInput;
    const media = o.outputs.filter(isMedia);
    if (!media.length) throw engineError('noOutput', { jobId: j.id, media: 0 });
    const primary = req.primary ?? input.primary ?? media[0]!.name;
    const recipe = input.recipe ? (Buffer.byteLength(JSON.stringify(input.recipe.values)) <= ENGINE_LIMITS.recipeValuesInlineBytes
      ? { id: input.recipe.id, version: input.recipe.version, values: input.recipe.values }
      : { id: input.recipe.id, version: input.recipe.version, valuesSha256: storeBytesBlob(this.d.store, Buffer.from(JSON.stringify(input.recipe.values), 'utf8'), 'application/json') }) : undefined;
    const warningCodes = [...new Set(o.warnings.map((w) => ENGINE_WARNINGS[w.why as unknown as EngineWarningKey]?.why ?? w.why))].slice(0, 16);
    const now = new Date().toISOString();
    const assets = media.map((out) => {
      const m = out.meta as { describe: Record<string, unknown>; conform?: Record<string, unknown> };
      const record: EngineRecord = {
        v: ENGINE_V, engine: input.engine, engineVersion: o.engineVersion.slice(0, 80), engineSha256: o.engineSha256, descriptorVersion: ENGINE_DESCRIPTOR_VERSION, mode: input.mode,
        ...(input.scriptSha256 ? { scriptSha256: input.scriptSha256, scriptBytes: input.scriptBytes! } : {}),
        ...(input.argsSha256 ? { argsSha256: input.argsSha256, argCount: input.argCount ?? 0 } : {}),
        inputs: o.recordInputs, ...(o.graphInputs ? { graphInputs: o.graphInputs } : {}),
        outputs: input.outputs, output: out.name, ...(recipe ? { recipe } : {}),
        jobId: j.id, logSha256: o.logSha256, seconds: o.seconds, warnings: warningCodes,
      };
      const name = (media.length === 1 ? input.name : `${input.name} (${out.name})`).slice(0, 256);
      return { ...m.describe, name, contentHash: out.sha256, byteSize: out.bytes, provenance: { origin: 'generated', importedAt: now, importedBy: actor, engine: record }, ...(m.conform ? { conform: m.conform } : {}) } as Record<string, unknown>;
    });
    const then = req.then;
    return {
      assets, primary,
      ...('place' in then ? { place: then.place, ...(then.sequenceId ? { sequenceId: then.sequenceId } : {}) } : {}),
      ...('replaceAssetId' in then ? { replaceAssetId: then.replaceAssetId } : {}),
      ...('replaceClipId' in then ? { replaceClipId: then.replaceClipId } : {}),
    };
  }
  /** Commit apply_engine_result as `p` (one transaction, expectedRevision checked here, C3) and record the assets on the job. */
  async apply(p: Principal, j: JobRow, req: EngineApplyRequest): Promise<{ revision: number; output: ApplyEngineResultOutput; warnings: { why: EngineWarning; message: string }[] }> {
    if (j.status !== 'succeeded' || !j.output?.outputs || (j.input as EngineJobInput).link) throw engineError('jobNotDone', { jobId: j.id, status: j.status });
    if (j.output.appliedAssetIds && Object.keys(j.output.appliedAssetIds).length) throw engineError('alreadyApplied', { jobId: j.id, assetIds: j.output.appliedAssetIds });
    if (j.output.dismissed) throw engineError('jobNotDone', { jobId: j.id, dismissed: true });
    const args = this.applyArgs(j, p.actor, req);
    const c = this.d.store.commit({ projectId: j.projectId, actor: p.actor, allowInternal: true, label: `Engine: ${(j.input as EngineJobInput).name}`.slice(0, 120), ...(req.expectedRevision !== undefined ? { expectedRevision: req.expectedRevision } : {}), ops: [{ op: ENGINE_OP, args }] });
    const output = c.results[0]!.output as unknown as ApplyEngineResultOutput;
    const now = this.d.store.getJob(j.id);
    this.d.store.updateJob(j.id, { output: { ...now.output, appliedAssetIds: output.assetIds, appliedBy: p.actor, appliedRevision: c.revision } });
    const warnings = output.unlinkedClipIds?.length ? [engineWarn('soundUnlinked', output.unlinkedClipIds.join(', '))] : [];
    return { revision: c.revision, output, warnings };
  }

  // ------------------------------------------------------------------ the run
  private async run(jobId: string): Promise<void> {
    const store = this.d.store;
    const ac = new AbortController();
    this.running.set(jobId, ac);
    const input = store.getJob(jobId).input as EngineJobInput;
    const set = (patch: Parameters<Store['updateJob']>[1]) => { const cur = store.getJob(jobId); store.updateJob(jobId, { ...patch, ...(patch.output ? { output: { ...cur.output, ...(patch.output as object) } } : {}) }); };
    const queuedAt = Date.now();
    let release: (() => void) | null = null;
    let dir: string | null = null;
    let log: EngineLog | null = null;
    let waitedSeconds = 0;
    let engineSeconds = 0;
    let success: Omit<EngineJobOutput, 'logSha256'> | null = null;
    let failure: EngineFailureOut | null = null;
    try {
      release = await this.d.lane.acquire(`engine.run ${jobId}`, ac.signal);
      waitedSeconds = Math.round((Date.now() - queuedAt) / 100) / 10;
      if (ac.signal.aborted) throw new JobFailure(engineFail('canceled'));
      set({ status: 'running', stage: 'staging', output: { waitedSeconds } });
      const det = await this.d.detector.get(input.engine);
      if (!det || det.info.state === 'not_installed' || det.info.state === 'planned' || !det.program) throw new JobFailure(engineFail('notInstalled', [input.engine]));
      if (det.info.state === 'not_working') throw new JobFailure(engineFail('notWorking', [input.engine], det.info.problem));
      if (!input.link && !det.info.modes.includes(input.mode)) throw new JobFailure(engineFail('modeNotOffered', [input.engine, input.mode]));
      const folder = makeRunFolder(this.root, jobId, input.engine);
      dir = folder.dir;
      log = new EngineLog(path.join(dir, 'log.txt'));
      // a link import lets go of the lane before the import queue takes over: a file it converts takes the lane itself (else a deadlock)
      const letGoOfLane = () => { release?.(); release = null; };
      const r = input.link ? await this.runLink(jobId, input, det, folder, log, ac.signal, set, letGoOfLane) : await this.runEngine(jobId, input, det, folder, log, ac.signal, set);
      engineSeconds = r.seconds;
      success = { ...r.output, waitedSeconds, warnings: [...input.warnings, ...(waitedSeconds >= 1 ? [engineWarn('waited', Math.round(waitedSeconds))] : []), ...r.output.warnings] };
    } catch (e) {
      if (this.stopping) { log?.close(); return; } // the row stays running: recover() at the next start
      const canceled = ac.signal.aborted || store.getJob(jobId).status === 'cancel-requested';
      failure = canceled ? engineFail('canceled')
        : e instanceof JobFailure ? e.out
        : e instanceof ConformError && e.kind === 'canceled' ? engineFail('canceled')
        : e instanceof ApiError && e.status === 507 ? engineFail('notEnoughDisk', [Math.ceil(Number(e.details.neededBytes ?? 0) / 1e6), Math.floor(Math.max(0, Number(e.details.quotaBytes ?? 0) - Number(e.details.usedBytes ?? 0)) / 1e6)], e.message)
        : engineFail('exit', [-1], `${(e as Error)?.message ?? e}`);
      if (failure.why !== 'engine_canceled' && e && !(e instanceof JobFailure)) log?.line(`[log] ${String((e as Error)?.stack ?? e).split('\n').slice(0, 3).join(' | ')}`);
    } finally {
      release?.();
      this.running.delete(jobId);
    }
    // the log is stored as a blob; then the run folder goes (keeping log.txt only if it could not be stored)
    let logSha256: string | undefined;
    if (log && dir) {
      if (failure) log.line(`[log] failed: ${failure.code} — ${failure.message}${failure.detail ? ` (${failure.detail})` : ''}`);
      const tail = log.lastTail();
      log.close();
      try { logSha256 = (await storeFileBlob(store, path.join(dir, 'log.txt'), 'text/plain; charset=utf-8')).sha256; } catch { /* kept on disk below */ }
      if (failure && failure.why !== 'engine_canceled') failure.logTail = tail;
      try { removeRunFolder(dir, logSha256 ? [] : ['log.txt']); } catch { /* removal retried already; left for a later start */ }
    }
    if (success && logSha256) store.updateJob(jobId, { status: 'succeeded', stage: 'done', output: { ...store.getJob(jobId).output, ...success, logSha256, progress: store.getJob(jobId).output?.progress ?? null } });
    else {
      const f = failure ?? engineFail('exit', [-1], 'the log could not be stored');
      store.updateJob(jobId, { status: f.why === 'engine_canceled' ? 'canceled' : 'failed', stage: null, output: { ...(logSha256 ? { logSha256 } : {}), waitedSeconds, seconds: engineSeconds, warnings: input.warnings, ...(store.getJob(jobId).output?.pid ? { pid: store.getJob(jobId).output.pid } : {}) }, error: f });
    }
  }

  private envFor(det: DetectedEngine, folder: { dir: string; cacheDir: string }) {
    return enginesEnv({ platform: this.platform, serverEnv: this.d.serverEnv ?? process.env, runDir: folder.dir, cacheDir: folder.cacheDir, engineDir: path.dirname(det.program!), extraNames: this.d.cfg.enginesExtraEnv ?? [] });
  }
  private header(log: EngineLog, det: DetectedEngine, argv: string[], env: Record<string, string>, extra: string[]) {
    log.line(`[log] engine ${det.info.id} ${det.info.version ?? ''} at ${det.program}`.trim());
    log.line(`[log] digest ${det.sha256 ?? 'none (the labelled test stand-in)'}`);
    log.line(`[log] argv ${JSON.stringify(argv)}`);
    log.line(`[log] env names ${Object.keys(env).sort().join(' ')}`);
    for (const l of extra) log.line(`[log] ${l}`);
  }
  private progressSetter(set: (p: Parameters<Store['updateJob']>[1]) => void) {
    const started = Date.now(); let last = 0;
    return (p: { frame?: number; outTimeSeconds?: number; done?: number; total?: number }) => {
      if (Date.now() - last < 1000) return; last = Date.now();
      set({ output: { progress: { ...(p.frame !== undefined ? { frame: p.frame } : {}), ...(p.outTimeSeconds !== undefined ? { outTimeSeconds: p.outTimeSeconds } : {}), ...(p.done !== undefined ? { done: p.done, total: p.total } : {}), elapsedSeconds: Math.round((Date.now() - started) / 1000) } } });
    };
  }

  /** Stage, run, check and store one engine run. Throws JobFailure for a fact. */
  private async runEngine(jobId: string, input: EngineJobInput, det: DetectedEngine, folder: { dir: string; cacheDir: string }, log: EngineLog, signal: AbortSignal, set: (p: Parameters<Store['updateJob']>[1]) => void): Promise<{ seconds: number; output: Omit<EngineJobOutput, 'logSha256' | 'waitedSeconds'> }> {
    const store = this.d.store;
    const dir = folder.dir;
    const j = store.getJob(jobId);
    const { doc } = store.getProject(j.projectId);
    // ---- staging: inputs copied after the room check (inputs + 2× inputs), text from blobs, fonts from the catalogue
    const files: Record<string, { file: string }> = {};
    const inputExt: Record<string, string> = {};
    const inputDurations: Record<string, T.RationalTime> = {};
    const recordInputs: EngineRecord['inputs'] = {};
    let need = 0;
    const assets: [string, { contentHash: string; byteSize: number; mimeType: string; container: string; duration: T.RationalTime }][] = [];
    for (const [name, v] of Object.entries(input.inputs)) {
      if (!('assetId' in v)) continue;
      const a = Object.hasOwn(doc.assets, v.assetId) ? doc.assets[v.assetId] : undefined;
      if (!a || !fs.existsSync(store.blobPath(a.contentHash))) throw new JobFailure(engineFail('unknownInput', [name], v.assetId));
      assets.push([name, a]); need += a.byteSize;
    }
    for (const v of Object.values(input.inputs)) if ('textSha256' in v) need += v.bytes;
    if (need > 0) {
      assertStorageRoom(store, need * 3, 'stage the engine run\'s inputs');
      const free = freeDiskBytes(dir);
      if (free !== null && free < need * 3) throw new JobFailure(engineFail('notEnoughDisk', [Math.ceil((need * 3) / 1e6), Math.floor(free / 1e6)]));
    }
    for (const [name, a] of assets) {
      const ext = assetExt(a);
      const rel = engineInputFile(name, { assetId: '' }, ext)!;
      fs.copyFileSync(store.blobPath(a.contentHash), path.join(dir, rel));
      files[name] = { file: rel }; inputExt[name] = ext; inputDurations[name] = a.duration;
      recordInputs[name] = { assetId: (input.inputs[name] as { assetId: string }).assetId };
    }
    for (const [name, v] of Object.entries(input.inputs)) {
      if ('textSha256' in v) {
        const src = store.blobPath(v.textSha256);
        if (!fs.existsSync(src)) throw new JobFailure(engineFail('unknownInput', [name], 'the text was not kept'));
        const rel = `in/${name}.${v.ext}`;
        fs.copyFileSync(src, path.join(dir, rel));
        files[name] = { file: rel }; recordInputs[name] = { textSha256: v.textSha256, ext: v.ext, bytes: v.bytes };
      } else if ('font' in v) {
        const fonts = catalogueFontFiles(v.font);
        if (!fonts) throw new JobFailure(engineFail('unknownInput', [name], v.font));
        const recorded: { file: string; sha256: string }[] = [];
        for (const f of fonts) { fs.copyFileSync(f.path, path.join(dir, 'fonts', f.file)); recorded.push({ file: f.file, sha256: await sha256File(f.path) }); }
        files[name] = { file: 'fonts' }; recordInputs[name] = { font: v.font, files: recorded };
      }
    }
    // ---- the command
    const seqId = input.then && 'place' in input.then && input.then.sequenceId && doc.sequences[input.then.sequenceId] ? input.then.sequenceId : doc.mainSequenceId;
    const fr = frameOf(doc, seqId);
    const rate = doc.settings.frameRate;
    let argv: string[];
    let graphInputs: string[] | undefined;
    const outputs: Record<string, { file: string }> = Object.fromEntries(input.outputs.map((o) => [o.name, { file: engineOutputFile(o) }]));
    let scriptFile: string | undefined;
    if (input.scriptSha256) {
      const ext = input.mode === 'graph' ? 'txt' : det.descriptor.scriptExt ?? 'txt';
      scriptFile = `script.${ext}`;
      fs.copyFileSync(store.blobPath(input.scriptSha256), path.join(dir, scriptFile));
    }
    if (input.mode === 'argv') {
      const template = JSON.parse(fs.readFileSync(store.blobPath(input.argsSha256!), 'utf8')) as string[];
      const sub = substituteArgs(template, { inputs: files, outputs, ...(scriptFile ? { script: scriptFile } : {}), sequence: { width: fr.width, height: fr.height, fps: rate, frames: T.nearestFrameIndex(sequenceDuration(doc, seqId), rate) } });
      if ('problems' in sub) throw new JobFailure(engineFail('badPlaceholder', [sub.problems.map((x) => x.placeholder).join(', ')]));
      argv = det.info.id === 'ffmpeg' && !sub.argv.includes('-progress') ? ['-hide_banner', '-nostdin', '-progress', 'progress.txt', ...sub.argv] : sub.argv;
    } else if (input.mode === 'graph') {
      if (!scriptFile) throw new JobFailure(engineFail('outputMissing', ['script']));
      const reqLike = { inputs: Object.fromEntries(Object.entries(input.inputs).map(([n, v]) => [n, 'assetId' in v ? { assetId: v.assetId } : 'font' in v ? { font: v.font } : { text: '', ext: v.ext }])), outputs: input.outputs };
      const g = engineGraphArgv(reqLike, { ffmpegMajor: det.graphMajor ?? 6, inputExt });
      argv = g.argv; graphInputs = g.graphInputs;
    } else {
      argv = [scriptFile ?? 'script.json'];
    }
    const full = [...det.prefixArgs, ...argv];
    const env = this.envFor(det, folder);
    const onDataDrive = sameDevice(dir, store.tmpDir);
    this.header(log, det, full, env, [
      `script ${input.scriptSha256 ?? 'none'}`, `args template ${input.argsSha256 ?? 'none'}`,
      `inputs ${Object.entries(files).map(([n, f]) => `${n}=${f.file}`).join(' ') || 'none'}`,
      `run folder ${onDataDrive ? 'on the data folder\'s drive' : 'on another drive than the data folder: outputs are copied while hashed'}`,
    ]);
    // ---- run
    set({ stage: 'running' });
    const res = await runEngineProcess({ program: det.program!, argv: full, cwd: dir, env, seconds: input.seconds, signal, log, platform: this.platform,
      ...(this.d.spawn ? { spawn: this.d.spawn } : {}), ...(this.d.spawner ? { spawner: this.d.spawner } : {}),
      onPid: (rec) => set({ output: { pid: rec } }), onProgress: this.progressSetter(set) });
    log.line(`[log] ended: ${res.canceled ? 'canceled' : res.timedOut ? 'time limit' : res.spawnError ? `not started (${res.spawnError})` : `exit code ${res.code}${res.signal ? ` signal ${res.signal}` : ''}`} after ${res.seconds} s`);
    if (res.canceled) throw new JobFailure(engineFail('canceled'));
    if (res.timedOut) throw new JobFailure(engineFail('timeout', [input.seconds]));
    if (res.spawnError) throw new JobFailure(engineFail('notWorking', [input.engine], res.spawnError));
    if (res.code !== 0) throw new JobFailure(engineFail('exit', [res.code ?? -1], res.signal ?? undefined));
    // ---- check (timed apart)
    set({ stage: 'checking' });
    const checkStart = Date.now();
    const checked = await checkOutputs({ runDir: dir, outputs: input.outputs, inputDurations, rate, ...(det.info.id === 'ffmpeg' && det.program ? { ffmpeg: det.program } : {}), signal });
    const checkSeconds = Math.round((Date.now() - checkStart) / 100) / 10;
    log.line(`[log] checks took ${checkSeconds} s`);
    if (checked.failure) throw new JobFailure(engineFail(checked.failure.key, checked.failure.args, checked.failure.detail));
    const warnings = checked.warnings.map((w: CheckWarning) => engineWarn(w.key, ...w.args));
    for (const w of warnings) log.line(`[log] warning ${w.why}: ${w.message}`);
    // ---- store
    set({ stage: 'importing' });
    const runOutputs: EngineRunOutput[] = [];
    const stills: Record<string, string[]> = {};
    const rename = this.d.rename;
    for (const c of checked.outputs) {
      let conform: Record<string, unknown> | undefined;
      if (c.conform) {
        const orig = await storeFileBlob(store, c.conform.originalFile, 'application/octet-stream', { move: true, ...(rename ? { rename } : {}) });
        conform = c.conform.record(orig.sha256, orig.bytes);
      }
      const blob = await storeFileBlob(store, c.file, c.mime, { move: true, ...(rename ? { rename } : {}) });
      const shas = c.stills.map((s) => storeBytesBlob(store, fs.readFileSync(s), 'image/png'));
      if (shas.length) stills[c.name] = shas;
      runOutputs.push({ name: c.name, kind: c.kind, sha256: blob.sha256, bytes: blob.bytes,
        meta: { ext: path.extname(c.file).slice(1).toLowerCase() || c.ext, mime: c.mime, checks: c.checks, ...(c.meta ? { describe: c.meta } : {}), ...(conform ? { conform } : {}) },
        ...(shas.length ? { stills: shas } : {}) });
    }
    return { seconds: res.seconds, output: { outputs: runOutputs, warnings, seconds: res.seconds, checkSeconds, stills, engineVersion: det.info.version ?? '', engineSha256: det.sha256, ...(graphInputs ? { graphInputs } : {}), recordInputs } };
  }

  /** The link import: yt-dlp with the fixed command, the size watch, then the injected importer inside the job. */
  private async runLink(jobId: string, input: EngineJobInput, det: DetectedEngine, folder: { dir: string; cacheDir: string }, log: EngineLog, signal: AbortSignal, set: (p: Parameters<Store['updateJob']>[1]) => void, letGoOfLane: () => void): Promise<{ seconds: number; output: Omit<EngineJobOutput, 'logSha256' | 'waitedSeconds'> }> {
    const link = input.link!;
    const ffmpeg = await this.d.detector.get('ffmpeg');
    const max = this.d.linkMaxBytes?.() ?? null;
    const values: Record<string, string> = { '{max}': String(max ?? ''), '{ffmpeg}': ffmpeg?.program ?? 'ffmpeg', '{url}': link.url };
    const argv: string[] = [];
    for (let i = 0; i < YTDLP_ARGV.length; i++) {
      const a = YTDLP_ARGV[i]!;
      if (a === '--max-filesize' && max === null) { i++; continue; } // no limit of its own: the flag is left out (the disk reserve still holds)
      if (a === '--ffmpeg-location' && !ffmpeg?.program) { i++; continue; }
      argv.push(values[a] ?? a);
    }
    const env = this.envFor(det, folder);
    this.header(log, det, argv, env, [`link ${link.url}`, `download limit ${max === null ? 'none of its own' : `${max} bytes`}`]);
    set({ stage: 'running' });
    const outDir = path.join(folder.dir, 'out');
    const outBytes = () => { let n = 0; try { for (const f of fs.readdirSync(outDir)) { try { n += fs.statSync(path.join(outDir, f)).size; } catch { /* moved */ } } } catch { /* none */ } return n; };
    const res = await runEngineProcess({ program: det.program!, argv, cwd: folder.dir, env, seconds: input.seconds, signal, log, platform: this.platform,
      ...(this.d.spawn ? { spawn: this.d.spawn } : {}), ...(this.d.spawner ? { spawner: this.d.spawner } : {}),
      onPid: (rec) => set({ output: { pid: rec } }), onProgress: this.progressSetter(set),
      ...(max !== null ? { watch: () => (outBytes() > max ? 'too-large' : null) } : {}) });
    log.line(`[log] ended: ${res.stoppedBy ?? (res.canceled ? 'canceled' : res.timedOut ? 'time limit' : `exit code ${res.code}`)} after ${res.seconds} s`);
    if (res.stoppedBy === 'too-large') throw new JobFailure(engineFail('linkTooLarge', [Math.round((max ?? 0) / 1e6)]));
    if (res.canceled) throw new JobFailure(engineFail('canceled'));
    if (res.timedOut) throw new JobFailure(engineFail('timeout', [input.seconds]));
    if (res.spawnError) throw new JobFailure(engineFail('notWorking', [input.engine], res.spawnError));
    if (res.code !== 0) throw new JobFailure(engineFail('linkFailed', [], `exit code ${res.code}`));
    const media = fs.readdirSync(outDir).filter((f) => /^media\.[A-Za-z0-9]{1,8}$/.test(f) && !/\.(part|ytdl|json)$/i.test(f));
    if (media.length !== 1) throw new JobFailure(engineFail('linkFailed', [], media.length ? `several files: ${media.join(', ')}` : 'no file was written'));
    const file = path.join(outDir, media[0]!);
    let info: Record<string, unknown> | null = null;
    try { info = JSON.parse(fs.readFileSync(path.join(outDir, 'media.info.json'), 'utf8')) as Record<string, unknown>; } catch { /* none written */ }
    if (!this.d.importLink) throw new JobFailure(engineFail('linkFailed', [], 'the link importer is not built in this version'));
    set({ stage: 'importing' });
    letGoOfLane();
    const j = this.d.store.getJob(jobId);
    let imported: Awaited<ReturnType<EngineLinkImporter>>;
    try {
      imported = await this.d.importLink({ projectId: j.projectId, actor: j.actor, jobId, file, bytes: fs.statSync(file).size, info, url: link.url, toolVersion: det.info.version ?? '', ...(link.name ? { name: link.name } : {}), ...(link.then ? { then: link.then } : {}) });
    } catch (e) {
      throw new JobFailure(engineFail('linkFailed', [], e instanceof ApiError ? `${e.code}: ${e.message}` : (e as Error)?.message));
    }
    return { seconds: res.seconds, output: { outputs: [], warnings: imported.warnings, seconds: res.seconds, checkSeconds: 0, stills: {}, engineVersion: det.info.version ?? '', engineSha256: det.sha256, recordInputs: {}, assetId: imported.assetId, appliedAssetIds: { media: imported.assetId } } as Omit<EngineJobOutput, 'logSha256' | 'waitedSeconds'> };
  }
}
