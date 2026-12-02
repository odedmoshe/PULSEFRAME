/**
 * Palette command of «הצעות סאונד» (wave 8 sounddesign): `sound.suggestions` (label `cmd.soundDesign`), no default chord. It opens the
 * Sound workspace and asks the card to open its section; enabled for any session that may edit (the card itself says what guarded mode
 * allows) and only once the card is built.
 */
import type { Command } from '../commands.ts';
import { SOUND_DESIGN_UI_BUILT } from './SoundDesignCard.tsx';
import { soundDesignReveal } from './sounddesign.state.ts';

export const SOUND_DESIGN_COMMANDS: Command[] = [
  {
    id: 'sound.suggestions', label: 'cmd.soundDesign', group: 'edit', keys: [],
    enabled: (e) => SOUND_DESIGN_UI_BUILT && !!e.doc,
    run: (e) => { e.setWorkspace('sound'); soundDesignReveal.request(); },
  },
];
