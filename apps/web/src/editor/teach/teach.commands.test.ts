/** The teach palette entry: no chord, owner's session with one selected clip, a toast (never silence) while a format is viewed. */
import { describe, expect, it } from 'vitest';
import { LESSON_OPS_BUILT } from '@pulseframe/core';
import type { Editor } from '../store.ts';
import { TEACH_CHANGES_SELECTION, TEACH_COMMANDS } from './teach.commands.ts';
import { teachSurface } from './teach.state.ts';
import { teachStrings } from './teach.strings.ts';

const fake = (s: { actor?: string | null; selection?: string[]; viewVariantId?: string | null; notes?: unknown[] }) => ({
  doc: {}, getState: () => ({ actor: s.actor === undefined ? 'user:local' : s.actor, selection: s.selection ?? ['c1'], viewVariantId: s.viewVariantId ?? null, lang: 'he' }),
  notify: (n: unknown) => { s.notes?.push(n); },
}) as unknown as Editor;
const cmd = TEACH_COMMANDS[0]!;

describe('edit.teachApply', () => {
  it('is one entry with no chord, in CHANGES_SELECTION', () => {
    expect(TEACH_COMMANDS.map((c) => [c.id, c.label, c.keys])).toEqual([['edit.teachApply', 'cmd.teachApply', []]]);
    expect(TEACH_CHANGES_SELECTION).toContain('edit.teachApply');
  });
  it('is off while the lesson routine is not built, and never for another session or a different selection size', () => {
    if (!LESSON_OPS_BUILT) expect(cmd.enabled!(fake({}))).toBe(false);
    expect(cmd.enabled!(fake({ actor: 'agent:x' }))).toBe(false);
    expect(cmd.enabled!(fake({ selection: [] }))).toBe(false);
    expect(cmd.enabled!(fake({ selection: ['a', 'b'] }))).toBe(false);
  });
  it('opens the dialog for the one clip; a format viewed says why in a toast and opens nothing', () => {
    teachSurface.set(null);
    cmd.run(fake({}));
    expect(teachSurface.get()).toEqual({ clipId: 'c1' });
    teachSurface.set(null);
    const notes: unknown[] = [];
    cmd.run(fake({ viewVariantId: 'v', notes }));
    expect(teachSurface.get()).toBeNull();
    expect(notes).toEqual([{ kind: 'info', title: teachStrings('he').name, body: teachStrings('he').notInFormat }]);
  });
});
