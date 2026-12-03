/** The visual lint's allow-list handling (a11y-lint.ts); the in-page part is checked by audit:a11y's planted-defect step. */
import { describe, expect, it } from 'vitest';
import { applyLintAllowList, LINT_ALLOW, unusedAllowEntries, type LintFinding } from './a11y-lint.ts';

describe('visual lint allow-list', () => {
  it('drops allowed Latin words (units, file types, key names, product names) and keeps the rest', () => {
    const used = new Set<number>();
    const f = (detail: string): LintFinding => ({ kind: 'latin', el: 'p', text: detail, detail });
    expect(applyLintAllowList('s', [f('MP4 fps Ctrl YouTube 4K')], used)).toEqual([]);
    expect(applyLintAllowList('s', [f('MP4 Click here')], used)[0]!.detail).toBe('Click here');    // a folder named with a leading underscore is a name (2026-12-03: the library hint's _manifests); the bare word is still a finding
    expect(applyLintAllowList('s', [f('_manifests _manifests/ledger.json')], used)).toEqual([]);
    expect(applyLintAllowList('s', [f('manifests')], used)[0]!.detail).toBe('manifests');
  });
  it('an entry that matched nothing is reported, so an entry made for an open item fails once it lands', () => {
    const used = new Set<number>();
    expect(unusedAllowEntries(used).length).toBe(LINT_ALLOW.length);
    // (the marker card's entry that served here is gone with its fix, 2026-12-03: the countdown's entry stands in)
    const countdown: LintFinding = { kind: 'covered', el: 'button.clip', text: 'שלום', detail: 'click at its centre reaches div.pf-cap-countdown' };
    expect(applyLintAllowList('capture-countdown', [countdown], used)).toEqual([]);
    expect(unusedAllowEntries(used).length).toBe(LINT_ALLOW.length - 1);
  });
  it('every entry names its owner, its date and why', () => {
    for (const a of LINT_ALLOW) { expect(a.owner).toBeTruthy(); expect(a.since).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(a.why.length).toBeGreaterThan(20); }
  });
});
