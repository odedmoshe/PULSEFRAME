/**
 * The command of «ציור חי» (wave 8 ink), spread into COMMANDS (commands.ts): Shift+D enters the mode on a paused frame with a project
 * open. Inside the mode the mode's own capture listener owns Shift+D (it leaves) and the dispatcher acts on no key (inkKeys.ts).
 */
import type { Key } from '@pulseframe/i18n';
import type { Command } from '../commands.ts';
import { INK_COMMAND_ID, INK_MODE_CHORD } from './inkKeys.ts';
import { inkSession } from './inkSession.ts';

export const INK_COMMANDS: Command[] = [
  {
    id: INK_COMMAND_ID, label: 'ink.mode' as Key, text: { he: 'ציור על התמונה', en: 'Draw on the picture' }, group: 'edit', keys: [INK_MODE_CHORD],
    enabled: (e) => !!e.doc && e.playerReady && !e.player?.playing,
    run: () => { inkSession.set(true); },
  },
];
