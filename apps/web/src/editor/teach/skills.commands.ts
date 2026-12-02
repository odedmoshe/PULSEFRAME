/**
 * Palette command of «מיומנויות» (wave 8 skills): `edit.skillsRun` (label `cmd.skillsRun` «הפעלת מיומנות…»), no default chord. Enabled
 * only once SKILLS_UI_BUILT (the palette never lists a command that does nothing) and for a session that may edit; it opens the run
 * dialog with the current selection as targets (skillsSurface). W3 owns this file after the pre-pass.
 */
import type { Command } from '../commands.ts';
import { SKILLS_UI_BUILT, skillsSurface } from './skills.state.ts';

export const SKILLS_COMMANDS: Command[] = [
  {
    id: 'edit.skillsRun', label: 'cmd.skillsRun', group: 'edit', keys: [],
    enabled: (e) => SKILLS_UI_BUILT && !!e.doc,
    run: (e) => { if (SKILLS_UI_BUILT) skillsSurface.set({ targets: [...e.getState().selection] }); },
  },
];
