/**
 * «מנועים» in the interface (wave 8 engines, round 1). Mounted by one pre-pass line each, and only once ENGINES_UI_BUILT, so no dead
 * button is shown: Settings › «מנועים» (SettingsDialog.tsx: EnginesPanel), the media drawer's «מנועים» button opening the run dialog
 * (Library.tsx: EngineRunEntry), and the Inspector section of an engine result (InspectorObject.tsx: EngineRecipeSection, which renders
 * nothing for other clips). W3 builds them in this folder against enginesApi.ts, engines.testids.ts and the `engines.*` strings
 * (packages/i18n/src/engines.ts). Rules: RTL everywhere except code and log panels (dir="ltr", lang="en"); every control a button or input
 * in tab order; Esc closes; the log panel is focusable and scrolls with the arrows; no focus moved in a later task (deferredFocus.test.ts);
 * the result never autoplays; numbers in <bdi dir="ltr">; the card says «אף אחד עוד לא צפה בזה».
 */
import type { Clip } from '@pulseframe/core';

export const ENGINES_UI_BUILT = false;

export function EnginesPanel(): null { return null; }
export function EngineRunEntry(): null { return null; }
/** The Inspector section: nothing for a clip whose file has no provenance.engine (and nothing at all until built). */
export function EngineRecipeSection(_props: { clip: Clip }): null { return null; }
