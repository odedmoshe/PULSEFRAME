/**
 * «הצעות סאונד» — sound suggestions (wave 8 `sounddesign`). LEAD-OWNED and frozen after the pre-pass: the cue kinds, the ten sounds and
 * their rule levels, the exhaustive transition table (verify C8), the explicit alternatives per cue kind (C4), the density limits, the
 * run record a sounddesign apply writes (C10), the planner's and the routes' wire types, the internal op's argument schema and every
 * refusal. W1 builds the planner (soundDesignPlan.ts) and the op body (soundDesignOps.ts); W2 the server (apps/server/src/soundDesign);
 * W3 the card (apps/web/src/editor/sounddesign). Authority: `.artifacts/wave8/decisions.md` «sounddesign» and its re-decision of
 * 2026-12-02 > `sounddesign-verify.md` > `sounddesign-plan.md`.
 *
 * RULES THAT BIND EVERY BUILDER
 * - Accepted sounds are ordinary sound clips on ONE audio track per sequence («אפקטים קוליים»). The link to their cue is the ONE
 *   `recipeRuns` entry of the sequence (`recipeId: 'sounddesign'`, params SoundDesignRunParamsSchema), updated by each apply (C10).
 *   No schema field, no version bump.
 * - The op `apply_sound_suggestions` is INTERNAL (server-planned, like apply_template): one transaction, one undo, generic entity
 *   diff. It always passes its own track id to add_clip (C2a) and adds a built-in sound to the library deduplicated by content hash,
 *   adding the asset to `affected` only when it is new (packOps.ts add_builtin_music), so undo never removes an asset that was there.
 * - The server plans again from the document as it is at apply (decisions: no governance change, no proposal of an internal op, no
 *   SERVER_PLANNED_PROPOSAL_OPS / beforeAccept). Nothing from a client becomes an op argument but keys, a replacement sound from the
 *   cue's alternatives and a level step of 0 or −6 dB.
 * - Who applies (re-decision 2026-12-02): open mode (default) — the owner and any agent credential the server stamped open (an edit
 *   grant), over REST and MCP, logged as itself. Guarded mode — the owner's own session only (403 owner_required). Propose-mode
 *   credentials are refused up front (a proposal cannot carry an internal step), as templates/shorts do.
 * - Heard (C3 as re-decided): a sound counts as HEARD only when its booth verdict is `ok`, the answer's recipe equals the booth
 *   item's recipe now, and the answer's `played` is present and equals the contentHash this server process renders for it
 *   (apps/server/src/soundDesign/contract.ts heardOf). `skip`, a missing `played`, a changed recipe or other bytes are UNHEARD.
 *   Guarded mode: an unheard sound is not offered and cannot be applied (409 sound_not_heard). Open mode: it may be applied; the
 *   answer lists it «לא הושמע» and carries an open-mode warning `sound_unheard` (GET /api/v1/open-warnings). A sound marked `bad`
 *   is never placed in either mode (the cue takes the first alternative that is not bad, else it is dropped). The bytes placed are
 *   always the bytes rendered and hashed (validated, never fabricated) in both modes.
 * - Booth answers never reach a credential that does not act as the owner (`actsAsOwner`): in guarded mode an agent reads the plan as
 *   numbers and ids only, with no `heard`, no recipe, no `marked-bad-hidden` count, and refusal texts that do not say why a sound is
 *   missing. In open mode a stamped agent acts as the owner and reads heard/unheard.
 * - Every time is an exact rational on the sequence clock; placements floor to the frame grid once (ADR-0003). The only float is the
 *   gain, computed on the server from the sound's measured peak (C6) and stored.
 * - Heuristics are labelled: the whole cue table, the "ending" rule, the decisive-frame placement and the levels are fixed editing
 *   rules, not listening («כללי עריכה קבועים, לא האזנה לסרט»). Nothing says a suggestion fits or is good (C12).
 */
import { z } from 'zod';
import * as T from '@pulseframe/time';
import { OpError, type OpErrorCode } from './ops.ts';
import { AssetSchema, RationalTimeSchema, type ProjectDocument, type RecipeRun } from './schema.ts';
import { TRANSITIONS, type TransitionDef } from './effects.ts';

