/**
 * The server side of «מנועים» (wave 8 engines, round 1; core engineContract.ts). LEAD-OWNED and frozen after the pre-pass: the route
 * table, the MCP tool names, what routes.ts gets from http.ts, the runner interface W1 builds (and W2's routes call), the output header
 * rule, the run-folder rules, and the not-built runner.
 *
 * RULES (decisions «engines»; engines-verify.md C1–C18 win over the plan; ADR-0036 autonomy first):
 * - OPEN: any credential with scope 'edit' that governance lets act ('job') starts a run, a link import and an apply, committed AS THAT
 *   CREDENTIAL (apply_engine_result with allowInternal): one transaction, undoable. No approval, no show-before-run, no owner-only route.
 *   In guarded mode an agent is refused 403 engines_guarded (routes.ts reads actsAsOwner: OPEN_GATES row E1). A paused agent: 403
 *   engine_agents_paused. Capacity only: ENGINE_LIMITS.queuedPerCredential / queuedTotal answer 429 engine_busy.
 * - Reading a run (report, log, output, stills) and dismissing it: whoever acts as the owner, or the credential that submitted it
 *   (OPEN_GATES row E2, the made reading rule M1). The recipe of an asset: any observer.
 * - Output and log routes never serve HTML or SVG from the editor's origin (C14d): engineOutputHeaders below, a fixed content type per
 *   declared kind, `x-content-type-options: nosniff`, `content-disposition: attachment` for json and the log download, a `sandbox` CSP.
 *
 * THE RUN FOLDER (W1; verify C5, C6, C10, C15 and the verifier's facts the lead lists):
 * - `<enginesDir>/runs/<jobId>/` with in/ out/ tmp/ home/ fonts/, script.<ext>, log.txt, progress.txt, pid.json. enginesDir defaults to
 *   `<dataDir>/engines` (cfg.enginesDir); it must be on the data folder's drive, because Store.putBlob RENAMES into blobs/ (a run folder
 *   on another drive fails with EXDEV): W1 checks the device at start and, when it differs, copies each output into store.tmpDir while
 *   hashing and then putBlob (unit test with an injected rename that throws EXDEV). Persistent caches (fontconfig) live in
 *   `<enginesDir>/cache/<engine>/` (C10), never in the owner's profile. ENGINE_RESERVED_IDS are not engine ids.
 * - Every path the engine sees is RELATIVE to the run folder (its cwd); job ids are ASCII. Inputs are COPIED (never linked), after
 *   assertStorageRoom for inputs + 2× inputs; input copies and in/ out/ tmp/ home/ fonts/ are deleted after success or failure, keeping
 *   only log.txt until it is stored as a blob (C6). Folder removal retries (fs.rmSync maxRetries ENGINE_LIMITS.rmRetries, C5).
 * - Spawn by the ABSOLUTE path detect found (never a bare name: libuv on Windows searches the cwd first; the digest shown is of the
 *   binary that ran), `shell: false`, `windowsHide: true`, `detached` off Windows (its own process group), a MINIMAL environment built
 *   from nothing (enginesEnv: Windows SystemRoot, WINDIR, COMSPEC, PATHEXT, NUMBER_OF_PROCESSORS, PROCESSOR_ARCHITECTURE, OS; PATH with
 *   the engine's folder first; LANG=C.UTF-8 off Windows; HOME, USERPROFILE, APPDATA, LOCALAPPDATA, TEMP, TMP pointed inside the run
 *   folder; XDG_CACHE_HOME at the persistent cache; plus cfg.enginesExtraEnv NAMES copied from the server's environment; never a PF_*
 *   name, a token or proxy credentials).
 * - Time limit `seconds` (ENGINE_LIMITS), then a TREE kill: POSIX the process group (`process.kill(-pid, 'SIGKILL')`); Windows
 *   `taskkill /PID <pid> /T /F` through spawn with an argument array (best effort: /T misses grandchildren whose parent already died,
 *   said in the ADR and in the laptop list). The pid and its START TIME are written to pid.json AND the job row before the first output;
 *   recovery after a crash kills the group only when that pid still has that start time (/proc/<pid>/stat field 22 here; Windows
 *   CreationDate). A run cut off by a restart ends failed engine_restarted and is never started again.
 * - Every run holds the compute lane (lane.ts) for its whole length; the report says how long it waited.
 * - The log: a header (engine, version, digest, the argv AFTER substitution, the env NAMES, the script's sha256), then stdout/stderr
 *   lines prefixed [out]/[err]; kept whole up to ENGINE_LIMITS.logBytes, then head + tail with the count left out; stored as a blob.
 * - Validation (facts fail, the rest warns; core ENGINE_JOB_FAILURES / ENGINE_WARNINGS): exit code; each declared output exists and
 *   decodes as its kind (describeMedia + a full decode count, timed apart from the run); transparent output empty ⇔ max alpha ≤ 2 (fact);
 *   opaque all-black and digital silence are warnings with the numbers (C12); expect.frames / alpha / sameLengthAs exactly; transparent
 *   video reuses the made validator (apps/server/src/made/validate.ts: decode-back with libvpx-vp9, flash over black and white → warning);
 *   an argv output that needs conforming goes through the import queue's conform step inside the job (C13; failing: engine_output_needs_conform);
 *   files nobody declared → engine_extra_files; three stills of each picture output with our own still arguments (ingest.ts).
 */
