/**
 * The «הורדה לטלפון» button (wave 8 pickup; ADR-0035): on the export sheet's finished file card, on each Deliver recent row and
 * on each finished Deliver job row. It shows only in the owner's own session (state.actor === 'user:local'; the routes are an
 * owner floor) and opens the dialog synchronously on the click (editor.openPickup(jobId)). The dialog says honestly when a file
 * cannot go (a browser-route export has no copy on this computer).
 */
import type { ReactElement } from 'react';
import { Smartphone } from 'lucide-react';
import { Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { pickupT } from './pickup.strings.ts';
import { PICKUP_TESTIDS } from './pickup.testids.ts';

/** The dialog works end to end (proof:pickup). */
export const PICKUP_UI_BUILT = true;
export type PickupButtonPlace = 'file-card' | 'recent' | 'job';
const TESTID: Record<PickupButtonPlace, string> = { 'file-card': PICKUP_TESTIDS.openFileCard, recent: PICKUP_TESTIDS.openRecent, job: PICKUP_TESTIDS.openJob };

/** Whether the button shows: built, the owner's own session. */
export const pickupButtonShows = (built: boolean, actor: string | null): boolean => built && actor === 'user:local';

export function PickupButton(props: { jobId: string; place: PickupButtonPlace }): ReactElement | null {
  const { editor, state } = useEditorState();
  if (!pickupButtonShows(PICKUP_UI_BUILT, state.actor)) return null;
  const t = pickupT(state.lang);
  return (
    <Button variant="secondary" size="md" icon={<Smartphone size={16} aria-hidden="true" />} data-testid={TESTID[props.place]} onClick={() => editor.openPickup(props.jobId)}>
      {t('open')}
    </Button>
  );
}