export const SOUND_DESIGN_VERSION = 1 as const;
/** recipeRuns[].recipeId of the one sounddesign run of a sequence. */
export const SOUND_DESIGN_RECIPE_ID = 'sounddesign' as const;
export const SOUND_DESIGN_OP = 'apply_sound_suggestions' as const;
/** The method word of every plan (labelled heuristic). */
export const SOUND_DESIGN_METHOD = 'rules-v1' as const;
/** The track the op creates when the sequence has none of its own. */
export const SOUND_DESIGN_TRACK_NAME = { he: 'אפקטים קוליים', en: 'Sound effects' } as const;

// ------------------------------------------------------------------------------------------------------------------ cue kinds
/** Seven kinds (verify cut 5: no ramp cues). The plan's `CUE_KINDS` listed nine; this is the one list. */
export const CUE_KINDS = ['transition-move', 'transition-flash', 'title', 'ending', 'freeze', 'element', 'reveal'] as const;
export type CueKind = (typeof CUE_KINDS)[number];
/** Greedy order of acceptance: lower first (plan §3.3 step 4, ramps removed). Ties by start, then key with `<` (never localeCompare, C8). */
export const CUE_PRIORITY: Readonly<Record<CueKind, number>> = { freeze: 1, ending: 2, title: 3, reveal: 4, 'transition-flash': 5, 'transition-move': 6, element: 7 };

// ------------------------------------------------------------------------------------------------------------------ the ten sounds
/** The ten built-in sounds (ids, seconds and category as apps/server/src/sfx.ts SFX; pinned by the server contract test). peakAt is where
 * the sound's envelope peaks (the cue moment is put there): sin² envelopes peak in the middle, swells at their end, hits at 0. */
export const SOUND_DESIGN_SOUNDS = [
  { id: 'sfx.whoosh-short', category: 'whoosh', seconds: T.rt(3, 10), peakAt: T.rt(15, 100), levelDbfs: -14 },
  { id: 'sfx.whoosh', category: 'whoosh', seconds: T.rt(6, 10), peakAt: T.rt(25, 100), levelDbfs: -14 },
  { id: 'sfx.whoosh-reverse', category: 'whoosh', seconds: T.rt(8, 10), peakAt: T.rt(8, 10), levelDbfs: -14 },
  { id: 'sfx.whoosh-low', category: 'whoosh', seconds: T.rt(8, 10), peakAt: T.rt(4, 10), levelDbfs: -14 },
  { id: 'sfx.shutter', category: 'ui', seconds: T.rt(16, 100), peakAt: T.rt(0, 1), levelDbfs: -12 },
  { id: 'sfx.thud', category: 'impact', seconds: T.rt(4, 10), peakAt: T.rt(0, 1), levelDbfs: -12 },
  { id: 'sfx.pop', category: 'ui', seconds: T.rt(15, 100), peakAt: T.rt(0, 1), levelDbfs: -14 },
  { id: 'sfx.chime', category: 'notify', seconds: T.rt(3, 2), peakAt: T.rt(0, 1), levelDbfs: -16 },
  { id: 'sfx.riser-short', category: 'riser', seconds: T.rt(8, 10), peakAt: T.rt(8, 10), levelDbfs: -16 },
  { id: 'sfx.riser', category: 'riser', seconds: T.rt(3, 2), peakAt: T.rt(3, 2), levelDbfs: -16 },
] as const;
export type SoundDesignSfxId = (typeof SOUND_DESIGN_SOUNDS)[number]['id'];
export const SOUND_DESIGN_SFX_IDS = SOUND_DESIGN_SOUNDS.map((s) => s.id) as unknown as readonly [SoundDesignSfxId, ...SoundDesignSfxId[]];
export const isSoundDesignSfx = (id: string): id is SoundDesignSfxId => (SOUND_DESIGN_SFX_IDS as readonly string[]).includes(id);
export const soundDesignSound = (id: SoundDesignSfxId) => SOUND_DESIGN_SOUNDS.find((s) => s.id === id)!;

/** The sound a cue gets by default (plan §3.2; transition-move: short whoosh when the transition is short, else whoosh; reveal: riser when
 * the 1.5 s before it hold no higher-priority cue, else the short riser — the planner picks between the two listed first). */
