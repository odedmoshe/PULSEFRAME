/**
 * A tiny subscribable counter (wave 8 sounddesign): the palette command bumps it, the card (mounted once the Sound tab shows) opens its
 * section and scrolls to it. No focus is moved (deferredFocus.test.ts). Never persisted.
 */
let n = 0;
const listeners = new Set<() => void>();
export const soundDesignReveal = {
  get: (): number => n,
  request(): void { n += 1; for (const l of listeners) l(); },
  subscribe(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); },
};

/** True once the card is built (SoundDesignCard.tsx re-exports it for the mount; kept here so the command module does not import the card, which imports the store, which imports the commands). */
export const SOUND_DESIGN_UI_BUILT: boolean = true;
