/**
 * Whether the teach dialog is open, and for which clip (wave 8 teach). Kept outside the editor store so no shared file changes: a
 * tiny subscribable value the chip and the palette command set and TeachHost reads (useSyncExternalStore), as craft.state.ts does.
 * Never persisted. Close it through craft.state.ts closeSurface's rule (focus back to the opener first, in the same task).
 */
export type TeachSurface = null | { clipId: string };
let current: TeachSurface = null;
const listeners = new Set<() => void>();
export const teachSurface = {
  get: (): TeachSurface => current,
  set(next: TeachSurface): void { current = next; for (const l of listeners) l(); },
  subscribe(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); },
};

/** True once the chip, the dialog and the palette entry are built (TeachDialog.tsx re-exports it; kept here so the command module stays light). */
export const TEACH_UI_BUILT: boolean = true;

/**
 * Close the dialog and give the focus back, in that one task and focus first (the rule of craft.state.ts closeSurface): the focus is
 * on `back` before the dialog is gone, so the next key typed goes there. `back` null or no longer in the page: nothing is focused.
 */
export function closeTeach(back: HTMLElement | null | undefined): void {
  if (back && back.isConnected) back.focus();
  teachSurface.set(null);
}
