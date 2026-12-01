/**
 * «פרסום» in the editor (wave 8 publish; W3 builds; core publishContract.ts PUBLISH_RULES is the form). PRE-PASS STUBS: nothing shows
 * until PUBLISH_UI_BUILT (no dead button). Mount points already in place:
 * - ExportSheet.tsx FileCard: `<PublishButton jobId={j.id} />` beside «הורדה» and the phone button (opens the publish step);
 * - SettingsDialog.tsx: `{settingsOpen && PUBLISH_UI_BUILT && <PublishConnections />}` after the sources' «חיבורים» section.
 * W3 makes: the step (the export sheet's fourth step «פרסום», exportSheet.strings.ts steps; or a dialog from the button — W3 decides
 * and says), the form rendered generically from PUBLISH_RULES[destination].fields with counters (chars, UTF-8 bytes) and the issues of
 * core validatePublish live, the warnings (publish_outward first, the private default said), YouTube's term rows quoted with links,
 * «יצירה מהפריים הנוכחי» = exportProject({format:'png', frame}) then the picture, progress from the job events, the result link
 * (rel="noopener noreferrer"), and the «חיבורים» cards (client ID / secret and sign-in from the owner's session only; others see the
 * state). Keyboard: every control reachable by Tab; no focus moved in a later task; Hebrew labels, titles in <bdi>.
 */
import type { ReactElement } from 'react';

/** Flipped by W3 when the step and the cards work end to end (proof:publish P12). */
export const PUBLISH_UI_BUILT = false;

export function PublishButton(_props: { jobId: string }): ReactElement | null {
  if (!PUBLISH_UI_BUILT) return null;
  return null; // W3
}
export function PublishConnections(): ReactElement | null {
  if (!PUBLISH_UI_BUILT) return null;
  return null; // W3
}
