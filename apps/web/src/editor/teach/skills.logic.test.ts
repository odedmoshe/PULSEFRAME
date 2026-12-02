/**
 * The pure parts of «מיומנויות» (W3) and the three calls the dialogs make. LABELLED STAND-IN: `standIn` below is a test double of
 * skillsApi (the real server runtime is W2's, built in a sibling worktree); it records its calls and answers what the contract says.
 * Nothing here talks to a server or a model.
 */
import { describe, expect, it } from 'vitest';
import type { SkillRunAnswer, SkillSaveAnswer, SkillSummary } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import { applySkill, deletedTitle, historyLabelWords, needsNotChecked, skillRunWords, partWords, planSkill, rowState, runRows, saveSkill, savedTitle, selectorText, suggestedName, targetsFor, tickedWords, warningLine, type SkillsApiLike } from './skills.logic.ts';

const sum = (over: Partial<SkillSummary> = {}): SkillSummary => ({ id: 'skl_abcd1234', name: 'חם ורך', from: 'owner', selector: { by: 'chosen' }, parts: [{ key: 'look', kind: 'look', sound: false, steps: 2 }, { key: 'fades', kind: 'fades', sound: true, steps: 1 }], available: true, opChanged: [], dropped: [], ...over });
const run = (over: Partial<SkillRunAnswer> = {}): SkillRunAnswer => ({ outcome: 'planned', revision: 7, transactionId: null, targets: 2, applied: 2, skipped: [], skippedByCode: {}, rounded: 0, opChanged: [], warnings: [], ...over });

/** LABELLED STAND-IN for skillsApi: records calls; `script` decides each answer. */
function standIn(script: { run?: (body: unknown) => SkillRunAnswer | Error; save?: (body: unknown) => SkillSaveAnswer | Error }) {
  const calls: { fn: string; args: unknown[] }[] = [];
  const api: Pick<SkillsApiLike, 'run' | 'save'> = {
    run: async (...args) => { calls.push({ fn: 'run', args }); const r = script.run?.(args[2]) ?? run(); if (r instanceof Error) throw r; return r; },
    save: async (...args) => { calls.push({ fn: 'save', args }); const r = script.save?.(args[0]); if (!r) throw new Error('no script'); if (r instanceof Error) throw r; return r; },
  };
  return { api, calls };
}

describe('skills.logic: words and names', () => {
  it('part words follow the lesson order, each kind once', () => {
    expect(partWords('en', [{ kind: 'fades' }, { kind: 'look' }, { kind: 'look' }]).length).toBe(2);
    expect(partWords('he', sum().parts)).toEqual(partWords('he', [...sum().parts].reverse()));
  });
  it('the suggested name joins the ticked words with « · », without repeats, cleaned and cut to the limit', () => {
    expect(suggestedName(['מראה', 'דהייה', 'מראה'])).toBe('מראה · דהייה');
    expect(suggestedName([])).toBe('');
    expect(suggestedName(['‮אבג​'])).toBe('אבג');
    expect([...suggestedName(['x'.repeat(100)])].length).toBe(60);
  });
  it('tickedWords keeps only the ticked parts, in the lesson order', () => {
    const parts = [{ key: 'p2', kind: 'fades' as const }, { key: 'p1', kind: 'look' as const }, { key: 'p3', kind: 'gain' as const }];
    expect(tickedWords('en', parts, ['p2', 'p1'])).toEqual(partWords('en', [{ kind: 'look' }, { kind: 'fades' }]));
  });
  it('the selector words: chosen, or each kind', () => {
    expect(selectorText('he', { by: 'chosen' })).toBe('הקליפים שבחרתם');
    expect(selectorText('en', { by: 'kind', kinds: ['video', 'title'] })).toBe('All video clips · All titles');
  });
  it('«לא נבדק» is needed exactly when a look or an effect is in the skill', () => {
    expect(needsNotChecked(sum().parts)).toBe(true);
    expect(needsNotChecked([{ kind: 'gain' }, { kind: 'fades' }])).toBe(false);
    expect(needsNotChecked([{ kind: 'effect' }])).toBe(true);
  });
  it('the toasts isolate the name and the deletion says it cannot be undone', () => {
    expect(savedTitle('he', 'abc')).toContain('⁨abc⁩');
    expect(deletedTitle('he', 'abc')).toContain('אי אפשר לבטל');
    expect(deletedTitle('en', 'abc')).toContain('cannot be undone');
  });
  it('the history words of «Skill skl_…» say «מיומנות» with the id, never a name; other labels stay', () => {
    expect(historyLabelWords('he', 'Skill skl_abcd1234')).toBe('מיומנות skl_abcd1234');
    expect(historyLabelWords('en', 'Skill skl_abcd1234')).toBe('Skill skl_abcd1234');
    expect(historyLabelWords('he', 'Lesson')).toBe('Lesson');
    expect(historyLabelWords('he', 'Skill my private name')).toBe('Skill my private name');
    expect(historyLabelWords('he', null)).toBeNull();
    // the receipts and the activity dialog (Copilot.tsx, ActivityDialog.tsx) show these words instead of the op word «apply_lesson»
    expect(skillRunWords('he', 'Skill skl_abcd1234')).toBe('מיומנות skl_abcd1234');
    expect(skillRunWords('en', 'Skill skl_abcd1234')).toBe('Skill skl_abcd1234');
    expect(skillRunWords('he', 'Lesson')).toBeNull();
    expect(skillRunWords('he', null)).toBeNull();
    expect(skillRunWords('he', undefined)).toBeNull();
  });
  it('a warning is worded by its code; an unknown code keeps the core text', () => {
    expect(warningLine('he', { code: 'name_taken', message: 'x' })).toMatch(/[א-ת]/);
    expect(warningLine('he', { code: 'zzz' as never, message: 'core text' })).toBe('core text');
  });
});

