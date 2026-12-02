/**
 * «ייבוא ציר זמן» — the internal op apply_timeline_import (wave 8 interchange; verify C7, C10). The REGISTRATION (name, version,
 * internal, args, description) is lead-built and frozen; the body is BUILDER W1's. Until W1 builds it the body refuses with the typed
 * not-built refusal (TIMELINE_IMPORT_REFUSALS.notBuilt) and changes nothing.
 *
 * What W1 builds (contract header; verify C10):
 *  - one new sequence (no format: the project frame) through add_sequence's own body semantics with 'empty' tracks (MAX_SEQUENCES
 *    applies: its refusal passes through); then its tracks in args order (picture tracks first), `off` → hidden / muted;
 *  - each clip, one by one, through the EXPORTED guards: asset exists and is video/audio/image (asset_missing / asset_kind), source
 *    bounds with speed (source span = duration × speed; source_outside), assertAligned (not_aligned), assertFree (overlap), the add_clip
 *    freeze rules (freeze_rule); a clip that fails is SKIPPED into output.skipped with its reason and the guard's message — never a
 *    refusal of the whole import. Write nothing for a clip before its checks pass (no partial clip to roll back);
 *  - then, on placed clips: transitionIn via checkTransition (ops.ts, exported for this) → else output.partial transition_handle;
 *    crossfadeIn with set_audio_crossfade's semantics (earlier clip lengthened, equal fades; handle checked) → else crossfade_handle;
 *    links per linkKey with link_clips' rules (same start, duration, speed, direction; no freeze; 2..8 clips; different tracks) → else
 *    link_rule;
 *  - markers (each frame-aligned, else skipped: validate.ts refuses an unaligned marker and would refuse the whole commit);
 *  - refuses `empty` only when no clip was placed and no marker was written.
 * Undo: the generic entity restore (store undo is a full diff); affectedIds list the sequence, its tracks, clips and markers.
 */
import { defineOp } from '../ops.ts';
import { ApplyTimelineImportArgsSchema, TIMELINE_IMPORT_OP, timelineImportRefusal } from './contract.ts';

/** True once W1 has built the body (the fuzz test, the routes and the proof read it). */
export const TIMELINE_IMPORT_OP_BUILT: boolean = false;

defineOp({
  name: TIMELINE_IMPORT_OP,
  version: 1,
  internal: true,
  description: 'Add a timeline read from another editor\'s file as one new sequence, in one step: its picture and sound tracks with the clips the server planned (bound to files of the project, snapped to the project frames), its dissolves, crossfades, links and markers, and a red marker for each clip whose file is missing. A clip that cannot be placed is skipped and listed, never the whole import.',
  args: ApplyTimelineImportArgsSchema,
  apply(d, a, ctx) {
    void d; void a; void ctx;
    throw timelineImportRefusal('notBuilt', {});
  },
});
