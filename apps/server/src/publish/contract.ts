/**
 * The server side of «פרסום» (wave 8 `publish`; core publishContract.ts; providers connectors/destinations.ts). LEAD-OWNED and frozen
 * after the pre-pass: the route table, the MCP tool names, the runtime interface W1 builds (routes.ts calls it), the test seams, and
 * the not-built runtime.
 *
 * RULES (decisions «sources» B; sources-verify C1, C2, C12, C13, C17, D5–D8; ADR-0036 autonomy first):
 * - OPEN: any credential with scope 'edit' that governance lets run jobs ('job') publishes, as itself. No approval step, no
 *   show-before-send. The answer says plainly that a publish leaves the editor and cannot be undone here (`publish_outward`), and an
 *   upload is PRIVATE unless the request names another visibility (D5, `visibility_default_private`): a default, not a gate.
 *   Guarded mode (the owner's switch, ADR-0036): an agent is refused 403 publish_guarded on publishing and on setting the folder
 *   (routes.ts `openOrOwner` reads actsAsOwner: OPEN_GATES row P1). A paused agent: 423 agent_paused (governance).
 * - FLOOR (FLOOR_SITES C9d, both modes): storing or forgetting the Google client, signing in and signing out are the owner's own
 *   session (`owner` in routes.ts reads isOwnerFloor). The client and the refresh token live in the connectors key store
 *   (`publish.youtube.client`, `publish.youtube.token`; 0600; `connectors/` is never backed up) and never reach an answer, a job
 *   row, an SSE event, an agent or a log; anything Google answers passes the store's redactor.
 * - The folder (verify D7): any credential that may edit sets it in open mode; create-only writes (a new folder per publish,
 *   `wx` files, ' (2)' on a clash, cleanFolderName); a folder inside the data folder is refused (folder_inside_data: the editor's
 *   own store, a fact, as the address floor protects the editor's own doors). Stored in connectors.json (backed up, no secret).
 * - Sign-in (W1 publish/signIn.ts): a SEPARATE loopback listener on 127.0.0.1 port 0 serving exactly GET /callback, alive at most
 *   PUBLISH_LIMITS.signInMs, closed after the first valid callback; PKCE S256; `state` compared in constant time; the page says
 *   «החיבור הצליח. אפשר לסגור את הלשונית» (C17f). The owner's own browser opens the authorize URL (the main app's SameSite cookie
 *   would not survive Google's redirect; the main app's Host/Origin floor is untouched). Nothing listens beyond loopback.
 * - Upload (W1 publish/youtube.ts): YouTube's resumable protocol through connectors/fetch.ts safeOpen (bound to the descriptor's
 *   apiHosts; PUT chunks of PUBLISH_LIMITS.chunkBytes; redirect 'manual' so a 308 is an answer); the session address in
 *   `<dataDir>/publish/<jobId>.session` (0600, never backed up, deleted at the end); recovery asks `bytes * /LEN` first and takes the
 *   id from a 200/201 (C17d); thumbnails.set (a 403 is success WITH thumbnail_not_set); read-back with videos.list (the title
 *   compared after trimming, C17e) before `succeeded`; a failed read-back is publish_unverified with the id. The file comes from
 *   exportFile.ts exportFilePath (C13), the thumbnail from a finished png/jpeg export job of the same project (C12).
 * - Folder (W1 publish/folder.ts): copies the film, the thumbnail and `<title>.description.txt`, then checks size and sha256 of
 *   each copy before `succeeded`.
 * - Tests and the proof use LABELLED doubles only (`double: youtube` on 127.0.0.1 port 0), injected through PublishDeps.test, never
 *   from the environment or a route. No real Google service is contacted, no account registered, no real credential stored.
 */
import type { Context, Hono } from 'hono';
import { PUBLISH_API, PUBLISH_JOB_FAILURES, type DestinationState, type PublishApiKey, type PublishBody, type PublishJobFailure, type PublishJobInput, type PublishJobProgress, type PublishPlan, type PublishPlanBody, type PublishResult, type PublishSettings, type PublishStartAnswer, type SignInStart, type YoutubeClientBody } from '@pulseframe/core';
import type { Scope } from '../auth.ts';
import type { Config } from '../config.ts';
import type { ConnectorKeyStore } from '../connectors/keys.ts';
import type { Governance, Principal } from '../governance.ts';
import type { AddressPolicy } from '../sources/contract.ts';
import { ApiError, type Store } from '../store.ts';

/** Every publish route, as Hono registers it (peopleSurfaces.ts classifies each; openapi.ts documents each). */
export const PUBLISH_ROUTES = [
  'GET /api/v1/publish/destinations',
  'GET /api/v1/publish/settings',
  'PUT /api/v1/publish/settings',
  'PUT /api/v1/publish/youtube/client',
  'DELETE /api/v1/publish/youtube/client',
  'POST /api/v1/publish/youtube/sign-in',
  'DELETE /api/v1/publish/youtube/sign-in',
  'POST /api/v1/projects/:id/publish/plan',
  'POST /api/v1/projects/:id/publish',
] as const;
/** The MCP tools (mcp.ts, through routes.ts createPublishService; peopleSurfaces.ts classifies each). No sign-in tool: that is the owner's. */
export const PUBLISH_MCP_TOOLS = ['list_destinations', 'plan_publish', 'publish_video', 'set_publish_folder'] as const;

