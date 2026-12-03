/**
 * Opening «הקלטה» from anywhere (wave 8 capture; complete, lead): the ImportMenu item, the palette commands and the transport button call
 * openCapture; CaptureHost listens with onCaptureOpen. A window event, so W3 needs no field in the editor store.
 */
export type CaptureOpenKind = 'record' | 'voice-over';
const EVENT = 'pf-capture-open';
export function openCapture(kind: CaptureOpenKind): void {
  globalThis.dispatchEvent?.(new CustomEvent<CaptureOpenKind>(EVENT, { detail: kind }));
}
/** Subscribes; returns the unsubscribe. */
export function onCaptureOpen(f: (kind: CaptureOpenKind) => void): () => void {
  const h = (e: Event) => f((e as CustomEvent<CaptureOpenKind>).detail);
  globalThis.addEventListener?.(EVENT, h);
  return () => globalThis.removeEventListener?.(EVENT, h);
}
