/** The fixed test ids of «עקבו אחרי הדמות» are distinct, keep their prefix, include the ones the proof names, and no other test-id table uses one. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUBJECT_TESTIDS } from './subject.testids.ts';
import { SUBJECT_UI_BUILT } from './subject.contract.ts';

const all: unknown[] = Object.values(SUBJECT_TESTIDS);
const fixed = (): string[] => all.filter((v): v is string => typeof v === 'string');
const made = (): string[] => all.filter((v): v is (x: never) => string => typeof v === 'function').map((f) => (f as (x: string | number) => string)('x'));

describe('subject test ids (wave 8 subject)', () => {
  it('are distinct, start with subject-, and no other test-id table uses one', () => {
    const ids = [...fixed(), ...made()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^subject-[a-z0-9-]+$/);
    for (const id of ['subject-row', 'subject-follow', 'subject-keys', 'subject-keys-clear', 'subject-unseen']) expect(ids).toContain(id);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'subject.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of tables(editorDir)) { const text = fs.readFileSync(f, 'utf8'); for (const id of fixed()) expect(text.includes(`'${id}'`), `${id} in ${f}`).toBe(false); }
  });
  it.runIf(SUBJECT_UI_BUILT)('built: every id of the contract is written on an element of the interface', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const text = fs.readdirSync(dir).filter((n) => n.endsWith('.tsx') && !n.includes('.test.')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
    expect(Object.keys(SUBJECT_TESTIDS).filter((k) => !new RegExp(`\\bTID\\.${k}\\b`).test(text))).toEqual([]);
  });
  // the behaviour rows are real tests: follow.test.ts (the press, plan_too_large, the lists), formatKeys.store.test.ts (C6), projectedStrip.test.ts (C11a)
});
