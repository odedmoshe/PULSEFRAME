/**
 * «הקלטה» — where the interface meets W2's engines and the browser (wave 8 capture, builder W3). W2's files are not in the contract
 * (only their ports and handles are), so this module finds them by NAME at build time and says honestly when they are absent:
 *   ./capture.engine.ts   exports a function named createCapture* (ports: CapturePorts) => CaptureHandle
 *   ./voiceOver.engine.ts exports a function named createVoiceOver* (ports: VoiceOverPorts) => VoiceOverHandle   (shape below: W3's reading
 *                         of capture-w2.md §3; if W2 built it differently the integrator changes THIS file only)
 * With neither file the host shows i18n capture.notBuilt and nothing is recorded. The glob is eager: a missing file is simply absent.
 */
import type { PlayerCapturePort, CaptureHandle, CapturePorts, CaptureProblem, CaptureState } from './capture.contract.ts';
import { captureApi } from './captureApi.ts';

/** W2's real API (capture.engine.ts / voiceOver.engine.ts of wt/cap-w2): the shapes are structural here so this file needs no import of them. */
export interface CaptureSetup { projectId: string }
export interface VoiceOverPlacementLike { anchor?: unknown; start?: unknown; sourceIn?: unknown }
export type VoiceOverStateLike =
  | { kind: 'idle' } | { kind: 'preparing' } | { kind: 'ready'; latencySamples: number; latencyMs: number; sampleRate: number } | { kind: 'countdown'; left: number }
  | { kind: 'recording'; elapsedMs: number; savedBytes: number; backlogBytes: number; warnings: CaptureProblem[]; latencySamples: number; latencyMs: number; film: 'normal' | 'muted' }
  | { kind: 'finishing'; endedBy: string }
  | { kind: 'done'; session: string; importJobId: string | null; voiceOver: unknown; placement: VoiceOverPlacementLike | null; endedBy: string; interrupted: boolean }
  | { kind: 'failed'; problem: CaptureProblem };
export interface VoiceOverHandleLike {
  prepare(): Promise<void>; start(): Promise<void>; setFilm(f: 'normal' | 'muted'): void; cancelCountdown(): void;
  stop(): Promise<Extract<VoiceOverStateLike, { kind: 'done' }> | null>; discard(): Promise<void>; release(): void; tracks(): readonly MediaStreamTrack[];
}
export interface VoiceOverPortsLike {
  player: PlayerCapturePort; play(): Promise<void> | void; pause(): void; frameRate(): { num: number; den: number };
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>; api: CapturePorts['api']; projectId: string; now(): number; onState(s: VoiceOverStateLike): void; test?: CapturePorts['test'];
}
export interface Engines {
  createCapture: ((ports: CapturePorts, setup: CaptureSetup) => CaptureHandle) | null;
  createVoiceOver: ((ports: VoiceOverPortsLike) => VoiceOverHandleLike) | null;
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