export const SOUND_FOR_CUE: Readonly<Record<CueKind, readonly [SoundDesignSfxId, ...SoundDesignSfxId[]]>> = {
  'transition-move': ['sfx.whoosh-short', 'sfx.whoosh'],
  'transition-flash': ['sfx.shutter'],
  title: ['sfx.thud'],
  ending: ['sfx.chime'],
  freeze: ['sfx.shutter'],
  element: ['sfx.pop'],
  reveal: ['sfx.riser', 'sfx.riser-short'],
};
/** «החליפו»: an EXPLICIT list per cue kind (C4: never "the same category", which would offer a pop for a freeze). Every default is in it. */
export const CUE_ALTERNATIVES: Readonly<Record<CueKind, readonly SoundDesignSfxId[]>> = {
  'transition-move': ['sfx.whoosh-short', 'sfx.whoosh', 'sfx.whoosh-low', 'sfx.whoosh-reverse'],
  'transition-flash': ['sfx.shutter', 'sfx.thud'],
  title: ['sfx.thud', 'sfx.pop', 'sfx.chime'],
  ending: ['sfx.chime', 'sfx.thud'],
  freeze: ['sfx.shutter', 'sfx.thud'],
  element: ['sfx.pop', 'sfx.thud'],
  reveal: ['sfx.riser', 'sfx.riser-short', 'sfx.whoosh-reverse'],
};

/**
 * Which transitions get a sound (verify C8): EXHAUSTIVE over core TRANSITIONS — soundDesignContracts.test.ts fails on an unclassified
 * id, so a new transition never falls through silently. 'move' = a whoosh, 'flash' = the shutter, 'none' = nothing (an editor does not
 * mark every cut; dissolves, wipes, dips, shapes and the light transitions other than the flash stay silent). Deliberately 'none'
 * although the plan's stir-OR-kernel rule matched them: glitch-cut, punch-in/out and slices (verify C8 "by accident").
 */
export const SOUND_FOR_TRANSITION: Readonly<Record<string, 'move' | 'flash' | 'none'>> = {
  dissolve: 'none', 'dip-black': 'none', 'dip-white': 'none',
  'wipe-left': 'none', 'wipe-right': 'none', 'wipe-up': 'none', 'wipe-down': 'none',
  'push-left': 'move', 'push-right': 'move', 'push-up': 'move', 'push-down': 'move',
  zoom: 'move', 'cross-zoom-in': 'move', 'cross-zoom-out': 'move',
  'swirl-cw': 'none', 'swirl-ccw': 'none', 'wave-h': 'none', 'wave-v': 'none', 'glitch-cut': 'none', pixelate: 'none',
  'clock-cw': 'none', 'clock-ccw': 'none',
  'soft-wipe-right': 'none', 'soft-wipe-left': 'none', 'soft-wipe-down': 'none', 'soft-wipe-up': 'none',
  'soft-wipe-down-right': 'none', 'soft-wipe-down-left': 'none', 'soft-wipe-up-right': 'none', 'soft-wipe-up-left': 'none',
  'blinds-h': 'none', 'blinds-v': 'none', 'iris-open': 'none', 'iris-close': 'none', 'diamond-open': 'none', 'diamond-close': 'none',
  flash: 'flash', 'luma-bright': 'none', 'luma-dark': 'none', 'squeeze-h': 'none', 'squeeze-v': 'none', checker: 'none',
  'bars-h': 'none', 'bars-v': 'none', ripple: 'none',
  'whip-left': 'move', 'whip-right': 'move', 'whip-up': 'move', 'whip-down': 'move', 'spin-cw': 'move', 'spin-ccw': 'move',
  'punch-in': 'none', 'punch-out': 'none', 'blur-dissolve': 'none', 'split-open-h': 'none', 'split-open-v': 'none',
  'shape-heart': 'none', 'shape-star': 'none', 'block-left': 'none', 'block-right': 'none', 'slices-h': 'none', 'slices-v': 'none',
  'film-burn': 'none', 'light-leak': 'none', 'ink-bleed': 'none', 'brush-left': 'none', 'brush-right': 'none',
  'page-turn-left': 'none', 'page-turn-right': 'none',
};
/** The class of a transition type; an id the table does not hold gets no sound (the test keeps the table complete for the registry). */
export const soundForTransition = (type: string): 'move' | 'flash' | 'none' => (Object.hasOwn(SOUND_FOR_TRANSITION, type) ? SOUND_FOR_TRANSITION[type]! : 'none');
/** Registry ids the table must cover (for the exhaustiveness test). */
export const transitionIdsForSound = (): string[] => (TRANSITIONS as readonly TransitionDef[]).map((t) => t.id);
/** C8: "short" = the transition lasts at most half a second, EXACTLY: frames / (num/den) ≤ 1/2 ⇔ 2·frames·den ≤ num (no rounding). */
export const isShortTransition = (frames: number, rate: T.Rate): boolean => 2 * frames * rate.den <= rate.num;

