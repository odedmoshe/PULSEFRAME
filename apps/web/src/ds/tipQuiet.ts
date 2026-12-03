/**
 * Closing every open tooltip at once, and keeping them closed until the pointer really moves. Used when the whole layout turns
 * (the language toggle mirrors the page): the control that lands under a still pointer must not open its tooltip, and one that
 * was open must not stay behind over the toolbar (audit sweep 1, 2026-12-02). A layout change makes the browser send mouse events
 * with no movement; only a move with a distance opens tooltips by hover again. Keyboard focus is not affected.
 */
type Closer = () => void;
const closers = new Set<Closer>();
let quiet = false;

/** A tooltip registers how to close itself while it is mounted; returns the unregister. */
export function onCloseTips(close: Closer): () => void { closers.add(close); return () => { closers.delete(close); }; }
/** Closes every tooltip and holds hover-opening until the pointer moves. */
export function closeAllTips() { quiet = true; for (const c of [...closers]) c(); }
/** May a hover open a tooltip now? */
export const hoverMayOpen = () => !quiet;
/** A pointer move: one with a distance ends the quiet. */
export function notePointerMove(dx: number, dy: number) { if (quiet && (dx !== 0 || dy !== 0)) quiet = false; }
