import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICE_CLEAN_STRINGS } from './voiceClean.strings.ts';

describe('voice cleanup status while the measured cleanup is committed (audit final pass: it said «מודד…» while applying)', () => {
  it('has an «applying» line in Hebrew and English', () => {
    expect(VOICE_CLEAN_STRINGS.he.applying).toBe('מחיל…');
    expect(VOICE_CLEAN_STRINGS.en.applying).toBe('Applying…');
  });
  it('the run switches the line to «applying» before the commit, and the button and line show it (VoiceCleanBlock.tsx)', () => {
    const src = readFileSync(new URL('./VoiceCleanBlock.tsx', import.meta.url), 'utf8');
    const run = src.slice(src.indexOf('const run = async'), src.indexOf('const recommit'));
    const applying = run.indexOf("say({ kind: 'applying' })"), commit = run.indexOf('editor.commit(');
    expect(applying).toBeGreaterThan(0);
    expect(applying).toBeLessThan(commit);
    expect(src.match(/s\('applying'\)/g)?.length).toBe(2);
  });
});
