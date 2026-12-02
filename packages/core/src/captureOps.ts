/**
 * «הקלטה» — the public op place_recording (wave 8 `capture`; plan §3.2 with verify C8). The REGISTRATION (name, version, args,
 * description) is lead-built and frozen; the body is BUILDER W1's. Until W1 builds it the body refuses with the typed not-built refusal
 * (CAPTURE_REFUSALS.notBuilt) and changes nothing.
 *
 * What W1 builds (one transaction = one undo; precedent apply_take, takeOps.ts: each step through getOp(...).apply, its own refusal
 * passed on with details.step and details.stepOp):
 *  - checks first: a role given twice → duplicateRole; screen/camera on a non-video asset or voice on a non-audio asset → roleMismatch
 *    (an unknown asset → add_clip's own not_found); layoutId without exactly one screen and one camera → layoutNeedsPair;
 *  - lanes: add_track video for a screen take; add_track video for a camera take, made AFTER the screen lane so newTrack puts it
 *    directly above (ops.ts newTrack: above every picture track, below adjustment/titles); add_track audio for a voice take; a screen
 *    or camera take whose asset has sound gets its own audio lane (computerSound / cameraSound) through add_clip's audioTrackId. Lane
 *    names: args.laneNames (the editor passes them in its interface language), else CAPTURE_LANE_NAMES.he;
 *  - add_clip per take with explicit trackId (and audioTrackId when the asset has sound), start/sourceIn/duration as given;
 *  - apply_layout(layoutId, [screenClip, cameraClip]) when given (cells bottom-up by track index: cell 1 = screen, cell 2 = window);
 *  - output: PlaceRecordingOutput. Assets stay on undo (as with every import). The new lanes sit ABOVE the existing film and cover it
 *    (intended; the toast says so, C8).
 * Undo: the store's ordinary entity diffs (tracks, trackOrder, clips).
 */
import { defineOp } from './ops.ts';
import { CAPTURE_OP, captureRefusal, PlaceRecordingArgsSchema } from './captureContract.ts';

/** True once W1 has built the body (the fuzz generator, the web and the proof read it). */
export const CAPTURE_OPS_BUILT: boolean = false;

defineOp({
  name: CAPTURE_OP,
  version: 1,
  description: 'Place the takes of one recording session (screen, camera, voice; recorded in the editor\'s page) on new lanes in one undoable step: each take at its frame-aligned start with its exact sourceIn, the camera lane directly above the screen lane, and with layoutId the camera as a picture-in-picture window (apply_layout). The new lanes sit above the existing film.',
  args: PlaceRecordingArgsSchema,
  apply(d, a, ctx) {
    void d; void a; void ctx;
    throw captureRefusal('notBuilt', {});
  },
});
