/** The palette entry `sound.suggestions`: one command, label cmd.soundDesign, no chord, opens the Sound workspace and asks the card to reveal. */
import { describe, expect, it } from 'vitest';
import type { Editor } from '../store.ts';
import { SOUND_DESIGN_COMMANDS } from './sounddesign.commands.ts';
import { soundDesignReveal } from './sounddesign.state.ts';

const cmd = SOUND_DESIGN_COMMANDS[0]!;
describe('sound.suggestions', () => {
  it('is the one command, with the label and no default chord', () => {
    expect(SOUND_DESIGN_COMMANDS.map((c) => [c.id, c.label, c.keys])).toEqual([['sound.suggestions', 'cmd.soundDesign', []]]);
  });
  it('is enabled with a document and runs: sound workspace + one reveal request', () => {
    expect(cmd.enabled!({ doc: null } as unknown as Editor)).toBe(false);
    const seen: string[] = [];
    const e = { doc: {}, setWorkspace: (w: string) => seen.push(w) } as unknown as Editor;
    expect(cmd.enabled!(e)).toBe(true);
    const before = soundDesignReveal.get();
    let hits = 0;
    const off = soundDesignReveal.subscribe(() => { hits += 1; });
    cmd.run(e);
    off();
    expect(seen).toEqual(['sound']);
    expect(soundDesignReveal.get()).toBe(before + 1);
    expect(hits).toBe(1);
  });
});
