/**
 * Whether the palette's «הפעלת מיומנות…» dialog is open (wave 8 skills), as teach.state.ts does for the teach dialog: a tiny
 * subscribable value outside the editor store. Never persisted.
 */
export type SkillsSurface = null | { targets: string[] };
let current: SkillsSurface = null;
const listeners = new Set<() => void>();
export const skillsSurface = {
  get: (): SkillsSurface => current,
  set(next: SkillsSurface): void { current = next; for (const l of listeners) l(); },
  subscribe(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); },
};
/** True once «שמירה כמיומנות…», the run dialog and the palette entry are built (W3). Until then nothing of skills is shown. */
export const SKILLS_UI_BUILT: boolean = false;
