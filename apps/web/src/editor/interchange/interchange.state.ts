/**
 * Which of the two interchange dialogs is open (wave 8 interchange). Kept outside the editor store so no shared file changes: a tiny
 * subscribable value the two File menu items set and InterchangeHost reads (useSyncExternalStore), as teach.state.ts does. Never persisted.
 * Closing gives the focus back to the File menu button in the SAME task, before the dialog is gone (the rule of craft.state.ts
 * closeSurface), so no deferred focus is needed (apps/web/src/deferredFocus.test.ts).
 */
export type InterchangeSurface = null | 'export' | 'import';
let current: InterchangeSurface = null;
const listeners = new Set<() => void>();
export const interchangeSurface = {
  get: (): InterchangeSurface => current,
  set(next: InterchangeSurface): void { current = next; for (const l of listeners) l(); },
  subscribe(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); },
};
export const openInterchange = (which: 'export' | 'import'): void => interchangeSurface.set(which);

/** The File menu button (Header.tsx FileMenu, data-testid file-menu): where the focus goes when a dialog closes. */
export function fileMenuButton(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-testid="file-menu"]');
}
/** Close the open dialog: the focus is on the File menu button before the dialog is gone. A button no longer in the page: nothing is focused. */
export function closeInterchange(back: HTMLElement | null = fileMenuButton()): void {
  if (back && back.isConnected) back.focus();
  interchangeSurface.set(null);
}