// ------------------------------------------------------------------------------------------------------------------ limits
export const SOUND_DESIGN_LIMITS = {
  /** no two accepted starts closer than this */ minGap: T.rt(3, 2),
  /** no span of this length holds more than perWindow accepted starts */ window: T.rt(10, 1), perWindow: 2,
  /** at most ⌈duration / filmSecondsPerSound⌉ sounds, and never more than filmMax */ filmSecondsPerSound: 8, filmMax: 40,
  /** sample peak of each clip before the mix, dBFS (not true peak; C6) */ ceilingDbfs: -10,
  /** placements in one apply */ maxPlacements: 60,
  /** keys a run records over its life (C10); beyond it the oldest removed-by-hand keys are dropped first */ maxRecordedCues: 400,
  /** the "ending" title: its start is at or after this fraction of the film, or within endingLastSeconds of its end */ endingFrom: { num: 4, den: 5 }, endingLastSeconds: 10,
  /** ducking of the effects track under speech (C5: only fully transcribed tracks are sources) */ speechDuckDb: 10, duckAttackMs: 50, duckReleaseMs: 300,
  /** listening in place (W3): from cueAt − 2 s for 4 s */ listenBefore: T.rt(2, 1), listenFor: T.rt(4, 1),
} as const;
/** The per-row level step «‎−6 dB‎ / 0» the owner may choose; nothing ever raises a sound. */
export const SOUND_DESIGN_LEVEL_STEPS = [0, -6] as const;
export type SoundDesignLevelStep = (typeof SOUND_DESIGN_LEVEL_STEPS)[number];

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;
const floor4 = (x: number) => Math.floor(x * 10_000) / 10_000;
/** The largest linear gain the op accepts for a sound whose sample peak is `peakDbfs` (null = silent): min(1, 10^((ceiling − P)/20)), floored to 4 decimals. */
export function soundGainCap(peakDbfs: number | null): number {
  if (peakDbfs === null || !Number.isFinite(peakDbfs)) return 1;
  return Math.min(1, floor4(10 ** ((SOUND_DESIGN_LIMITS.ceilingDbfs - peakDbfs) / 20)));
}
/**
 * The level of one placed sound (plan §3.2 "Level" with verify C6): gainDb = min(0, L − P, ceiling − P) + step, L the sound's rule level
 * (peak after gain), P its measured sample peak (dBFS; null = silent → 0 dB); linear gain rounded once to 4 decimals and never above
 * soundGainCap(P). Complete (lead): the numbers are fixed by the verifier; the server measures P on its own bytes and stores the result.
 */
export function soundLevel(sfxId: SoundDesignSfxId, peakDbfs: number | null, step: SoundDesignLevelStep = 0): { gainDb: number; gain: number } {
  const L = soundDesignSound(sfxId).levelDbfs;
  const base = peakDbfs === null || !Number.isFinite(peakDbfs) ? 0 : Math.min(0, L - peakDbfs, SOUND_DESIGN_LIMITS.ceilingDbfs - peakDbfs);
  const gainDb = base + step;
  return { gainDb, gain: Math.min(soundGainCap(peakDbfs), round4(10 ** (gainDb / 20))) };
}

// ------------------------------------------------------------------------------------------------------------------ the run record
/** What the run remembers of one key it ever served (C10). The clip may be gone: then the key is «הוסר ביד» and not offered again. */
export const SoundDesignCueRecordSchema = z.object({
  clipId: z.string().min(1).max(64),
  kind: z.enum(CUE_KINDS),
  /** the clip whose transition / start / freeze is the cue (reveal: the music clip) */
  anchorClipId: z.string().min(1).max(64),
  cueAt: RationalTimeSchema,
  start: RationalTimeSchema,
  sfxId: z.enum(SOUND_DESIGN_SFX_IDS),
}).strict();
export type SoundDesignCueRecord = z.infer<typeof SoundDesignCueRecordSchema>;
/** recipeRuns[run].params of the one sounddesign run of a sequence (the run's own fingerprints/ranges fields hold the clips as placed). */
export const SoundDesignRunParamsSchema = z.object({
  version: z.literal(SOUND_DESIGN_VERSION),
  sequenceId: z.string().min(1).max(64),
  /** the effects track the run places on (always passed to add_clip, C2a) */
  trackId: z.string().min(1).max(64),
  /** by key: `${kind}:${anchorClipId}`; reveal `reveal:${musicClipId}@${sectionIndex}` */
  cues: z.record(z.string().min(1).max(160), SoundDesignCueRecordSchema),
}).strict();
export type SoundDesignRunParams = z.infer<typeof SoundDesignRunParamsSchema>;
/** The key of a cue (stable across moves of its anchor). */
export const cueKey = (kind: CueKind, anchorClipId: string, sectionIndex?: number): string => (kind === 'reveal' ? `reveal:${anchorClipId}@${sectionIndex ?? 0}` : `${kind}:${anchorClipId}`);