import type { Context, Hono } from 'hono';
import {
  ENGINE_API, type ApplyEngineResultOutput, type EngineApiKey, type EngineApplyRequest, type EngineAssetRecipe, type EngineInfo, type EngineJobReport,
  type EngineLinkRequest, type EngineOutputKind, type EngineRecipeInfo, type EngineRunRequest, type EngineWarning,
} from '@pulseframe/core';
import type { Scope } from '../auth.ts';
import type { Config } from '../config.ts';
import type { Governance, Principal } from '../governance.ts';
import type { ImportQueue } from '../importContracts.ts';
import { ApiError, type Store } from '../store.ts';

const P = '/api/v1/projects/:id';
/** Every engine route, as Hono registers it (peopleSurfaces.ts classifies each; openapi.ts documents each). */
export const ENGINE_ROUTES = [
  'GET /api/v1/engines',
  'GET /api/v1/engines/recipes',
  `POST ${P}/engines/runs`,
  `GET ${P}/engines/runs/:jobId`,
  `GET ${P}/engines/runs/:jobId/log`,
  `GET ${P}/engines/runs/:jobId/output/:name`,
  `GET ${P}/engines/runs/:jobId/output/:name/still/:index`,
  `POST ${P}/engines/runs/:jobId/apply`,
  `POST ${P}/engines/runs/:jobId/dismiss`,
  `GET ${P}/engines/assets/:assetId/recipe`,
  `POST ${P}/engines/link`,
] as const;
/** The MCP tools of this track (registered in mcp.ts by the pre-pass; W2 fills the service; peopleSurfaces.ts classifies each). */
export const ENGINE_MCP_TOOLS = ['list_engines', 'run_engine', 'view_engine_run', 'apply_engine_run', 'get_engine_recipe', 'import_video_link'] as const;
/** The MCP resource with the engine contract (W2, mcpResources.ts; peopleSurfaces.ts row 'no-document' added with it). */
export const ENGINE_MCP_RESOURCE = 'pulseframe://engines/contract' as const;
/** The labelled stand-in of script mode (registered only when cfg.enginesTest; W1 writes it, stdlib only). */
export const ENGINE_STANDIN_SCRIPT = 'packages/evals/fixtures/engines/standin.py' as const;

export type EngineEnv = { Variables: { principal: Principal } };
export type EngineApp = Hono<EngineEnv>;
/** What routes.ts gets from http.ts (one-line delegation; no builder edits http.ts). */
export interface EngineRouteDeps {
  cfg: Config; store: Store; gov: Governance;
  need: (c: Context<EngineEnv>, scope: Scope) => Principal;
  imports?: ImportQueue | null;
  /** the server's autonomy mode now (Auth.serverMode): read when a `then` is applied after a restart */
  serverMode?: () => 'guarded' | 'open';
  /** absent = the not-built runner (every runner call answers 501 engine_not_built after the route's own checks) */
  runner?: EngineRunner;
}

/** One file a route streams: a run output, a still, the log. */
export interface EngineFile { path: string; bytes: number }
/**
 * W1 builds the real runner (engines/job.ts, run.ts, detect.ts, validate.ts, env.ts, kill.ts, runner.ts; index.ts wires it). The routes
 * (W2) call it after their scope, project, mode, pause and body checks; the runner adds the job rules it owns (the job must be an
 * engine.run of THAT project: 404 engine_job_not_found).
 */
