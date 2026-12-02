/**
 * «הצעות סאונד» — the card in the Sound tab (wave 8 sounddesign). Mounted by ONE pre-pass line as the first section of SoundPanel, and
 * only once SOUND_DESIGN_UI_BUILT, so no dead card is shown. BUILDER W3 owns this file (and the other files of this folder except
 * soundDesignApi.ts, sounddesign.testids.ts and ghostSfx.ts, which are frozen) after the pre-pass. What W3 builds: plan §3.6 as
 * corrected by verify C4 (tiles «טוב»/«לא טוב» only, never «דלגו»; «החליפו» from CUE_ALTERNATIVES with ▶ and an answer in its row for a
 * sound that is not ok), C5 (speech lines), C6 (no limiter tick: the one line with a jump to SoundPanel's limiter), C10 (removed by hand,
 * kept rows), C11 (listen in place with editor.showGhost as it is, cleared on unmount, at the end of its 4 s and on any revision change;
 * disabled with a sentence while an audience version is viewed), C12 (wording), and the re-decision (open mode: unheard rows tickable
 * and marked «לא הושמע»).
 */
import type { ReactElement } from 'react';

/** True once W3 has built the card (the mount, the test ids test and the proof read it). */
export const SOUND_DESIGN_UI_BUILT: boolean = false;

export function SoundDesignCard(): ReactElement | null {
  return null;
}
