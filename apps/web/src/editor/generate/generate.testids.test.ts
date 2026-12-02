/** The fixed test ids of «יצירה» are distinct, keep their prefix, and no other test-id table uses one. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERATE_TESTIDS } from './generate.testids.ts';
import { GENERATE_UI_BUILT } from './GenerateConnectionCard.tsx';

const all: unknown[] = Object.values(GENERATE_TESTIDS);
const fixed = (): string[] => all.filter((v): v is string => typeof v === 'string');
const made = (): string[] => all.filter((v): v is (x: string) => string => typeof v === 'function').map((f) => f('x'));

describe('generate test ids (wave 8 generate)', () => {
  it('are distinct, keep their prefix, and no other test-id table uses one', () => {
    const ids = [...fixed(), ...made()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^generate-[a-z0-9-]+$/);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'generate.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of tables(editorDir)) { const text = fs.readFileSync(f, 'utf8'); for (const id of fixed()) expect(text.includes(`'${id}'`) || text.includes(`"${id}"`), `${id} in ${f}`).toBe(false); }
  });
  it.runIf(GENERATE_UI_BUILT)('built: every id of the contract is written on an element of the interface', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const text = fs.readdirSync(dir).filter((n) => n.endsWith('.tsx') && !n.includes('.test.')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
    expect(Object.keys(GENERATE_TESTIDS).filter((k) => !new RegExp(`\\bTID\\.${k}\\b`).test(text))).toEqual([]);
  });
  it.todo('W3 check 17: the «יצירה» tab by keyboard — type, Ctrl+Enter, arrow to candidate 2, Enter places it; RTL; Esc focuses «ביטול»');
  it.todo('W3: the card shows «משתמש במפתח של הסוכן» for keySource agent, the terms verbatim or «לבדיקה», and the key field only in the owner\'s session (no dead button)');
});
