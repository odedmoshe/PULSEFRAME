/**
 * The mode's key listener body (wave 8 ink, W3), kept free of the DOM so it is tested with plain objects: the chord goes through
 * inkKeyAction; for every action but 'control' the event is stopped (preventDefault + stopImmediatePropagation) so no later
 * listener (the editor's dispatcher, a field) sees it, and the action runs once (a held key repeats nothing).
 */
import { chordOf } from '../commands.ts';
import { inkKeyAction, type InkKeyAction } from './inkKeys.ts';

export interface KeyLike { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; preventDefault(): void; stopImmediatePropagation(): void }
/** True when the mode caught the key. */
export function handleInkKey(e: KeyLike, onControl: boolean, act: (a: InkKeyAction) => void): boolean {
  const a = inkKeyAction(chordOf(e), onControl);
  if (a.do === 'control') return false;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) act(a);
  return true;
}
