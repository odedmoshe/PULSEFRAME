/**
 * The source walk of «עקבו אחרי הדמות» (wave 8 subject; subject-verify C3): every line that reads, writes or copies a format override or
 * shifts clip keys is decided for format keys in overrideSites.allow.ts. A new line fails here until someone decides it; a stale entry
 * fails too. Once SUBJECT_OPS_BUILT, no row may still be `todo` (W1 makes each true). The second guard, the property fuzz, is core
 * subjectCopies.property.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUBJECT_OPS_BUILT } from '@pulseframe/core';
import { NAMED_SITES, OVERRIDE_SITES } from './overrideSites.allow.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DIRS = ['packages/core/src', 'packages/engine/src', 'apps/server/src'];
const SITE = /(?<!\.)\.overrides\b|copyOverrides\(|shiftKeyframes\(/;
const collapse = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'dist') files(join(dir, e.name), out); continue; }
    if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !/testFixture|testDouble|testKind/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(join(dir, e.name));
  }
  return out;
}
function lines() {
  const out: { file: string; line: number; text: string }[] = [];
  for (const d of DIRS) for (const p of files(join(ROOT, d))) readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (SITE.test(l) && !/^\s*(\*|\/\/)/.test(l)) out.push({ file: relative(ROOT, p).split('\\').join('/'), line: i + 1, text: collapse(l) }); });
  return out;
}

describe('format overrides: every copy and write site is decided (C3)', () => {
  it('each matching line is in the allow table, and each entry still names a line', () => {
    const left = OVERRIDE_SITES.map((e) => ({ ...e, snippet: collapse(e.snippet), used: false }));
    const unclassified: string[] = [];
    for (const l of lines()) {
      const e = left.find((x) => !x.used && x.file === l.file && l.text.includes(x.snippet));
      if (e) e.used = true; else unclassified.push(`${l.file}:${l.line} :: ${l.text.slice(0, 140)}`);
    }
    expect(unclassified, 'undecided override sites: decide what format keys do there and add the line to overrideSites.allow.ts').toEqual([]);
    expect(left.filter((e) => !e.used).map((e) => `${e.file} :: ${e.snippet}`), 'allow entries that match no line any more').toEqual([]);
    expect(OVERRIDE_SITES.length).toBeGreaterThan(40);
  });
  it('every entry has a rule and a reason; the verifier\'s rows are there with their rules', () => {
    for (const e of OVERRIDE_SITES) expect(e.note.length, `${e.file} ${e.snippet}`).toBeGreaterThan(3);
    const rules = (file: string, rule: string) => OVERRIDE_SITES.filter((e) => e.file === file && e.rule === rule).length;
    expect([rules('packages/core/src/ops.ts', 'refuse'), rules('packages/core/src/ops.ts', 'shift'), rules('packages/core/src/ops.ts', 'copy-shift'), rules('packages/core/src/ops.ts', 'bake')]).toEqual([2, 1, 8, 1]);
    expect(rules('packages/core/src/multicamOps.ts', 'drop')).toBe(3);
    expect(rules('packages/core/src/multicam.ts', 'no-carry')).toBe(1);
  });
  it.runIf(SUBJECT_OPS_BUILT)('built: no row is still todo', () => {
    expect([...OVERRIDE_SITES, ...NAMED_SITES].filter((e) => e.status === 'todo').map((e) => ('file' in e ? `${e.file} :: ${e.note}` : (e as { op: string }).op))).toEqual([]);
  });
});
