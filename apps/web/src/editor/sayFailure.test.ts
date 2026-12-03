import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApiFailure } from '../api.ts';
import { sayFailure } from './sayFailure.ts';

describe('sayFailure: panels never print the raw error', () => {
  it('Hebrew: a known code gets its Hebrew headline, an unknown English sentence is marked as not translated, never bare', () => {
    const known = sayFailure('he', new ApiFailure(404, 'agent_run_not_found', 'run xyz not found'));
    expect(known).toContain('הריצה הזו לא נמצאה');
    expect(known).not.toContain('xyz');
    const other = sayFailure('he', new Error('connect ECONNRESET 127.0.0.1:8787'));
    expect(other.startsWith('הפעולה נכשלה')).toBe(true);
    expect(other).not.toMatch(/^connect ECONNRESET/);
  });
  it('English keeps the server sentence', () => {
    expect(sayFailure('en', new ApiFailure(409, 'x', 'The project is busy', undefined, 'Try again in a moment'))).toContain('The project is busy');
  });
  it('the panels that printed String(err) or error.message raw now route through it', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const files = ['SoundPanel.tsx', 'MulticamPanel.tsx', 'MusicBrowser.tsx', path.join('search', 'FootageResults.tsx'), 'AiTools.tsx'];
    for (const f of files) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      expect(text, f).toMatch(/sayFailure( as sayAny)? } from '\.{1,2}\/(\.\/)?sayFailure\.ts'/);
      expect(text.match(/e instanceof Error \? e\.message : String\(e\)/g) ?? [], f).toHaveLength(0);
    }
  });
});
