/**
 * «הצעות סאונד» — the pure planner (wave 8 `sounddesign`). BUILDER W1 owns this file after the pre-pass; the lead fixed the signatures
 * and the contract (soundDesignContract.ts). Until W1 builds it, every function throws SoundDesignNotBuilt and the routes answer 501.
 *
 * What W1 builds (plan §3.2–3.3 as corrected by verify C5, C8, C9, C10; ramp cues and moves are cut):
 *  1. collect cues of the chosen sequence's unhidden video/text tracks (SOUND_FOR_TRANSITION, titles that are not credits, not captions
 *     and not drawn; the ending rule; freeze clips; element pictures; reveal from isKnownGrid beat analyses mapped through sourceIn and
 *     speed exactly); key them (cueKey); place by peakAt on the decisive frame `switchFrame(n, beatSwitchFrame(...))` (never ⌊n/2⌋
 *     again), start floored to the frame grid once, clamped ≥ 0;
 *  2. drop keys the run already served (live OR removed by hand: removedByHand, C10);
 *  3. existing-sound (C9): any audio clip whose asset is procedural (any procedural.id), a library `sound`, or an instrument sample,
 *     starting within minGap — camera audio and music never count; template sounds on the effects track are NOT ours (C2a);
 *  4. greedy acceptance by CUE_PRIORITY, start, key (`<`), with minGap, window/perWindow, film cap and track-busy;
 *  5. booth filter: bad → first alternative not bad, else dropped (droppedBad for the owner view); unheard → offered only when
 *     input.unheardAllowed (open mode), with reason 'unheard'; guarded → left out;
 *  6. speech: speechSourceTracks (C5) and 'speech' default off under a transcript phrase;
 *  7. kept: live run clips edited by hand ('edited') or whose anchor is gone ('cue-gone').
 * Determinism: only rational arithmetic and `<` string order; the gain comes from soundLevel with the server's peak.
 */
import * as T from '@pulseframe/time';
import type { MediaClip, ProjectDocument } from './schema.ts';
import { SoundDesignNotBuilt, type SoundPlan, type SoundPlanInput } from './soundDesignContract.ts';

/** True once W1 has built this file (tests, the routes and the proof read it). */
export const SOUND_DESIGN_PLAN_BUILT: boolean = false;

/** The plan for one sequence of `doc` (default the main one). Pure: no DOM, no Node; Node and Chromium give deep-equal plans (D9). */
export function planSoundSuggestions(doc: ProjectDocument, input: SoundPlanInput): SoundPlan {
  void doc; void input;
  throw new SoundDesignNotBuilt('planSoundSuggestions');
}

/**
 * C5: audio tracks of the sequence on which EVERY clip with sound has a transcript (any transcript, not only word-timed) are speech
 * sources; a track with some clips without one is left out and named. A track with no clip with sound is neither.
 */
export function speechSourceTracks(doc: ProjectDocument, sequenceId?: string): { sources: string[]; leftOut: { trackId: string; name: string }[] } {
  void doc; void sequenceId;
  throw new SoundDesignNotBuilt('speechSourceTracks');
}

/** C8: the sequence time of a transition's decisive frame: clip.start + switchFrame(frames, beatSwitchFrame(doc, clip, sequenceId)) frames. */
export function transitionCueAt(doc: ProjectDocument, clip: MediaClip, sequenceId?: string): T.RationalTime {
  void doc; void clip; void sequenceId;
  throw new SoundDesignNotBuilt('transitionCueAt');
}