/**
 * The one sounddesign run of a sequence, with its params parsed; null when there is none or its params do not parse (an unreadable run
 * is never acted on). When several exist (a hand-merged document), the one with the smallest id (`<`) wins. Complete (lead).
 */
export function soundDesignRunOf(doc: ProjectDocument, sequenceId: string = doc.mainSequenceId): { run: RecipeRun; params: SoundDesignRunParams } | null {
  let best: { run: RecipeRun; params: SoundDesignRunParams } | null = null;
  for (const run of Object.values(doc.recipeRuns ?? {})) {
    if (run.recipeId !== SOUND_DESIGN_RECIPE_ID) continue;
    const p = SoundDesignRunParamsSchema.safeParse(run.params);
    if (!p.success || p.data.sequenceId !== sequenceId) continue;
    if (!best || run.id < best.run.id) best = { run, params: p.data };
  }
  return best;
}
/** Every sounddesign run of the document (any sequence), parsed; the audience projection reads it (C7). Complete (lead). */
export function soundDesignRuns(doc: ProjectDocument): { run: RecipeRun; params: SoundDesignRunParams }[] {
  const out: { run: RecipeRun; params: SoundDesignRunParams }[] = [];
  for (const run of Object.values(doc.recipeRuns ?? {})) {
    if (run.recipeId !== SOUND_DESIGN_RECIPE_ID) continue;
    const p = SoundDesignRunParamsSchema.safeParse(run.params);
    if (p.success) out.push({ run, params: p.data });
  }
  return out.sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0));
}

// ------------------------------------------------------------------------------------------------------------------ the plan (never stored)
export const SOUND_SKIP_WHY = ['gap', 'window', 'film-cap', 'existing-sound', 'track-busy'] as const;
export type SoundSkipWhy = (typeof SOUND_SKIP_WHY)[number];
/** 'speech': the sound lies under a transcript phrase (starts unticked); 'unheard': not heard in the booth (C3); 'marked-bad-hidden' and
 * the bad count reach only a credential that acts as the owner. */
export const SOUND_SUGGESTION_REASONS = ['speech', 'unheard'] as const;
export type SoundSuggestionReason = (typeof SOUND_SUGGESTION_REASONS)[number];
export interface SoundSuggestion {
  key: string;
  kind: CueKind;
  anchorClipId: string;
  /** the moment: a transition's decisive frame (switchFrame(n, beatSwitchFrame)), a clip start, a music section start */
  cueAt: T.RationalTime;
  sfxId: SoundDesignSfxId;
  /** frame-aligned: floor((cueAt − peakAt) to the frame grid), clamped ≥ 0 (reveal: ends on the section start ±1 frame, C8) */
  start: T.RationalTime;
  /** from soundLevel with the server's measured peak; null when the peak is not known to the caller (pure core plan) */
  gainDb: number | null;
  default: 'on' | 'off';
  reasons: SoundSuggestionReason[];
  /** CUE_ALTERNATIVES of the kind, without the chosen one; for a credential that acts as the owner only those not marked bad */
  alternatives: SoundDesignSfxId[];
}
/** A key the run served whose clip is gone (deleted by hand): listed «הוסרו ביד (n)» with «הציעו שוב», never offered by itself (C10). */
export interface SoundRemovedByHand { key: string; kind: CueKind; anchorClipId: string; sfxId: SoundDesignSfxId }
/** A live clip of the run that is not as placed ('edited') or whose anchor is gone ('cue-gone', C10; jump-to and select-all-of-these). */
export interface SoundKept { clipId: string; key: string; why: 'edited' | 'cue-gone' }
export interface SoundPlan {
  sequenceId: string;
  suggestions: SoundSuggestion[];
  removedByHand: SoundRemovedByHand[];
  kept: SoundKept[];
  skipped: { key: string; why: SoundSkipWhy }[];
  /** audio tracks on which EVERY clip with sound has a transcript (C5); [] → no ducking, the card says so */
  speechSources: string[];
  /** audio tracks left out because some clips have no transcript (the card names each, C5) */
  speechLeftOut: { trackId: string; name: string }[];
  /** the sequence's effects track (the run's, or a free one the op will create when null) */
  trackId: string | null;
  runId: string | null;
  /** settings.limiter is absent → one line «אין מגביל ראשי לסרט» with a jump to the control (C6; no tick) */
  limiterMissing: boolean;
  /** owner view only (actsAsOwner): how many cues were dropped because their sound and every alternative are marked bad */
  droppedBad?: number;
  method: typeof SOUND_DESIGN_METHOD;
}
/** What the planner is told (pure; the server fills it). */
export interface SoundPlanInput {
  sequenceId?: string;
  /** per sound: the C3 state for a credential that acts as the owner; absent → every sound is treated as unheard and nothing is hidden */
  heard?: Partial<Record<SoundDesignSfxId, 'ok' | 'bad' | 'unheard'>>;
  /** per sound: measured sample peak (dBFS; null = silent); absent → gainDb null */
  peaks?: Partial<Record<SoundDesignSfxId, number | null>>;
  /** open mode (warnsOpen at the server): an unheard sound stays offered (ticked by default unless under speech) */
  unheardAllowed: boolean;
  /** actsAsOwner: include droppedBad and filter alternatives by bad */
  ownerView: boolean;
}

