/**
 * Palette commands of «הקלטה» (wave 8 capture): `file.record` (label `cmd.record`) and `play.voiceOver` (label `cmd.voiceOver`), no default
 * chord. EMPTY until W3 builds the interface (the palette never lists a command that does nothing); W3 adds both here, each calling
 * openCapture (capture.open.ts), enabled when a document is open and the session may edit.
 */
import type { Command } from '../commands.ts';

export const CAPTURE_COMMANDS: Command[] = [];
