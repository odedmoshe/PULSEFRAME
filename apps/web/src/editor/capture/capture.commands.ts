/**
 * Palette commands of «הקלטה» (wave 8 capture): `file.record` (label `cmd.record`) and `play.voiceOver` (label `cmd.voiceOver`), no default
 * chord, enabled while a document is open (the voice-over: while the timeline has something to play). Each only asks the host to open (capture.open.ts); nothing is recorded until «התחלה».
 */
import type { Command } from '../commands.ts';
import { openCapture } from './capture.open.ts';
import { voiceOverBlocked } from './capture.logic.ts';

export const CAPTURE_COMMANDS: Command[] = [
  { id: 'file.record', label: 'cmd.record', group: 'file', keys: [], enabled: (e) => !!e.getState().doc, run: () => openCapture('record') },
  { id: 'play.voiceOver', label: 'cmd.voiceOver', group: 'transport', keys: [], enabled: (e) => voiceOverBlocked(!!e.getState().doc, e.duration) === null, run: () => openCapture('voice-over') },
];