// ------------------------------------------------------------------------------------------------------------------ the op
const Id = z.string().min(1).max(64);
export const ApplySoundSuggestionsArgsSchema = z.object({
  sequenceId: Id.optional(),
  /** the existing sounddesign run of this sequence (C10: one run, updated); absent = the op creates it */
  runId: Id.optional(),
  /** the built-in sounds the placements use, made by the server (makeSfx) with their measured sample peak */
  assets: z.array(z.object({ sfxId: z.enum(SOUND_DESIGN_SFX_IDS), asset: AssetSchema.omit({ id: true }), peakDbfs: z.number().max(0).nullable() }).strict()).min(1).max(SOUND_DESIGN_SOUNDS.length),
  /** the run's track, or create one named SOUND_DESIGN_TRACK_NAME (the op then passes the new id to every add_clip) */
  track: z.union([z.object({ trackId: Id }).strict(), z.object({ create: z.literal(true), name: z.string().min(1).max(128) }).strict()]),
  /** set only when the op creates the track: ducking under these fully transcribed tracks (C5), SOUND_DESIGN_LIMITS numbers */
  duck: z.object({ sourceTrackIds: z.array(Id).min(1).max(32) }).strict().nullable(),
  placements: z.array(z.object({
    key: z.string().min(1).max(160), kind: z.enum(CUE_KINDS), anchorClipId: Id, cueAt: RationalTimeSchema,
    sfxId: z.enum(SOUND_DESIGN_SFX_IDS), start: RationalTimeSchema, gain: z.number().min(0).max(1),
  }).strict()).min(1).max(SOUND_DESIGN_LIMITS.maxPlacements),
  steps: z.array(z.string().max(400)).max(50),
  /** «הציעו שוב» (additive, decisions 2026-12-02): keys of this run whose recorded clip is gone (removed by hand) that the server
   * places again on purpose; the op's `served` check skips exactly these (a key whose recorded clip is still live stays refused) */
  again: z.array(z.string().min(1).max(160)).min(1).max(SOUND_DESIGN_LIMITS.maxPlacements).optional(),
}).strict();
export type ApplySoundSuggestionsArgs = z.infer<typeof ApplySoundSuggestionsArgsSchema>;
/** apply_sound_suggestions OpResult.output. */
export interface ApplySoundSuggestionsOutput { runId: string; trackId: string; clipIds: Record<string, string>; assetIds: Partial<Record<SoundDesignSfxId, string>>; deduplicated: SoundDesignSfxId[] }

