/**
 * The server side of «הצעות סאונד» (wave 8 `sounddesign`; core soundDesignContract.ts). LEAD-OWNED and frozen after the pre-pass: the
 * route table, the MCP tool names, the runtime interface W2 builds (routes.ts calls it after its checks), the not-built runtime, the
 * route errors, the record job type of the open-warnings list, and THE heard rule (heardOf, complete; verify C3 as re-decided).
 *
 * RULES (decisions «sounddesign» and its re-decision of 2026-12-02; ADR-0036):
 * - Reading: GET sounds and GET suggestions are open to every credential with 'observe' (governance 'observe' on the project). A
 *   credential that acts as the owner (actsAsOwner: the owner, or an agent the server stamped open) also gets `heard`, `recipe` and the
 *   bad count; any other credential gets numbers and ids only (routes.ts reads actsAsOwner: OPEN_GATES row S2).
 * - Applying: 'edit' scope, governance 'edit', propose-mode credentials refused up front (proposeOnly); guarded mode refuses whoever
 *   does not act as the owner with 403 owner_required (OPEN_GATES S1). The server plans again at the given revision (409 stale_revision
 *   otherwise), makes the sounds (makeSfx, lane 'add', storage ceiling), and commits ONE apply_sound_suggestions with allowInternal
 *   through governance as the caller.
 * - Unheard (warnsOpen, the SERVER mode: OPEN_GATES S3, a W row): open mode places a sound that is not heard and answers it «לא הושמע»
 *   with an open warning `sound_unheard`; the warning is recorded as ONE succeeded job row of type SOUND_DESIGN_RECORD_JOB_TYPE whose
 *   input holds `openWarnings`, so GET /api/v1/open-warnings lists it. Guarded mode: 409 sound_not_heard (only the owner reaches it).
 * - A sound marked bad is never placed in either mode (409 sound_marked_bad for an explicit replacement; the planner drops or swaps it).
 * - Bytes: the peak and the contentSha256 are measured on this process's own render (sfx.ts renderSfx; stereo 48 kHz s16, max over
 *   both channels) and the asset stored is that render (makeSfx) — the hash is checked equal before commit, in both modes.
 */
import type { Context, Hono } from 'hono';
import { SOUND_DESIGN_API, type BoothAnswer, type BoothItem, type SoundDesignApiKey, type SoundDesignApplyAnswer, type SoundDesignApplyBody, type SoundDesignPlanView, type SoundDesignSoundsView } from '@pulseframe/core';
import type { Scope } from '../auth.ts';
import type { Governance, Principal } from '../governance.ts';
import { viewOf } from '../booth/store.ts';
import { ApiError, type Store } from '../store.ts';

/** Every sounddesign route, as Hono registers it (peopleSurfaces.ts classifies each; openapi.ts documents each). */
export const SOUND_DESIGN_ROUTES = [
  'GET /api/v1/sound-design/sounds',
  'GET /api/v1/projects/:id/sound-suggestions',
  'POST /api/v1/projects/:id/sound-suggestions/apply',
] as const;
/** The MCP tools (mcp.ts, through routes.ts createSoundDesignService). */
export const SOUND_DESIGN_MCP_TOOLS = ['get_sound_suggestions', 'apply_sound_suggestions'] as const;
/** The job type of the one succeeded row an apply with open warnings records (store.openWarningLog reads jobs). Never queued or run. */
export const SOUND_DESIGN_RECORD_JOB_TYPE = 'sounddesign.apply' as const;

export function soundDesignError<K extends SoundDesignApiKey>(key: K, details: Record<string, unknown> = {}, ...args: Parameters<(typeof SOUND_DESIGN_API)[K]['message']>): ApiError {
  const r = SOUND_DESIGN_API[key] as { status: number; code: string; message: (...a: unknown[]) => string; hint: string };
  return new ApiError(r.status, r.code, r.message(...args), details, r.hint);
}

/**
 * THE heard rule (verify C3 as re-decided; complete, lead). 'bad' when the stored verdict is bad (never placed, whatever changed since).
 * 'ok' only when the verdict is ok AND the answer's recipe equals the item's recipe now AND the answer's `played` is present AND it
 * equals `thisBuildSha` — the contentHash this process's own render of the sound has (never the booth's servedSha map, which is empty
 * after a restart, and never item.expected, which sfx items do not have). Everything else — no item, no answer, `skip`, a missing
 * `played`, another recipe (a new ffmpeg line changes it), other bytes, or no render here (null) — is 'unheard'.
 */
export function heardOf(item: BoothItem | undefined, answer: BoothAnswer | null, thisBuildSha: string | null): 'ok' | 'bad' | 'unheard' {
  if (!item || !answer) return 'unheard';
  if (answer.verdict === 'bad') return 'bad';
  if (answer.verdict !== 'ok' || !answer.played || !thisBuildSha || answer.recipe !== item.recipe || answer.played !== thisBuildSha) return 'unheard';
  return viewOf(item, answer, { played: () => thisBuildSha }).state === 'answered' ? 'ok' : 'unheard';
}

/** What the routes hand the runtime after their checks. */
export interface SoundDesignCallCtx {
  /** actsAsOwner(p): heard, recipes and the bad count may be answered */
  ownerView: boolean;
  /** warnsOpen(server mode): an unheard sound may be placed (with an open warning) */
  unheardAllowed: boolean;
  mode: 'open' | 'guarded';
}
/** W2 builds it (apps/server/src/soundDesign/runtime.ts + sounds.ts). The checks are routes.ts's (createSoundDesignService). */
export interface SoundDesignRuntime {
  /** the ten sounds: render (preview lane, cached per process), peak, contentSha256; heard via heardOf when ctx.ownerView */
  sounds(p: Principal, ctx: SoundDesignCallCtx): Promise<SoundDesignSoundsView>;
  /** after governance 'observe': planSoundSuggestions on the current document with the heard map (ownerView) and the peaks */
  plan(p: Principal, projectId: string, sequenceId: string | undefined, ctx: SoundDesignCallCtx): Promise<SoundDesignPlanView>;
  /** after the apply checks: re-plan at body.expectedRevision, make the sounds, ONE gov commit of apply_sound_suggestions; records the open warning row */
  apply(p: Principal, projectId: string, body: SoundDesignApplyBody, ctx: SoundDesignCallCtx): Promise<SoundDesignApplyAnswer>;
}
const notBuilt = (): never => { throw soundDesignError('notBuilt'); };
export const notBuiltSoundDesignRuntime: SoundDesignRuntime = { sounds: async () => notBuilt(), plan: async () => notBuilt(), apply: async () => notBuilt() };

/** What W2's runtime is built from (index.ts passes it; http.ts and mcp.ts take the runtime through extras). */
export interface SoundDesignDeps { store: Store; gov: Governance; dataDir: string }

export type SoundDesignEnv = { Variables: { principal: Principal } };
export type SoundDesignApp = Hono<SoundDesignEnv>;
export interface SoundDesignRouteDeps {
  store: Store; gov: Governance;
  need: (c: Context<SoundDesignEnv>, scope: Scope) => Principal;
  /** the server mode as warnsOpen reads it (config: mode and liveMode) */
  modeCfg: { mode: 'open' | 'guarded'; liveMode?: () => 'open' | 'guarded' };
  runtime?: SoundDesignRuntime;
}
