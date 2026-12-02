/**
 * «הצעות סאונד» — the internal op apply_sound_suggestions (wave 8 `sounddesign`). The REGISTRATION (name, version, internal, args,
 * description) is lead-built and frozen; the body is BUILDER W1's. Until W1 builds it the body refuses with the typed not-built refusal
 * (SOUND_DESIGN_REFUSALS.notBuilt) and changes nothing.
 *
 * What W1 builds (contract header; verify C2, C10):
 *  - every asset: kind audio, origin generated, procedural.id === its sfxId (one of the ten) → else notBuiltin; added to the library
 *    deduplicated by contentHash, pushed to `affected` only when new (packOps.ts add_builtin_music), so undo keeps an asset that was there;
 *  - the track: { trackId } must be the run's track (trackNotOurs) — or { create } makes an audio track named `name` and, with `duck`,
 *    sets ducking through set_ducking's own body (SOUND_DESIGN_LIMITS numbers); EVERY add_clip gets that track id (C2a);
 *  - each placement: its sfxId has an asset in `assets` (assetMissing), gain ≤ soundGainCap(peak) (tooLoud), key unique (duplicateKey)
 *    and not in the run's cues (served), anchor clip in the sequence (anchorMissing); placed through add_clip's own schema and body, then
 *    the gain through set_clip_gain's body; add_clip's own refusals (overlap, locked track) pass through with the step index in details;
 *  - the run: runId given → must be this sequence's sounddesign run (runNotOurs), updated in place; absent → a new run with ctx.newId;
 *    params.cues gains every placed key (SoundDesignCueRecordSchema), createdIds/fingerprints/ranges as templates record them
 *    (runFingerprints), steps from the args; written LAST.
 * Undo: the generic entity restore (asset, track, trackOrder, clip, recipeRun are entities).
 */
import { defineOp } from './ops.ts';
import { ApplySoundSuggestionsArgsSchema, SOUND_DESIGN_OP, soundDesignRefusal } from './soundDesignContract.ts';

/** True once W1 has built the body (the fuzz test, the routes and the proof read it). */
export const SOUND_DESIGN_OPS_BUILT: boolean = false;

defineOp({
  name: SOUND_DESIGN_OP,
  version: 1,
  internal: true,
  description: 'Place the sound suggestions the server planned, as one step: the editor\'s own built-in sounds (added to the library once, by content) on the sequence\'s sound-effects track, each at its planned start and level, and record which suggestions were placed so they are not offered again.',
  args: ApplySoundSuggestionsArgsSchema,
  apply(d, a, ctx) {
    void d; void a; void ctx;
    throw soundDesignRefusal('notBuilt', {});
  },
});