export interface EngineRunner {
  /** every registered engine with its detected state (cached; detect re-reads a binary when its path, size or mtime change) */
  list(): Promise<EngineInfo[]>;
  /** start a run of a checked request (recipe already expanded; text inputs and the script stored as blobs AT SUBMIT, C7) */
  start(p: Principal, projectId: string, req: EngineRunRequest, meta: { recipe?: { id: string; version: number }; warnings: { why: EngineWarning; message: string; at?: number }[] }): Promise<{ jobId: string }>;
  /** start a link import (the yt-dlp engine with core YTDLP_ARGV); the address was checked by the route */
  startLink(p: Principal, projectId: string, req: EngineLinkRequest): Promise<{ jobId: string }>;
  report(projectId: string, jobId: string): EngineJobReport;
  log(projectId: string, jobId: string): EngineFile;
  output(projectId: string, jobId: string, name: string): EngineFile & { kind: EngineOutputKind; ext: string };
  still(projectId: string, jobId: string, name: string, index: 0 | 1 | 2): { png: Buffer };
  /** builds each output's asset (with its engine record) from the job and commits apply_engine_result as `p` (W2 writes the op body) */
  apply(p: Principal, projectId: string, jobId: string, req: EngineApplyRequest): Promise<{ revision: number; output: ApplyEngineResultOutput; warnings: { why: EngineWarning; message: string }[] }>;
  dismiss(projectId: string, jobId: string, actor: string): void;
  /** the generic cancel (REST /jobs/:id/cancel and MCP cancel_job) of an engine.run job */
  cancel(jobId: string, actor: string): { jobId: string; status: string; outcome: string };
  /** the service's step of the runner's recovery at start: succeeded runs whose `then` was still waiting are applied (routes.ts recoverThens) */
  onRecover?(step: () => Promise<void>): void;
}

/**
 * The last step of a link import (W2 writes it in engines/link.ts; W1's runner calls it after yt-dlp finished and its output checked,
 * inside the job; index.ts passes it to the runner): hand the file to the import queue with `provenance.source` (provider 'link',
 * link.via 'downloader', link.tool { name 'yt-dlp', version }, link.extractor and link.siteLicence from the info JSON yt-dlp wrote,
 * the site's term row for youtube.com) and, with then.place, place it with add_clip (video with its sound) as the submitter. The
 * sources track's import contract (ImportJobInput.source, importContracts.ts) carries the record; nothing here duplicates the queue.
 */
export type EngineLinkImporter = (a: {
  projectId: string; actor: string; jobId: string;
  /** the downloaded file inside the run folder (out/media.<ext>) and its size */ file: string; bytes: number;
  /** out/media.info.json parsed, or null when yt-dlp wrote none */ info: Record<string, unknown> | null;
  url: string; toolVersion: string; name?: string;
  then?: EngineLinkRequest['then'];
}) => Promise<{ assetId: string; warnings: { why: EngineWarning; message: string }[] }>;

/** A route's error from the ENGINE_API table. */
export function engineError(key: EngineApiKey, details: Record<string, unknown> = {}): ApiError {
  const r = ENGINE_API[key];
  return new ApiError(r.status, r.code, r.message, details, r.hint);
}
const nb = () => { throw engineError('notBuilt'); };
/** The runner until W1 lands. */
export const notBuiltEngineRunner: EngineRunner = {
  list: async () => nb(), start: async () => nb(), startLink: async () => nb(), report: nb, log: nb, output: nb, still: nb, apply: async () => nb(), dismiss: nb, cancel: nb,
};

/**
 * The headers of a run's output, still or log (C14d, complete in the pre-pass): never text/html or SVG from the editor's origin. Video,
 * audio and picture outputs get a fixed type from the declared kind and extension (a picture is image/png or image/jpeg only; anything
 * else, and every json output, goes as an attachment of application/octet-stream or application/json); the log is text/plain UTF-8
 * (inline for the panel, attachment with ?download=1). Always nosniff, no-store and a CSP that sandboxes a document opened by hand.
 */
export function engineOutputHeaders(what: { kind: EngineOutputKind | 'log' | 'still'; ext?: string; name?: string; download?: boolean }, bytes: number): Record<string, string> {
  const ext = (what.ext ?? '').toLowerCase();
  const VIDEO: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska' };
  const AUDIO: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
  const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
  let type: string | undefined, attach = false;
  if (what.kind === 'log') { type = 'text/plain; charset=utf-8'; attach = !!what.download; }
  else if (what.kind === 'still') type = 'image/png';
  else if (what.kind === 'video') type = VIDEO[ext];
  else if (what.kind === 'audio') type = AUDIO[ext];
  else if (what.kind === 'image') type = IMAGE[ext];
  else if (what.kind === 'json') { type = 'application/json'; attach = true; }
  if (!type) { type = 'application/octet-stream'; attach = true; }
  const file = `${(what.name ?? 'output').replace(/[^A-Za-z0-9_.-]/g, '_')}${ext ? `.${ext}` : what.kind === 'log' ? '.txt' : ''}`;
  return {
    'content-type': type, 'content-length': String(bytes), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox", ...(attach ? { 'content-disposition': `attachment; filename="${file}"` } : {}),
  };
}

/** Wire answers the service returns (REST and MCP share them). */
export interface EngineRunAnswer { jobId: string; warnings: { why: EngineWarning; message: string; at?: number }[] }
export type EngineListAnswer = { engines: EngineInfo[] };
export type EngineRecipesAnswer = { recipes: EngineRecipeInfo[] };
export type { EngineAssetRecipe };