// ------------------------------------------------------------------------------------------------------------------ refusals
/** One refusal: an existing OpError code, the reason (details.reason, the i18n key), English with the next step. Hebrew: i18n soundDesign.ts HE_SOUND_DESIGN. */
export interface SoundDesignRefusalRow<A extends unknown[]> { code: OpErrorCode; reason: string; message: (...a: A) => string; hint: string }
const refusal = <A extends unknown[]>(code: OpErrorCode, reason: string, message: (...a: A) => string, hint: string): SoundDesignRefusalRow<A> => ({ code, reason, message, hint });
/** Every refusal of apply_sound_suggestions (fixed English; packages/evals/src/sounddesign-wording.test.ts keeps the Hebrew in step). */
export const SOUND_DESIGN_REFUSALS = {
  notBuilt: refusal('unknown_op', 'sounddesign_not_built', () => 'apply_sound_suggestions: sound suggestions are not built in this build yet', 'Nothing was changed. Update the editor and try again.'),
  notBuiltin: refusal('invalid_args', 'sound_not_builtin', (sfxId: string) => `the sound ${sfxId} is not one of the built-in sounds of sound suggestions`, 'Sound suggestions place only the editor\'s own ten sounds; add other sounds with add_clip.'),
  assetMissing: refusal('invalid_args', 'sound_asset_missing', (sfxId: string) => `no asset was given for the sound ${sfxId}`, 'Plan again: the server makes every sound a placement uses.'),
  tooLoud: refusal('invalid_args', 'sound_too_loud', (key: string) => `the level of ${key} is above the ceiling of sound suggestions (-10 dBFS sample peak)`, 'Plan again: levels come from the measured peak and never raise a sound.'),
  duplicateKey: refusal('invalid_args', 'sound_duplicate_key', (key: string) => `the suggestion ${key} is given twice`, 'Give each suggestion once.'),
  served: refusal('invalid_args', 'sound_already_served', (key: string) => `the suggestion ${key} was already placed by sound suggestions`, 'Plan again: a placed suggestion, or one removed by hand, is not offered again by itself.'),
  trackNotOurs: refusal('invalid_args', 'sound_track_not_ours', (trackId: string) => `track ${trackId} is not the sound-effects track of this sequence`, 'Plan again: the plan names the track of sound suggestions, or one is created.'),
  runNotOurs: refusal('invalid_args', 'sound_run_not_ours', (runId: string) => `run ${runId} is not the sound-suggestions run of this sequence`, 'Plan again: the plan names the run of this sequence.'),
  anchorMissing: refusal('not_found', 'sound_anchor_missing', (clipId: string) => `the clip ${clipId} a suggestion belongs to is not in the sequence`, 'Plan again: the film changed since the plan was made.'),
} as const;
export type SoundDesignRefusalKey = keyof typeof SOUND_DESIGN_REFUSALS;
export function soundDesignRefusal<K extends SoundDesignRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof SOUND_DESIGN_REFUSALS)[K]['message']>): OpError {
  const r = SOUND_DESIGN_REFUSALS[key] as SoundDesignRefusalRow<unknown[]>;
  return new OpError(r.code, r.message(...values), { reason: r.reason, ...details }, r.hint);
}

/**
 * The routes' refusals (apps/server/src/soundDesign/routes.ts). Fixed English with the next step; Hebrew in i18n soundDesign.ts. The
 * texts a guarded-mode agent can receive never name a booth answer (re-decision: no leak).
 */
export const SOUND_DESIGN_API = {
  notBuilt: { status: 501, code: 'sounddesign_not_built', message: () => 'sound suggestions are not built in this build yet', hint: 'Nothing was changed. Update the editor and try again.' },
  ownerRequired: { status: 403, code: 'owner_required', message: () => 'in guarded mode sound suggestions are applied from the owner\'s editor window only', hint: 'The owner can apply them from the Sound tab, or switch to open mode in Settings › Access. get_sound_suggestions still lists them.' },
  proposeOnly: { status: 403, code: 'insufficient_scope', message: () => 'this credential may only propose edits, and sound suggestions cannot be proposed: they are applied through an internal step that a proposal does not carry', hint: 'Ask the project owner to apply them, or for a grant in edit mode. get_sound_suggestions still lists them.' },
  staleRevision: { status: 409, code: 'stale_revision', message: (expected: number, current: number) => `the project changed since the plan (revision ${expected}, now ${current})`, hint: 'Ask for the suggestions again and apply from the new list.' },
  unknownSuggestion: { status: 422, code: 'unknown_suggestion', message: (key: string) => `the suggestion ${key} is not in the plan any more`, hint: 'Ask for the suggestions again: the film changed, or the suggestion was placed or removed.' },
  notAlternative: { status: 422, code: 'sound_not_alternative', message: (key: string, sfxId: string) => `${sfxId} is not one of the sounds offered for ${key}`, hint: 'Choose one of the suggestion\'s alternatives.' },
  notHeard: { status: 409, code: 'sound_not_heard', message: (name: string) => `the sound "${name}" has not been marked good in the review booth on this computer`, hint: 'Listen to it in the sound-suggestions card or the review booth and mark it, then apply again; in open mode it may be applied unheard.' },
  markedBad: { status: 409, code: 'sound_marked_bad', message: (name: string) => `the sound "${name}" was marked not good in the review booth`, hint: 'Choose another sound for the suggestion, or leave it out.' },
  nothingChosen: { status: 422, code: 'nothing_chosen', message: () => 'no suggestion was chosen', hint: 'Tick at least one suggestion.' },
} as const;
export type SoundDesignApiKey = keyof typeof SOUND_DESIGN_API;

