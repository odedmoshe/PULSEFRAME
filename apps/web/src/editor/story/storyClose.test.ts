import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('«ספרו מה היה»: building closes the dialog before the project is read again (audit 2026-12-02)', () => {
  it('buildNow: close() comes before editor.load, and a failed read is not swallowed', () => {
    const src = readFileSync(new URL('./StoryDialog.tsx', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('const buildNow'), src.indexOf('const footer'));
    const closeAt = body.indexOf('close();'), loadAt = body.indexOf('editor.load(');
    expect(closeAt).toBeGreaterThan(0);
    expect(loadAt).toBeGreaterThan(0);
    expect(closeAt).toBeLessThan(loadAt);
    expect(body).toMatch(/editor\.load\([^)]*\)\.catch\(editor\.fail\)/);
  });
});