describe('skills.logic: row state and targets', () => {
  it('unavailable beats op-changed; op-changed still runs', () => {
    expect(rowState({ available: true, opChanged: [] })).toBe('ok');
    expect(rowState({ available: true, opChanged: ['look'] })).toBe('op-changed');
    expect(rowState({ available: false, opChanged: ['look'] })).toBe('unavailable');
  });
  it('the selection is the targets; with nothing selected a kind selector decides; a chosen skill with nothing selected needs clips', () => {
    expect(targetsFor(sum(), ['a', 'b', 'a'])).toEqual({ kind: 'explicit', targets: ['a', 'b'] });
    expect(targetsFor(sum(), ['a', 'b'], new Set(['a']))).toEqual({ kind: 'explicit', targets: ['b'] });
    expect(targetsFor(sum(), ['a'], new Set(['a']))).toEqual({ kind: 'needClips' });
    expect(targetsFor(sum(), [])).toEqual({ kind: 'needClips' });
    expect(targetsFor(sum({ selector: { by: 'kind', kinds: ['video'] } }), [])).toEqual({ kind: 'selector' });
    expect(targetsFor(null, [])).toEqual({ kind: 'needClips' });
  });
});

describe('skills.logic: the dry run rows', () => {
  const skip = (clipId: string, part: string, code = 'no_sound') => ({ clipId, part, code, message: 'm' }) as never;
  it('explicit targets: every target has a row; a clip with no skipped row applies, one with fewer skips than parts is partly, all parts skipped is skipped', () => {
    const { rows } = runRows(run({ skipped: [skip('b', 'fades'), skip('c', 'look'), skip('c', 'fades')], skippedByCode: { no_sound: 3 } }), 2, ['a', 'b', 'c']);
    expect(rows.map((r) => [r.clipId, r.state])).toEqual([['a', 'applies'], ['b', 'partly'], ['c', 'skipped']]);
  });
  it('the selector: only clips named by a skipped row get a row (the others are not known by id), and `more` says the answer cut the list', () => {
    const r = runRows(run({ skipped: [skip('x', 'fades')], skippedByCode: { no_sound: 25 } }), 2, null);
    expect(r.rows.map((x) => x.clipId)).toEqual(['x']);
    expect(r.more).toBe(true);
    expect(runRows(run(), 2, null)).toEqual({ rows: [], more: false });
  });
});

