/**
 * The interchange runtime (wave 8 interchange; contract.ts InterchangeRuntime). BUILDER W2 owns this file. Until W2 builds it every call
 * answers 501 interchange_not_built (and INTERCHANGE_RUNTIME_BUILT is false: the proof reads it).
 *
 * What W2 builds (contract.ts RULES; plan §3.6 as corrected by verify C6, C7, C9): exportTimeline (outputDoc for the 404, forPrincipal,
 * toInterchange, writeOtio / writeXmeml, fileName from the sequence name cleaned + INTERCHANGE_FORMAT_INFO ext, notes merged by code),
 * plan (readOtio with the project rate, suggestBindings, planImport dry, the answer with revision), apply (read + plan again, the
 * owner's bindings over the suggested — unknownRef / badBinding —, name default, ONE gov.commitAs({ allowInternal: true, label:
 * 'Import a timeline', expectedRevision: body.expectedRevision ?? p.revision, ops: [apply_timeline_import] }), skipped clips → notes
 * ix_clip_skipped). InterchangeError → interchangeError(key, details, arg). InterchangeNotBuilt → 501.
 */
import { type InterchangeDeps, type InterchangeRuntime, notBuiltInterchangeRuntime } from './contract.ts';

/** True once W2 has built the runtime. */
export const INTERCHANGE_RUNTIME_BUILT: boolean = false;

export function createInterchangeRuntime(deps: InterchangeDeps): InterchangeRuntime {
  void deps;
  return notBuiltInterchangeRuntime;
}
