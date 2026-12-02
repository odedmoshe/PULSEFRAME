/**
 * «הקלטה» — where the interface meets W2's engines and the browser (wave 8 capture). The integrator replaced W3's name-prefix glob with
 * plain static imports of the two engines (lead decision after W3): typed, and a missing engine is a build error, not a runtime guess.
 */
import type { CapturePorts, CaptureState } from './capture.contract.ts';
import { browserCapturePorts, createCaptureEngine } from './capture.engine.ts';
import { createVoiceOverEngine } from './voiceOver.engine.ts';

export type { VoiceOverHandle, VoiceOverState } from './capture.contract.ts';
export type { VoiceOverPorts } from './voiceOver.engine.ts';
export type { CaptureEngineSetup } from './capture.engine.ts';

/** The two engines the host starts. */
export const ENGINES = { createCapture: createCaptureEngine, createVoiceOver: createVoiceOverEngine } as const;

/**
 * TEST, PROOF and AUDIT only: smaller backlog bounds and timeslice, and the countdown's seconds (the a11y audit holds the 3-2-1 overlay
 * long enough to measure it), set by a labelled global (never read in a normal session).
 */
type ProofHook = { __pfCaptureTest?: NonNullable<CapturePorts['test']> & { countdownSeconds?: number } };
/** The countdown's seconds the proof or audit set (labelled global), or undefined (the engines' own 3). */
export function proofCountdownSeconds(): number | undefined {
  const n = (globalThis as ProofHook).__pfCaptureTest?.countdownSeconds;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}
/** The browser's ports (capture.engine.ts browserCapturePorts) with the proof's labelled bounds when the proof set them. */
export function browserPorts(onState: (s: CaptureState) => void): CapturePorts {
  const t = (globalThis as ProofHook).__pfCaptureTest;
  if (!t) return browserCapturePorts(onState);
  const { countdownSeconds: _c, ...bounds } = t;
  return browserCapturePorts(onState, bounds);
}
