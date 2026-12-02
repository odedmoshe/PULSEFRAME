/**
 * «הקלטה» — where the interface meets W2's engines and the browser (wave 8 capture, builder W3). W2's files are not in the contract
 * (only their ports and handles are), so this module finds them by NAME at build time and says honestly when they are absent:
 *   ./capture.engine.ts   exports a function named createCapture* (ports: CapturePorts) => CaptureHandle
 *   ./voiceOver.engine.ts exports a function named createVoiceOver* (ports: VoiceOverPorts) => VoiceOverHandle   (shape below: W3's reading
 *                         of capture-w2.md §3; if W2 built it differently the integrator changes THIS file only)
 * With neither file the host shows i18n capture.notBuilt and nothing is recorded. The glob is eager: a missing file is simply absent.
 */
import type { PlayerCapturePort, CaptureHandle, CapturePorts, CaptureState } from './capture.contract.ts';
import { captureApi } from './captureApi.ts';

/** The voice-over's handle as the host uses it: the capture handle's lifecycle, with the film's sound while recording. */
export interface VoiceOverHandle extends Omit<CaptureHandle, 'prepare'> {
  /** prepareCapture BEFORE the mic opens, then the mic; `filmMuted` silences the film on the output only */
  prepare(o: { filmMuted: boolean }): Promise<void>;
  /** the film's sound on the output while recording (normal / muted); output only, never an edit */
  setFilmMuted(muted: boolean): void;
}
/** The browser ports of the capture engine without the screen and recorder ones, plus the editor's Player (play/pause/playing/frame are its own members; the three capture methods are PlayerCapturePort). */
export interface VoiceOverPorts extends Omit<CapturePorts, 'getDisplayMedia' | 'createRecorder' | 'isTypeSupported'> { player: PlayerCapturePort & { play(): Promise<void>; pause(): void; readonly playing: boolean; readonly frame: number } }
export interface Engines {
  createCapture: ((ports: CapturePorts) => CaptureHandle) | null;
  createVoiceOver: ((ports: VoiceOverPorts) => VoiceOverHandle) | null;
}
type Mod = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore vite's glob is not in this project's ambient types
const MODS: Record<string, Mod> = import.meta.glob(['./capture.engine.ts', './voiceOver.engine.ts'], { eager: true }) ?? {};
const pick = <F>(m: Mod | undefined, prefix: string): F | null => {
  if (!m) return null;
  const k = Object.keys(m).find((n) => n.startsWith(prefix) && typeof m[n] === 'function');
  return k ? (m[k] as F) : null;
};
export function loadEngines(mods: Record<string, Mod> = MODS): Engines {
  const by = (suffix: string) => Object.entries(mods).find(([p]) => p.endsWith(suffix))?.[1];
  return { createCapture: pick(by('capture.engine.ts'), 'createCapture'), createVoiceOver: pick(by('voiceOver.engine.ts'), 'createVoiceOver') };
}

/** TEST and PROOF only: smaller backlog bounds and timeslice, set by a labelled global (never read in a normal session). */
type ProofHook = { __pfCaptureTest?: NonNullable<CapturePorts['test']> };
export function browserPorts(onState: (s: CaptureState) => void): CapturePorts {
  const md = (): MediaDevices => {
    if (!navigator.mediaDevices) throw Object.assign(new Error('no media devices'), { name: 'NotSupportedError' });
    return navigator.mediaDevices;
  };
  const test = (globalThis as ProofHook).__pfCaptureTest;
  return {
    getDisplayMedia: (c) => md().getDisplayMedia(c),
    getUserMedia: (c) => md().getUserMedia(c),
    isTypeSupported: (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
    createRecorder: (s, o) => new MediaRecorder(s, o),
    isSecureContext: () => globalThis.isSecureContext === true,
    now: () => performance.now(),
    api: captureApi,
    onState,
    ...(test ? { test } : {}),
  };
}
