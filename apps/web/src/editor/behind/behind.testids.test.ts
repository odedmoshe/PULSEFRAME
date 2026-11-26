/** The fixed test ids of «מאחורי הדמות» are distinct, keep their prefix, include the ones the proofs name, and no other test-id table uses one. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BEHIND_TESTIDS } from './behind.testids.ts';

describe('behind test ids (wave 8)', () => {
  it('are distinct, start with behind-, and no other test-id table of the editor uses one of them', () => {
    const ids: string[] = Object.values(BEHIND_TESTIDS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^behind-[a-z0-9-]+$/);
    for (const id of ['behind-toggle', 'behind-mark-open', 'behind-picker', 'behind-picker-live', 'behind-picker-done', 'behind-picker-cancel', 'behind-outline', 'behind-honesty', 'behind-moves', 'behind-subject-section']) expect(ids).toContain(id);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'behind.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of tables(editorDir)) { const text = fs.readFileSync(f, 'utf8'); for (const id of ids) expect(text.includes(`'${id}'`), `${id} in ${f}`).toBe(false); }
  });
});