/** What W1's runtime is built from (index.ts, append only). */
export interface PublishDeps {
  cfg: Config; store: Store; gov: Governance; keys: ConnectorKeyStore;
  /**
   * TEST and PROOF only (labelled `double: youtube` on port 0): the address policy that lets safeOpen reach the double, the bases
   * that replace the descriptor's endpoints, a clock, and the opener of the authorize URL (the proof plays the owner's browser).
   * Never from the environment or a route.
   */
  test?: {
    addressPolicy?: AddressPolicy;
    baseUrls?: Partial<Record<'authorize' | 'token' | 'upload' | 'api', string>>;
    now?: () => number;
  };
}

/** W1 builds it (publish/runtime.ts + signIn.ts + youtube.ts + folder.ts + job.ts). Checks are routes.ts's (createPublishService). */
export interface PublishRuntime {
  destinations(p: Principal): DestinationState[];
  settings(p: Principal): PublishSettings;
  /** after openOrOwner; checks the folder exists, is absolute, writable, outside the data folder (folder_invalid, folder_inside_data) */
  setSettings(p: Principal, folder: string | null): PublishSettings;
  /** after the floor */ setClient(p: Principal, body: YoutubeClientBody): DestinationState;
  /** after the floor; forgets the client AND the token */ deleteClient(p: Principal): DestinationState;
  /** after the floor; opens the loopback listener (a second start closes the first) */ signIn(p: Principal): Promise<SignInStart>;
  /** after the floor; forgets the token (says that revoking at Google is at myaccount.google.com/permissions) */ signOut(p: Principal): DestinationState;
  /** after governance 'observe': prefilled meta + validatePublish against the resolved files */ plan(p: Principal, projectId: string, body: PublishPlanBody): Promise<PublishPlan>;
  /** after openOrOwner and governance 'job': 202, a durable `publish` job (idempotencyKey through store.findJobByKey); 422 publish_invalid with issues */
  start(p: Principal, projectId: string, body: PublishBody): Promise<PublishStartAnswer>;
  /** POST /jobs/:jobId/cancel and MCP cancel_job for type `publish` (http.ts and mcp.ts dispatch lines): the starter or whoever acts as the owner */
  cancel(p: Principal, jobId: string): { jobId: string; status: string; outcome: string };
  /** restart: a job with a session file asks YouTube where it stands (C17d); others continue or fail with their reason */
  recover(): number;
  /** shutdown: listeners closed, uploads paused (their rows continue after a restart) */
  stop(): Promise<void>;
}

/**
 * The seam between the job (W1: publish/job.ts) and YouTube (W2: publish/youtube.ts + publish/signIn.ts). W1 resolves the files
 * (exportFile.ts exportFilePath, the thumbnail export's output), runs validatePublish, owns the job row, stages, cancel and recovery;
 * W2 owns everything that talks to Google. W1's tests use a LABELLED stand-in adapter until W2 lands.
 */
export interface YoutubeUploadCtx {
  jobId: string;
  /** absolute paths from the job rows only (never from a request) */ file: { path: string; bytes: number; mimeType: string };
  thumbnail: { path: string; bytes: number; mimeType: string } | null;
  meta: PublishJobInput['meta'];
  /** `<dataDir>/publish/<jobId>.session` (0600; W2 writes and deletes it) */ sessionFile: string;
  /** the stage JSON so far (recovery: remoteId already known, C17d) */ progress: PublishJobProgress;
  /** W1 writes it into the job row at once (remoteId the moment the final PUT answers) */ report(p: Partial<PublishJobProgress>): void;
  signal: AbortSignal;
}
export interface YoutubeAdapter {
  /** no secret: whether a client is stored, when the token was obtained (the key file's mtime) */
  state(): { clientSet: boolean; signedInAt: string | null };
  setClient(body: YoutubeClientBody): void;
  /** forgets the client and the token */ deleteClient(): void;
  /** the loopback listener (contract header); a second call closes the first */ signIn(): Promise<SignInStart>;
  signOut(): void;
  /** resumable upload → thumbnail → read-back; resolves only with the read-back's answer; throws PublishJobError */
  upload(ctx: YoutubeUploadCtx): Promise<Extract<PublishResult, { destination: 'youtube' }>>;
  stop(): Promise<void>;
}
/** A job failure from core PUBLISH_JOB_FAILURES, thrown by the adapter or the folder copy; the job row stores {code, message, hint}. */
export class PublishJobError extends Error {
  readonly code: string; readonly hint: string;
  constructor(readonly key: PublishJobFailure, args: unknown[] = [], readonly details: Record<string, unknown> = {}) {
    const r = PUBLISH_JOB_FAILURES[key];
    super((r.message as (...a: unknown[]) => string)(...args));
    this.code = r.code; this.hint = r.hint;
  }
}

export type PublishEnv = { Variables: { principal: Principal } };
export type PublishApp = Hono<PublishEnv>;
/** What routes.ts gets from http.ts (one-line delegation). */
export interface PublishRouteDeps {
  store: Store; gov: Governance;
  need: (c: Context<PublishEnv>, scope: Scope) => Principal;
  /** absent = the not-built runtime */
  runtime?: PublishRuntime;
}

/** A publish route's error from the core PUBLISH_API table. */
export function publishError(key: PublishApiKey, details: Record<string, unknown> = {}): ApiError {
  const r = PUBLISH_API[key];
  return new ApiError(r.status, r.code, r.message, details, r.hint);
}
const nb = () => { throw publishError('notBuilt'); };
/** The runtime until W1 lands: every call answers 501 publish_not_built (after the route's checks). */
export const notBuiltPublishRuntime: PublishRuntime = {
  destinations: nb, settings: nb, setSettings: nb, setClient: nb, deleteClient: nb,
  signIn: async () => nb(), signOut: nb, plan: async () => nb(), start: async () => nb(), cancel: nb,
  recover: () => 0, stop: async () => {},
};
