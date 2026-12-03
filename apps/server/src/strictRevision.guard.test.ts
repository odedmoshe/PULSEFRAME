/**
 * Source-level guard (sweep 3, 2026-12-02): an edit that states the revision it was planned at (expectedRevision, expectRevision)
 * is checked by ONE rule, Store.commit's strict mode: current, or behind ONLY by background commits that leave the edit exactly as
 * planned (ADR-0043 second amendment). A route that compares the stated revision with the current one by hand refuses
 * stale_revision whenever an import or the automatic analysis of a just-imported video lands, although the store would accept the
 * edit (found in music fit, sound suggestions, version restore and own-template save). Such a route calls
 * Store.strictMayProceed, or passes the revision to the commit and lets it decide. This scans every non-test .ts file under
 * apps/server/src for an equality comparison of a stated revision with anything but undefined or null.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
/** file (repository-relative): reason. A file listed here may compare a stated revision by hand; say why. */
export const ALLOWED: Record<string, string> = {
  'apps/server/src/store.ts': 'the rule itself: Store.commit strict mode and backgroundSince / strictMayProceed',
  'apps/server/src/ownTemplates.ts': 'the save is not a project commit: when the revision moved it goes ahead only if strictMayProceed AND the capture replayed at expectedRevision equals the capture now (sameAsShown); the !== only skips that replay when nothing moved',
};

const STATED = String.raw`[\w.?]*\b(?:expected|expect)Revision\b`;
const NOT_ABSENT = String.raw`(?!\s*(?:undefined|null)\b)`;
const LEFT = new RegExp(String.raw`${STATED}\s*(?:!==?|===?)${NOT_ABSENT}\s*[\w(]`);
const RIGHT = new RegExp(String.raw`(?<!\bundefined|\bnull)\s(?:!==?|===?)\s*${STATED}`);
/** The lines of `src` that compare a stated revision by hand (comments stripped). */
export function handChecks(src: string): string[] {
  return src.split('\n').map((l) => l.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '')).filter((l) => LEFT.test(l) || RIGHT.test(l));
}
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('no hand-written expectedRevision check outside the store', () => {
  it('handChecks sees the hand comparisons and passes the presence tests and plain pass-through', () => {
    expect(handChecks('if (p.revision !== req.expectedRevision) throw staleRevision();')).toHaveLength(1);
    expect(handChecks('if (x.revision !== b.expectedRevision) {')).toHaveLength(1);
    expect(handChecks('if (revision != body.expectedRevision) throw e;')).toHaveLength(1);
    expect(handChecks('if (opts.expectRevision !== undefined && opts.expectRevision !== now.revision) throw e;')).toHaveLength(1);
    expect(handChecks('if (body.expectedRevision === p.revision) go();')).toHaveLength(1);
    expect(handChecks('...(body.expectedRevision !== undefined ? { expectedRevision: body.expectedRevision } : {})')).toEqual([]);
    expect(handChecks('if (!store.strictMayProceed(projectId, req.expectedRevision)) throw staleRevision();')).toEqual([]);
    expect(handChecks('gov.commitAs(p, { projectId, expectedRevision: opts.expectRevision ?? now.revision, ops })')).toEqual([]);
    expect(handChecks('// if (p.revision !== req.expectedRevision) was the old check')).toEqual([]);
  });
  it('apps/server/src holds none outside the allow-list', () => {
    const found: string[] = [];
    for (const f of walk(here)) {
      const rel = path.relative(root, f).split(path.sep).join('/');
      if (Object.hasOwn(ALLOWED, rel)) continue;
      for (const l of handChecks(fs.readFileSync(f, 'utf8'))) found.push(`${rel}: ${l.trim()}`);
    }
    expect(found, 'use Store.strictMayProceed, or pass the revision to the commit and let it decide (ADR-0043 second amendment)').toEqual([]);
  });
});
