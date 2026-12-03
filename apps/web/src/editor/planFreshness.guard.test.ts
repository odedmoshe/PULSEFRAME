/**
 * planFreshness (the rule) and a source guard: no panel in apps/web/src decides "the project changed since the plan" by comparing
 * revisions by hand. A line that compares a revision with === / !== and also speaks of stale or fresh must use planStale /
 * movedOnlyByBackground instead (an import's automatic analysis is a background commit, not a change of the plan). A line whose
 * comparison really needs the exact revision (the very document the server searched) carries the marker `revision-exact:` and
 * says why.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { movedOnlyByBackground, planStale } from './planFreshness.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..');
const root = path.resolve(src, '../../..');

const REV_CMP = /[Rr]evision\b\s*[!=]==?|[!=]==?\s*[\w.?]*\b[Rr]evision\b|\.at\s*[!=]==?\s*[\w.]*revision\b/;
const STALE = /\b(?:stale|Stale|fresh|Fresh)\b|setStale|data-stale/;
/** Lines of `text` that decide staleness by a hand comparison of revisions. */
export function handStaleChecks(text: string): string[] {
  return text.split('\n').filter((l) => !l.includes('revision-exact:') && REV_CMP.test(l.replace(/\/\/.*$/, '')) && STALE.test(l.replace(/\/\/.*$/, '')) && !/=== (undefined|null)|!== (undefined|null)/.test(l.match(REV_CMP)?.[0] ?? ''));
}
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('planFreshness', () => {
  const bg = (revision: number) => ({ revision, kind: 'background' });
  const edit = (revision: number) => ({ revision, kind: 'edit' });
  it('same revision is fresh; behind only by background commits is fresh; an edit, an undo or an unseen revision in between is stale', () => {
    expect(movedOnlyByBackground([], 7, 7)).toBe(true);
    expect(movedOnlyByBackground([bg(8), bg(9)], 7, 9)).toBe(true);
    expect(movedOnlyByBackground([bg(8), edit(9)], 7, 9)).toBe(false);
    expect(movedOnlyByBackground([bg(8), { revision: 9, kind: 'undo' }], 7, 9)).toBe(false);
    expect(movedOnlyByBackground([bg(9)], 7, 9)).toBe(false); // 8 was not seen
    expect(movedOnlyByBackground([{ revision: 8 }], 7, 8)).toBe(false); // no kind = an edit (api.ts default)
    expect(movedOnlyByBackground([], 9, 7)).toBe(false); // the plan is from the future: reloaded document
    expect(planStale({ activity: [bg(5)], revision: 5 }, 4)).toBe(false);
    expect(planStale({ activity: [edit(5)], revision: 5 }, 4)).toBe(true);
  });
});

describe('no hand-written "the project changed" check in apps/web/src', () => {
  it('handStaleChecks sees the hand comparisons and passes the helper and the marked exact ones', () => {
    expect(handStaleChecks('const stale = !!result && result.revision !== state.revision;')).toHaveLength(1);
    expect(handStaleChecks("    if (editor.getState().revision !== res.revision) { setRes(null); setStale(true); return; }")).toHaveLength(1);
    expect(handStaleChecks('const fresh = !!res && res.revision === state.revision;')).toHaveLength(1);
    expect(handStaleChecks('const stale = !!report && (report.at !== revision || report.variantId !== viewVariantId);')).toHaveLength(1);
    expect(handStaleChecks('const stale = !!result && planStale(state, result.revision);')).toEqual([]);
    expect(handStaleChecks('const doc = s.revision === result.revision ? s.rawDoc : null; // revision-exact: the very document searched, setStale below')).toEqual([]);
    expect(handStaleChecks('if (e.revision <= this.revision) return;')).toEqual([]);
  });
  it('apps/web/src holds none', () => {
    const found: string[] = [];
    for (const f of walk(src)) for (const l of handStaleChecks(fs.readFileSync(f, 'utf8'))) found.push(`${path.relative(root, f).split(path.sep).join('/')}: ${l.trim().slice(0, 160)}`);
    expect(found, 'use planStale / movedOnlyByBackground (planFreshness.ts): background commits do not make a plan stale').toEqual([]);
  });
});
