/**
 * Palette command of «למדו אותי פעם אחת» (wave 8 teach): `edit.teachApply` (label `cmd.teachApply`), no default chord in version 1.
 * Enabled for the owner's own session with exactly one selected clip, once the lesson routine and this interface are built (the palette
 * never lists a command that does nothing); with a format viewed it says why in a toast, never silently. It opens the dialog
 * (teachSurface.set({ clipId })). Its id is in CHANGES_SELECTION (commands.ts) through TEACH_CHANGES_SELECTION.
 */
import { LESSON_OPS_BUILT } from '@pulseframe/core';
import type { Command } from '../commands.ts';
import { teachStrings } from './teach.strings.ts';
import { TEACH_UI_BUILT, teachSurface } from './teach.state.ts';

const oneClip = (selection: readonly string[], actor: string | null): string | null => (actor === 'user:local' && selection.length === 1 ? selection[0]! : null);

export const TEACH_COMMANDS: Command[] = [
  {
    id: 'edit.teachApply', label: 'cmd.teachApply', group: 'edit', keys: [],
    enabled: (e) => LESSON_OPS_BUILT && TEACH_UI_BUILT && !!e.doc && !!oneClip(e.getState().selection, e.getState().actor),
    run: (e) => {
      const s = e.getState();
      const clipId = oneClip(s.selection, s.actor);
      if (!clipId) return;
      if (s.viewVariantId) { const S = teachStrings(s.lang); e.notify({ kind: 'info', title: S.name, body: S.notInFormat }); return; }
      teachSurface.set({ clipId });
    },
  },
];
/** The teach commands that change the selected clips (commands.ts CHANGES_SELECTION adds them). */
export const TEACH_CHANGES_SELECTION: readonly string[] = ['edit.teachApply'];
