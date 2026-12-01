/**
 * Whether the drawing mode is on, shared by the stage header's button, the mode over the canvas and the command (wave 8 ink, W3).
 * One small store: INK_MODE.on (inkKeys.ts, read by the editor's key dispatcher) follows it. `leave` is set by the mounted mode: the
 * button and Shift+D both go through it, so a drawing is never dropped without the question.
 */
import { useSyncExternalStore } from 'react';
import { INK_MODE } from './inkKeys.ts';

const listeners = new Set<() => void>();
export const inkSession = {
  get on(): boolean { return INK_MODE.on; },
  set(on: boolean): void { if (INK_MODE.on === on) return; INK_MODE.on = on; listeners.forEach((l) => l()); },
  subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; },
  /** set by the mounted mode: ask to leave (asks first when there are strokes) */
  leave: null as (() => void) | null,
};
export const useInkOn = (): boolean => useSyncExternalStore(inkSession.subscribe, () => inkSession.on);
