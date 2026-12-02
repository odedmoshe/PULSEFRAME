/** The fixed test ids of «ייצוא/ייבוא ציר זמן» are distinct, include the ones the proof names, and no other test-id table uses one. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INTERCHANGE_TESTIDS } from './interchange.testids.ts';
import { INTERCHANGE_UI_BUILT } from './InterchangeMenuItems.tsx';

const all: unknown[] = Object.values(INTERCHANGE_TESTIDS);
const fixed = (): string[] => all.filter((v): v is string => typeof v === 'string');
const made = (): string[] => all.filter((v): v is (x: string) => string => typeof v === 'function').map((f) => f('x'));

describe('interchange test ids (wave 8 interchange)', () => {
  it('are distinct, keep their prefix (the two File menu items keep the plan\'s names), and no other test-id table or Header uses one', () => {
    const ids = [...fixed(), ...made()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^(interchange-[a-z0-9-]+|file-handoff|file-import-timeline)$/);
    for (const id of ['file-handoff', 'file-import-timeline', 'interchange-export', 'interchange-import', 'interchange-download', 'interchange-import-button']) expect(ids).toContain(id);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'interchange.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of [...tables(editorDir), path.join(editorDir, 'Header.tsx')]) { const text = fs.readFileSync(f, 'utf8'); for (const id of fixed()) expect(text.includes(`'${id}'`) || text.includes(`"${id}"`), `${id} in ${f}`).toBe(false); }
  });
  it.runIf(INTERCHANGE_UI_BUILT)('built: every id of the contract is written on an element of the interface', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const text = fs.readdirSync(dir).filter((n) => n.endsWith('.tsx') && !n.includes('.test.')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
    expect(Object.keys(INTERCHANGE_TESTIDS).filter((k) => !new RegExp(`\\bTID\\.${k}\\b`).test(text))).toEqual([]);
  });
  it.todo('W3: the export dialog downloads text equal to the answer under fileName; the import dialog shows «לפי שם — לבדוק» for name bindings and asks the plan again on «לבדוק שוב»');
});
