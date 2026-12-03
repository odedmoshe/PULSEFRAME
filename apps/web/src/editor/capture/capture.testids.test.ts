/** The fixed test ids of «הקלטה» are distinct, keep their prefix, include the ones the proof names, and no other test-id table uses one. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CAPTURE_TESTIDS } from './capture.testids.ts';
import { CAPTURE_UI_BUILT } from './CaptureDialog.tsx';

const all: unknown[] = Object.values(CAPTURE_TESTIDS);
const fixed = (): string[] => all.filter((v): v is string => typeof v === 'string');
const made = (): string[] => all.filter((v): v is (x: string) => string => typeof v === 'function').map((f) => f('x'));

describe('capture test ids (wave 8 capture)', () => {
  it('are distinct, keep their prefix, and no other test-id table of the editor uses one of them', () => {
    const ids = [...fixed(), ...made()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^capture-[a-z0-9-]+$/);
    for (const id of ['capture-menu-item', 'capture-dialog', 'capture-start', 'capture-bar', 'capture-stop', 'capture-countdown']) expect(ids).toContain(id);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'capture.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of tables(editorDir)) { const text = fs.readFileSync(f, 'utf8'); for (const id of fixed()) expect(text.includes(`'${id}'`), `${id} in ${f}`).toBe(false); }
  });
  it.runIf(CAPTURE_UI_BUILT)('built: every id of the contract is written on an element of the interface', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const text = fs.readdirSync(dir).filter((n) => n.endsWith('.tsx') && !n.includes('.test.')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
    expect(Object.keys(CAPTURE_TESTIDS).filter((k) => !new RegExp(`\\bTID\\.${k}\\b`).test(text))).toEqual([]);
  });
});
