/**
 * The drawn body of the run dialog (W3), rendered to static markup (no browser): every element carries its SKILLS_TESTIDS id, names
 * sit in <bdi>, RTL follows lang, an unavailable skill cannot be picked, «לא נבדק» appears with a look, the empty list says so, and a
 * dry run's rows and summary are shown with the answer's own numbers. The palette command's rules are checked beside it.
 * The skills are literal test data (LABELLED); no server is involved.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SkillRunAnswer, SkillSummary } from '@pulseframe/core';
import type { Editor } from '../store.ts';
import { SkillsBody, type SkillsViewProps } from './SkillsDialog.tsx';
import { SKILLS_COMMANDS } from './skills.commands.ts';
import { SKILLS_UI_BUILT, skillsSurface } from './skills.state.ts';
import { SKILLS_TESTIDS as TID } from './skills.testids.ts';

const s1: SkillSummary = { id: 'skl_aaaaaaaa', name: 'חם ורך <b>x</b>', from: 'owner', selector: { by: 'chosen' }, parts: [{ key: 'look', kind: 'look', sound: false, steps: 2 }, { key: 'fades', kind: 'fades', sound: true, steps: 1 }], available: true, opChanged: [], dropped: [] };
const s2: SkillSummary = { ...s1, id: 'skl_bbbbbbbb', name: 'כותרות', selector: { by: 'kind', kinds: ['title'] }, parts: [{ key: 'title', kind: 'title', sound: false, steps: 1 }], opChanged: ['title'] };
const s3: SkillSummary = { ...s1, id: 'skl_cccccccc', name: 'ישנה', available: false, unavailable: 'unreadable' };
const ans = (over: Partial<SkillRunAnswer> = {}): SkillRunAnswer => ({ outcome: 'planned', revision: 3, transactionId: null, targets: 2, applied: 2, skipped: [{ clipId: 'c2', part: 'fades', code: 'no_sound', message: 'm' } as never], skippedByCode: { no_sound: 1 }, rounded: 0, opChanged: [], warnings: [], ...over });
const base = (over: Partial<SkillsViewProps> = {}): SkillsViewProps => ({ lang: 'he', status: 'ready', skills: [s1, s2, s3], picked: null, onPick: () => undefined, selection: [], unticked: new Set(), onTick: () => undefined, plan: null, needClips: false, stale: false, error: null, onRemove: () => undefined, labelOf: (id) => `clip ${id}`, ...over });
const html = (v: SkillsViewProps) => renderToStaticMarkup(createElement(SkillsBody, { v }));
const has = (h: string, id: string) => h.includes(`data-testid="${id}"`);

describe('SkillsBody', () => {
  it('lists every skill with its test ids, the name in <bdi> (escaped), the part words and «על מה להפעיל», and the right state', () => {
    const h = html(base());
    for (const id of [TID.list, TID.row, TID.pick, TID.parts, TID.applyTo, TID.rowMark]) expect(has(h, id), id).toBe(true);
    expect(h).toContain('<bdi dir="auto">חם ורך &lt;b&gt;x&lt;/b&gt;</bdi>');
    expect(h).toContain('data-skill-id="skl_aaaaaaaa" data-state="ok"');
    expect(h).toContain('data-state="op-changed"');
    expect(h).toContain('data-state="unavailable"');
    expect(h).toContain('dir="rtl"');
    expect(html(base({ lang: 'en' }))).toContain('dir="ltr"');
  });
  it('an unavailable skill cannot be picked; nothing below the list shows until one is picked', () => {
    const h = html(base());
    expect(h.match(/<input[^>]*disabled[^>]*>/g)).toHaveLength(1);
    expect(has(h, TID.targets)).toBe(false);
    expect(has(h, TID.remove)).toBe(false);
  });
  it('the empty list says so (and shows no list); a read in progress and a failure have their own lines', () => {
    const e = html(base({ skills: [] }));
    expect(has(e, TID.empty)).toBe(true);
    expect(has(e, TID.list)).toBe(false);
    expect(has(html(base({ status: 'loading' })), TID.loading)).toBe(true);
    expect(has(html(base({ status: 'error', readError: 'x' })), TID.error)).toBe(true);
  });
  it('a picked skill shows the selection as ticks, «לא נבדק» for a look, «מחיקה», and the dry run summary and rows from the answer', () => {
    const h = html(base({ picked: s1.id, selection: [{ id: 'c1', label: 'one' }, { id: 'c2', label: 'two' }], plan: { kind: 'planned', answer: ans() } }));
    for (const id of [TID.targets, TID.target, TID.targetTick, TID.notChecked, TID.remove, TID.summary, TID.rows, TID.rowLine, TID.rowSkip]) expect(has(h, id), id).toBe(true);
    expect(h).toContain('data-clip-id="c1" data-state="applies"');
    expect(h).toContain('data-clip-id="c2" data-state="partly"');
    expect(h).toContain('data-code="no_sound"');
    expect(h).toContain('data-skill-id="skl_aaaaaaaa"');
    // the units the server answers (core SkillRunAnswer): targets and applied are CLIPS; skipped are steps (clip × part)
    expect(h).toContain('קליפים: <bdi>2</bdi> · קליפים שישתנו: <bdi>2</bdi> · שלבים שידולגו: <bdi>1</bdi>');
    expect(has(h, TID.notSearched)).toBe(false);
  });
  it('a kind run that searched the main sequence only says how many sequences were not searched', () => {
    const h = html(base({ picked: s1.id, plan: { kind: 'planned', answer: ans({ sequence: { searched: 'seq_main', notSearched: 2 } }) } }));
    expect(has(h, TID.notSearched)).toBe(true);
    expect(h).toContain('רצפים נוספים שלא נבדקו: <bdi>2</bdi>');
  });
  it('no «לא נבדק» for a skill without a look or an effect', () => {
    expect(has(html(base({ picked: s2.id, skills: [{ ...s2, opChanged: [] }] })), TID.notChecked)).toBe(false);
  });
  it('with nothing selected a kind skill names its kind; a chosen skill needs clips; nothing_matched and stale have their lines', () => {
    expect(has(html(base({ picked: s2.id })), TID.targetsKind)).toBe(true);
    expect(has(html(base({ picked: s1.id, needClips: true })), TID.needClips)).toBe(true);
    expect(has(html(base({ picked: s2.id, plan: { kind: 'nothing_matched', answer: ans({ outcome: 'nothing_matched', targets: 0, skipped: [], skippedByCode: {} }) } })), TID.nothingMatched)).toBe(true);
    expect(has(html(base({ stale: true })), TID.stale)).toBe(true);
  });
  it('never calls a run right, good or matched', () => {
    const h = html(base({ picked: s1.id, selection: [{ id: 'c1', label: 'one' }], plan: { kind: 'planned', answer: ans() } }));
    expect(h).not.toMatch(/נכון|תואם|מאושר|\bcorrect\b|\bmatched\b/);
  });
});

describe('edit.skillsRun', () => {
  const cmd = SKILLS_COMMANDS[0]!;
  const fake = (s: { selection?: string[]; viewVariantId?: string | null; notes?: unknown[] }) => ({ doc: {}, getState: () => ({ selection: s.selection ?? ['c1'], viewVariantId: s.viewVariantId ?? null, lang: 'he' }), notify: (n: unknown) => { s.notes?.push(n); } }) as unknown as Editor;
  it('is one palette entry with no chord, on once the interface is built', () => {
    expect(SKILLS_COMMANDS.map((c) => [c.id, c.label, c.keys])).toEqual([['edit.skillsRun', 'cmd.skillsRun', []]]);
    expect(SKILLS_UI_BUILT).toBe(true);
    expect(cmd.enabled!(fake({}))).toBe(true);
    expect(cmd.enabled!({ doc: null } as unknown as Editor)).toBe(false);
  });
  it('opens the dialog with the selection as targets (also none); a format viewed says why and opens nothing', () => {
    skillsSurface.set(null);
    cmd.run(fake({ selection: ['a', 'b'] }));
    expect(skillsSurface.get()).toEqual({ targets: ['a', 'b'] });
    cmd.run(fake({ selection: [] }));
    expect(skillsSurface.get()).toEqual({ targets: [] });
    skillsSurface.set(null);
    const notes: unknown[] = [];
    cmd.run(fake({ viewVariantId: 'v1', notes }));
    expect(skillsSurface.get()).toBeNull();
    expect(notes).toHaveLength(1);
  });
});
