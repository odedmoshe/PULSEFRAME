/** The fixed test ids of «מנועים» are distinct, keep their prefixes, include the ones the proof names, and no other test-id table of the editor uses one; until built, nothing is shown. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINES_TESTIDS } from './engines.testids.ts';
import { EngineRecipeSection, EngineRunEntry, EnginesPanel, ENGINES_UI_BUILT } from './EnginesPanel.tsx';

const all: unknown[] = Object.values(ENGINES_TESTIDS);
const fixed = (): string[] => all.filter((v): v is string => typeof v === 'string');
const made = (): string[] => all.filter((v): v is (...x: never[]) => string => typeof v === 'function').map((f) => (f as (a: string, b: number) => string)('x', 0));

describe('engines test ids (wave 8 engines)', () => {
  it('are distinct, keep their prefixes, and no other test-id table of the editor uses one of them', () => {
    const ids = [...fixed(), ...made()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^(engines|settings-engines)(-[a-z0-9-]+)?$/);
    for (const id of ['settings-engines', 'engines-entry', 'engines-dialog', 'engines-run', 'engines-result', 'engines-log', 'engines-place', 'engines-remake', 'engines-link-input']) expect(ids).toContain(id);
    const editorDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const tables = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tables(path.join(dir, e.name)) : e.name.endsWith('.testids.ts') && e.name !== 'engines.testids.ts' ? [path.join(dir, e.name)] : []));
    for (const f of tables(editorDir)) { const text = fs.readFileSync(f, 'utf8'); for (const id of fixed()) expect(text.includes(`'${id}'`), `${id} in ${f}`).toBe(false); }
  });
  it.runIf(!ENGINES_UI_BUILT)('until built, nothing is shown (no dead button)', () => {
    expect(EnginesPanel()).toBeNull();
    expect(EngineRunEntry()).toBeNull();
    expect(EngineRecipeSection({ clip: { id: 'c', type: 'media' } as never })).toBeNull();
  });
});