describe('skills.logic: plan, apply and save over the stand-in', () => {
  it('plan sends dryRun with the revision and the explicit targets; nothing_matched is its own answer; a refusal is words', async () => {
    const s = standIn({ run: (b) => ((b as { targets?: string[] }).targets ? run() : run({ outcome: 'nothing_matched', targets: 0 })) });
    const a = await planSkill(s.api, 'he', { projectId: 'p', skillId: 'skl_abcd1234', targets: ['c1'], revision: 7 });
    expect(a.kind).toBe('planned');
    expect(s.calls[0]!.args).toEqual(['p', 'skl_abcd1234', { targets: ['c1'], dryRun: true, expectedRevision: 7 }]);
    expect((await planSkill(s.api, 'he', { projectId: 'p', skillId: 'skl_abcd1234', targets: null, revision: 7 })).kind).toBe('nothing_matched');
    expect(s.calls[1]!.args[2]).toEqual({ dryRun: true, expectedRevision: 7 });
    const f = standIn({ run: () => new ApiFailure(422, 'needs_targets', 'this skill runs on clips that are named') });
    const r = await planSkill(f.api, 'he', { projectId: 'p', skillId: 's', targets: null, revision: 1 });
    expect(r).toMatchObject({ kind: 'failed' });
    expect((r as { message: string }).message).toMatch(/בחרו/);
  });
  it('apply is one run with expectedRevision and the key (no dryRun); the answer carries the transaction for the undo toast', async () => {
    const s = standIn({ run: () => run({ outcome: 'applied', transactionId: 'tx1' }) });
    const r = await applySkill(s.api, 'en', { projectId: 'p', skillId: 'skl_abcd1234', targets: ['c1', 'c2'], revision: 7, idempotencyKey: 'k' });
    expect(r).toMatchObject({ kind: 'applied', transactionId: 'tx1' });
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.args[2]).toEqual({ targets: ['c1', 'c2'], expectedRevision: 7, idempotencyKey: 'k' });
  });
  it('a 409 stale revision answers stale (plan again); another 409 is a refusal in words; nothing_matched is not an error', async () => {
    const stale = standIn({ run: () => new ApiFailure(409, 'stale_revision', 'the project changed') });
    expect((await applySkill(stale.api, 'he', { projectId: 'p', skillId: 's', targets: null, revision: 1, idempotencyKey: 'k' })).kind).toBe('stale');
    const un = standIn({ run: () => new ApiFailure(409, 'skill_unavailable', 'this saved skill could not be read in full, so it is not run') });
    const u = await applySkill(un.api, 'he', { projectId: 'p', skillId: 's', targets: null, revision: 1, idempotencyKey: 'k' });
    expect(u.kind).toBe('failed');
    expect((u as { message: string }).message).toMatch(/מחקו/);
    const none = standIn({ run: () => run({ outcome: 'nothing_matched', targets: 0 }) });
    expect((await applySkill(none.api, 'he', { projectId: 'p', skillId: 's', targets: null, revision: 1, idempotencyKey: 'k' })).kind).toBe('nothing_matched');
  });
  it('save sends the project, the clip, the name and the ticked part keys only (edits is left to the default owner); the warnings are worded', async () => {
    const skill = { ...sum(), lessonParts: [] } as never;
    const s = standIn({ save: () => ({ outcome: 'saved', skillId: 'skl_abcd1234', skill, notLearned: [], warnings: [{ code: 'name_taken', message: 'x' }, { code: 'name_cleaned', message: 'y' }] }) });
    const r = await saveSkill(s.api, 'he', { projectId: 'p', clipId: 'c1', name: 'מראה · דהייה', partKeys: ['look', 'fades'] });
    expect(r).toMatchObject({ kind: 'saved', name: 'חם ורך', skillId: 'skl_abcd1234' });
    expect((r as { warnings: string[] }).warnings).toHaveLength(2);
    expect(s.calls[0]!.args[0]).toEqual({ projectId: 'p', clipId: 'c1', name: 'מראה · דהייה', partKeys: ['look', 'fades'] });
  });
  it('save refuses an empty name before any call, and shows a refusal beside the field in words', async () => {
    const s = standIn({ save: () => new ApiFailure(422, 'nothing_to_save', 'nothing was learned from this clip, so there is no skill to save') });
    expect((await saveSkill(s.api, 'he', { projectId: 'p', clipId: 'c', name: ' ​ ', partKeys: ['a'] })).kind).toBe('failed');
    expect(s.calls).toHaveLength(0);
    const r = await saveSkill(s.api, 'he', { projectId: 'p', clipId: 'c', name: 'x', partKeys: ['a'] });
    expect(r.kind).toBe('failed');
    expect((r as { message: string }).message).toMatch(/ערכו/);
  });
});
