/**
 * «הצעות סאונד» — the server runtime (wave 8 `sounddesign`). BUILDER W2 owns this file (and may add soundDesign/sounds.ts, peak.ts and
 * their tests) after the pre-pass; the contract (contract.ts) and the checks (routes.ts) are lead-owned and frozen. Until W2 builds it,
 * createSoundDesignRuntime returns the not-built runtime and every route answers 501 sounddesign_not_built after its checks.
 *
 * What W2 builds (contract.ts header; verify C3–C6, C10; re-decision 2026-12-02):
 *  - sounds(): renders the ten through sfx.ts renderSfx on the preview lane (cached per process), measures the sample peak (stereo
 *    48 kHz s16, max over both channels; 20·log10(max|s|/32768)) and the contentHash; for ctx.ownerView reads the booth file
 *    (readOwnerReview(dataDir)), the booth items (boothRegistry()) and answers heard = heardOf(item, answer, contentHash) and the recipe;
 *    an ffmpeg failure fills `unavailable` from sfx.ts's own ApiError (sfx_unavailable …), never a made-up state.
 *  - plan(): planSoundSuggestions(doc, { sequenceId, heard (ownerView only), peaks, unheardAllowed, ownerView }) on the reader document;
 *    note: SOUND_DESIGN_METHOD words and, for a non-owner, that the owner's choices apply at apply time.
 *  - apply(): store revision === body.expectedRevision (else stale_revision); re-plan; keys in the plan (unknown_suggestion); replace in
 *    the suggestion's alternatives (sound_not_alternative) and not bad (sound_marked_bad); guarded + unheard → sound_not_heard; makeSfx
 *    each sound used (lane 'add', storage ceiling) and CHECK its contentHash equals the one measured (else 500, nothing committed); gains
 *    by soundLevel(peak, levelStep); ONE gov.commitAs of apply_sound_suggestions with allowInternal (templates.ts applyTemplateFor
 *    pattern), always the run's track id or { create } (C2a); open mode with unheard placed → openWarning('sound_unheard', { count,
 *    sounds }) in the answer and ONE succeeded job row of type SOUND_DESIGN_RECORD_JOB_TYPE whose input holds openWarnings.
 */
import { notBuiltSoundDesignRuntime, type SoundDesignDeps, type SoundDesignRuntime } from './contract.ts';

/** True once W2 has built this runtime (the proof reads it). */
export const SOUND_DESIGN_RUNTIME_BUILT: boolean = false;

export function createSoundDesignRuntime(deps: SoundDesignDeps): SoundDesignRuntime {
  void deps;
  return notBuiltSoundDesignRuntime;
}
