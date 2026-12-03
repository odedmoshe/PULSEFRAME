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
 * The browser's ports (capture.engine.ts browserCapturePorts). The product reads no test global here (lead clean-up 2026-12-02: the
 * labelled capture test hook left the product bundle): the engines run with their own bounds and their own 3 s countdown, and
 * the a11y audit holds the countdown from the page side (a11y-capture.ts, labelled).
 */
export function browserPorts(onState: (s: CaptureState) => void): CapturePorts {
  return browserCapturePorts(onState);
}