/** The pure planner and helpers say this until W1 builds them; the routes answer 501 sounddesign_not_built. */
export class SoundDesignNotBuilt extends Error {
  constructor(what: string) { super(`${what}: sound suggestions are not built in this build yet`); this.name = 'SoundDesignNotBuilt'; }
}

// ------------------------------------------------------------------------------------------------------------------ wire types
/**
 * GET /api/v1/sound-design/sounds (observe; MCP: inside get_sound_suggestions). One row per sound of the ten. `heard`, `recipe` and
 * `boothItemId`'s use are for a credential that acts as the owner (actsAsOwner); every other credential gets the row without them.
 * peakDbfs and contentSha256 are measured on THIS server's bytes (stereo 48 kHz s16, max over both channels; C6); null when ffmpeg
 * could not make the sound here (`unavailable` then says why, from sfx.ts's own refusal: sfx_unavailable …).
 */
export interface SoundDesignSoundRow {
  sfxId: SoundDesignSfxId;
  name: { he: string; en: string };
  seconds: T.RationalTime;
  peakDbfs: number | null;
  contentSha256: string | null;
  /** `sfx:<id>`: the booth item; its audio is GET /api/v1/booth/items/sfx:<id>/audio (owner's session; x-pf-content-sha256) */
  boothItemId: string;
  recipe?: string;
  heard?: 'ok' | 'bad' | 'unheard';
}
export interface SoundDesignSoundsView { sounds: SoundDesignSoundRow[]; unavailable: { code: string; message: string } | null; boothBuilt: boolean }
/** GET /api/v1/projects/:id/sound-suggestions?sequenceId= (observe; MCP get_sound_suggestions). */
export interface SoundDesignPlanView {
  revision: number;
  mode: 'open' | 'guarded';
  plan: SoundPlan;
  /** «כללי עריכה קבועים, לא האזנה לסרט» and, for a non-owner, that the owner's choices apply at apply time */
  note: string;
}
/** POST /api/v1/projects/:id/sound-suggestions/apply (edit; MCP apply_sound_suggestions). */
export const SoundDesignApplyBodySchema = z.object({
  expectedRevision: z.number().int().min(0),
  sequenceId: Id.optional(),
  keys: z.array(z.string().min(1).max(160)).min(1).max(SOUND_DESIGN_LIMITS.maxPlacements),
  /** key → one of the suggestion's alternatives */
  replace: z.record(z.string().min(1).max(160), z.enum(SOUND_DESIGN_SFX_IDS)).optional(),
  /** key → 0 or −6 dB */
  levelStep: z.record(z.string().min(1).max(160), z.union([z.literal(0), z.literal(-6)])).optional(),
  /** «הציעו שוב» (additive, decisions 2026-12-02): the keys may name suggestions the run served whose clip was removed by hand; the
   * server plans them again as if never served (they still pass the density limits) and places them. Absent: such keys are unknown. */
  again: z.literal(true).optional(),
}).strict();
export type SoundDesignApplyBody = z.infer<typeof SoundDesignApplyBodySchema>;
export interface SoundDesignApplyAnswer {
  revision: number;
  transactionId: string;
  runId: string;
  trackId: string;
  placed: { key: string; clipId: string; sfxId: SoundDesignSfxId; gain: number; heard: boolean }[];
  /** open mode: what was placed without being heard («לא הושמע») and the warning rows recorded for GET /api/v1/open-warnings */
  openWarnings: { code: string; he: string; en: string; [fact: string]: string | number }[];
}
