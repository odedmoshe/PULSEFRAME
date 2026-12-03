/**
 * «מיומנויות» on the server, built (wave 8 skills W2; skills/store.ts, skills/runtime.ts) through the ONE service REST and MCP share
 * (routes.ts createSkillsService) with the REAL core (skill.ts, lesson.ts) and a real Store. Principals are built here as Auth would
 * stamp them: the owner's session (user:local), an agent in open mode (`open: true`, autonomy.ts stampOpen) and the same agent in
 * guarded mode (no stamp). Assets are metadata only (import_asset with allowInternal, as lessons/routes.test.ts): nothing renders.
 * Makes real the W2 rows of skillsContracts.test.ts (store, save owner/mine, import, run, delete).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { findClip, getOp, SKILL_LIMITS, skillLabel, SKILLS_FILE, TEXT_PRESETS, type Asset, type SkillExport, type SkillFull } from '@pulseframe/core';
import { Governance, type Principal } from '../governance.ts';
import { ApiError, Store } from '../store.ts';
import { ensureAgentTables } from '../agent/contract.ts';
import { createSkillsService, type SkillsService } from './routes.ts';
import { SKILLS_SERVER_BUILT } from './runtime.ts';
import { readSkills, skillsIo, writeSkills } from './store.ts';

const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const RUN_ACTOR = 'agent:run_skilltest01';
const OPEN_AGENT: Principal = { actor: RUN_ACTOR, kind: 'agent', scopes: ['observe', 'edit'], open: true };
const GUARDED_AGENT: Principal = { actor: RUN_ACTOR, kind: 'agent', scopes: ['observe', 'edit'] };
const R30 = { num: 30, den: 1 }, R25 = { num: 25, den: 1 };
const f30 = (n: number) => T.frameTime(n, R30);
let dir: string, store: Store, gov: Governance, svc: SkillsService;
let hashN = 1;
const video = (name: string): Omit<Asset, 'id'> => ({ kind: 'video', name, contentHash: `sha256:${(hashN++).toString(16).padStart(64, '0')}`, byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1), video: { width: 640, height: 360, frameRate: R30, codec: 'h264', rotation: 0, frameCount: null }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture', importedAt: '2026-12-02T00:00:00.000Z', importedBy: 'test' } } as Omit<Asset, 'id'>);
const commit = (pid: string, ops: unknown[], actor = 'user:local', extra: Record<string, unknown> = {}) => store.commit({ projectId: pid, actor, ops: ops as never, ...extra });
const out = (r: ReturnType<typeof commit>, k = 0) => r.results[k]!.output as Record<string, string>;
const skillsFile = () => path.join(dir, SKILLS_FILE);
const codeOf = (fn: () => unknown): string => { try { fn(); return 'no error'; } catch (e) { return e instanceof ApiError ? e.code : `not an ApiError: ${(e as Error).message}`; } };

/** A project with `clips` linked video clips (60 frames each, one after another), and a title. Answers the ids. */
function scene(name: string, clips = 3, rate = R30) {
  const pid = store.createProject({ name, width: 640, height: 360, frameRate: rate }).doc.id;
  const asset = out(commit(pid, [{ op: 'import_asset', args: { asset: video(`${name}.mp4`) } }], 'user:local', { allowInternal: true })).assetId!;
  const fr = (n: number) => T.frameTime(n, rate);
  const ids: { clip: string; sound: string }[] = [];
  for (let i = 0; i < clips; i++) {
    const o = out(commit(pid, [{ op: 'add_clip', args: { assetId: asset, trackId: 'trk_video', start: fr(i * 60), duration: fr(60) } }]));
    ids.push({ clip: o.clipId!, sound: o.audioClipId! });
  }
  return { pid, asset, ids };
}
/** The owner's three edits of check 1 (look, gain, fades) on one clip. */
function teach(pid: string, c: { clip: string; sound: string }, actor = 'user:local') {
  commit(pid, [{ op: 'apply_look', args: { clipId: c.clip, lookId: 'warm-sun' } }], actor);
  commit(pid, [{ op: 'set_clip_gain', args: { clipId: c.sound, gain: 0.7 } }], actor);
  commit(pid, [{ op: 'set_clip_fades', args: { clipId: c.sound, fadeIn: T.rt(1, 2) } }], actor);
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-skills-runtime-'));
  store = new Store(dir);
  gov = new Governance(store);
  ensureAgentTables(store.db);
  svc = createSkillsService(store, gov);
});
afterAll(() => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { fs.rmSync(skillsFile(), { force: true }); for (const f of fs.readdirSync(dir)) if (f.startsWith('skills.')) fs.rmSync(path.join(dir, f), { force: true }); });

it('the server is built', () => { expect(SKILLS_SERVER_BUILT).toBe(true); });

describe('save from a clip (owner)', () => {
  it('derives on the server: three parts, the file holds no project id, clip id, asset id or word of the clip', () => {
    const s = scene('save-owner');
    commit(s.pid, [{ op: 'add_text', args: { text: 'נועה-planted', trackId: 'trk_text', start: f30(0), duration: f30(30) } }]);
    teach(s.pid, s.ids[0]!);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'warm and soft' });
    expect(a.outcome).toBe('saved');
    expect(a.skill.parts.map((p) => p.kind)).toEqual(['look', 'gain', 'fades']);
    expect(a.skill.parts.map((p) => p.sound)).toEqual([false, true, true]);
    expect(a.skill.from).toBe('owner');
    expect(a.warnings).toEqual([]);
    const bytes = fs.readFileSync(skillsFile(), 'utf8');
    for (const word of ['נועה', s.asset, s.ids[1]!.clip]) expect(bytes).not.toContain(word);
    // learnedFrom (local only) is the one place the project and clip are named; the export strips it
    expect(JSON.parse(bytes).skills[0].learnedFrom).toEqual({ projectId: s.pid, clipId: s.ids[0]!.clip });
    const exp = svc.file(OWNER, a.skillId!).body as SkillExport;
    expect(JSON.stringify(exp)).not.toContain(s.pid);
    expect(JSON.stringify(exp)).not.toContain(s.ids[0]!.clip);
    expect(svc.file(OWNER, a.skillId!).fileName).toBe('warm and soft.pfskill.json');
    // list: summaries without the steps; full adds them
    const list = svc.list(OWNER);
    expect(list.skills.map((x) => x.id)).toEqual([a.skillId]);
    expect('lessonParts' in list.skills[0]!).toBe(false);
    expect((svc.list(OWNER, true).skills[0] as SkillFull).lessonParts.length).toBe(3);
    expect(svc.get(OWNER, a.skillId!).available).toBe(true);
  });
  it('dryRun returns the draft and writes nothing; partKeys picks parts; the same steps again → already_saved with the id', () => {
    const s = scene('save-draft');
    teach(s.pid, s.ids[0]!);
    const draft = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'd', dryRun: true });
    expect({ outcome: draft.outcome, skillId: draft.skillId, file: fs.existsSync(skillsFile()) }).toEqual({ outcome: 'draft', skillId: null, file: false });
    const look = draft.skill.parts.find((p) => p.kind === 'look')!.key;
    const one = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'look only', partKeys: [look] });
    expect(one.skill.parts.map((p) => p.kind)).toEqual(['look']);
    const again = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'other name', partKeys: [look] });
    expect({ skillId: again.skillId, warnings: again.warnings.map((w) => w.code) }).toEqual({ skillId: one.skillId, warnings: ['already_saved'] });
    expect(readSkills(dir).entries.length).toBe(1);
    expect(codeOf(() => svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'x', partKeys: ['no-such'] }))).toBe('invalid_request');
  });
  it('the name is cleaned of Cc/Cf (U+202E, U+061C, U+200B, a newline) with name_cleaned; a duplicate name gets « (2)» with name_taken; empty after cleaning → 400', () => {
    const s = scene('save-names');
    teach(s.pid, s.ids[0]!);
    const keys = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'x', dryRun: true }).skill.parts.map((p) => p.key);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'חם‮ ו؜רך​\nסוף', partKeys: [keys[0]!] });
    expect(a.skill.name).toBe('חם ו רך סוף');
    expect(a.warnings.map((w) => w.code)).toEqual(['name_cleaned']);
    const b = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'חם ו רך סוף', partKeys: [keys[1]!] });
    expect({ name: b.skill.name, codes: b.warnings.map((w) => w.code) }).toEqual({ name: 'חם ו רך סוף (2)', codes: ['name_taken'] });
    expect(codeOf(() => svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: '​‮\n' }))).toBe('invalid_request');
  });
  it('nothing learned → 422 nothing_to_save; a clip that does not exist → 404; 100 usable skills → 409 too_many_skills', () => {
    const s = scene('save-nothing');
    expect(codeOf(() => svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'n' }))).toBe('nothing_to_save');
    expect(codeOf(() => svc.save(OWNER, { projectId: s.pid, clipId: 'clp_none', name: 'n' }))).toBe('not_found');
    teach(s.pid, s.ids[1]!);
    const one = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[1]!.clip, name: 'first', dryRun: true });
    const raw = { format: 1, id: 'x', name: 'n', from: 'owner', selector: { by: 'chosen' }, parts: one.skill.lessonParts, opVersions: Object.fromEntries(one.skill.lessonParts.flatMap((p) => p.steps.map((st) => [st.op, getOp(st.op)!.version]))) };
    writeSkills(dir, Array.from({ length: SKILL_LIMITS.saved }, (_, i) => ({ ...raw, id: `skl_full${String(i).padStart(6, '0')}`, name: `n${i}` })));
    expect(codeOf(() => svc.save(OWNER, { projectId: s.pid, clipId: s.ids[1]!.clip, name: 'one more' }))).toBe('too_many_skills');
  });
});

describe('save edits:"mine" (C2)', () => {
  it('an open agent saves its OWN edits since its run started; the owner\'s edits of the clip are not in it; guarded → owner_required', () => {
    const s = scene('save-mine');
    commit(s.pid, [{ op: 'set_clip_gain', args: { clipId: s.ids[0]!.sound, gain: 0.3 } }]); // the owner's, before the run
    const start = store.getProject(s.pid).revision;
    store.db.prepare(`INSERT INTO agent_runs (id, project_id, actor, started_by, goal, provider_id, model, status, start_revision, job_id, created_at) VALUES (?, ?, ?, 'user:local', 'g', 'p', 'm', 'running', ?, 'job_x', '2026-12-02T00:00:00Z')`).run('run_skilltest01', s.pid, RUN_ACTOR, start);
    commit(s.pid, [{ op: 'apply_look', args: { clipId: s.ids[0]!.clip, lookId: 'warm-sun' } }], RUN_ACTOR);
    commit(s.pid, [{ op: 'set_clip_fades', args: { clipId: s.ids[0]!.sound, fadeIn: T.rt(1, 2) } }], RUN_ACTOR);
    commit(s.pid, [{ op: 'set_clip_gain', args: { clipId: s.ids[0]!.sound, gain: 0.9 } }]); // the owner's, during the run
    const a = svc.save(OPEN_AGENT, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'agent look', edits: 'mine' });
    expect(a.skill.parts.map((p) => p.kind)).toEqual(['look', 'fades']);
    expect(a.skill.from).toBe('agent');
    expect(a.warnings.map((w) => w.code)).toEqual(['not_undoable']);
    // the owner's edits are the owner's lesson
    expect(svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'o', dryRun: true }).skill.parts.map((p) => p.kind)).toEqual(['gain']);
    expect(codeOf(() => svc.save(GUARDED_AGENT, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'g', edits: 'mine' }))).toBe('owner_required');
    // the same skill runs in another project (a second scene)
    const t = scene('save-mine-run', 2);
    const r = svc.run(OPEN_AGENT, t.pid, a.skillId!, { targets: t.ids.map((x) => x.clip) });
    expect({ outcome: r.outcome, applied: r.applied }).toEqual({ outcome: 'applied', applied: 2 });
  });
});

describe('import (C7)', () => {
  const fileOf = (skill: Record<string, unknown>) => JSON.stringify({ kind: 'pulseframe.skill', format: 1, skill });
  it('a fully invalid file writes nothing (422 skill_file_invalid with problems by path); a partly valid one keeps the valid parts; identical steps → already_saved', () => {
    const s = scene('import');
    teach(s.pid, s.ids[0]!);
    const saved = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'src' });
    const exp = svc.file(OWNER, saved.skillId!).body as SkillExport;
    fs.rmSync(skillsFile());
    const literal = { key: 'bad', kind: 'look', steps: [{ op: 'apply_look', args: { clipId: 'clp_literal', lookId: 'warm-sun' } }] };
    let err: ApiError | null = null;
    try { svc.import(OWNER, fileOf({ ...exp.skill, parts: [literal] })); } catch (e) { err = e as ApiError; }
    expect({ code: err?.code, path: (err?.details as any)?.problems?.[0]?.path }).toEqual({ code: 'skill_file_invalid', path: expect.stringMatching(/^skill\.parts\.0/) });
    expect(fs.existsSync(skillsFile())).toBe(false);
    expect(codeOf(() => svc.import(OWNER, '{"kind":"other"}'))).toBe('skill_file_invalid');
    const part = svc.import(OWNER, fileOf({ ...exp.skill, parts: [...exp.skill.parts, literal] }));
    expect({ outcome: part.outcome, kept: part.kept.length, dropped: part.dropped.map((d) => d.code), codes: part.warnings.map((w) => w.code) }).toEqual({ outcome: 'imported', kept: 3, dropped: ['lesson_rule'], codes: ['part_dropped_on_import'] });
    expect(svc.get(OWNER, part.skillId!).from).toBe('file');
    const again = svc.import(OWNER, fileOf(exp.skill));
    expect({ outcome: again.outcome, skillId: again.skillId }).toEqual({ outcome: 'already_saved', skillId: saved.skillId });
    const dry = svc.import(OWNER, fileOf({ ...exp.skill, name: 'other', parts: exp.skill.parts.slice(0, 1) }), true);
    expect({ outcome: dry.outcome, n: readSkills(dir).entries.length }).toEqual({ outcome: 'planned', n: 1 });
    // a catalogue id this build does not hold fails the rehearsal (not_found, lead after W1)
    const ghost = svc.import(OWNER, fileOf({ ...exp.skill, name: 'ghost', parts: [...exp.skill.parts, { key: 'ghost', kind: 'look', steps: [{ op: 'apply_look', args: { clipId: { $slot: 'clip' }, lookId: 'no-such-look' } }] }] }), true);
    expect(ghost.dropped.map((d) => [d.index, d.code, d.opCode])).toEqual([[3, 'rehearsal', 'not_found']]);
  });
});

describe('run (C1, C4, C11)', () => {
  function saved(name: string) {
    const s = scene(name, 4);
    teach(s.pid, s.ids[0]!);
    return { s, id: svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name }).skillId! };
  }
  it('one commit labelled "Skill <id>"; the dry run\'s rows equal the commit\'s; values on every target; one undo restores the document', () => {
    const { id } = saved('run-one');
    const t = scene('run-one-25', 2, R25);
    const before = JSON.stringify(store.getProject(t.pid).doc);
    const rev = store.getProject(t.pid).revision;
    const targets = t.ids.map((x) => x.clip);
    const plan = svc.run(OWNER, t.pid, id, { targets, dryRun: true });
    expect({ outcome: plan.outcome, revision: plan.revision, tx: plan.transactionId }).toEqual({ outcome: 'planned', revision: rev, tx: null });
    const r = svc.run(OWNER, t.pid, id, { targets });
    expect({ outcome: r.outcome, revision: r.revision, targets: r.targets, applied: r.applied }).toEqual({ outcome: 'applied', revision: rev + 1, targets: 2, applied: 2 });
    expect(r.rounded).toBe(2);
    expect({ skipped: r.skipped, rounded: r.rounded, byCode: r.skippedByCode }).toEqual({ skipped: plan.skipped, rounded: plan.rounded, byCode: plan.skippedByCode });
    const label = (store.db.prepare('SELECT label FROM transactions WHERE id = ?').get(r.transactionId) as { label: string }).label;
    expect(label).toBe(skillLabel(id));
    const doc = store.getProject(t.pid).doc;
    for (const c of t.ids) {
      const snd = findClip(doc, c.sound)!.clip as any;
      // 1/2 s is 12.5 frames at 25 fps: rounded once, half up, to 13 frames, and listed in `rounded` (one row per target)
      expect({ gain: snd.gain, fadeIn: snd.fadeIn }).toEqual({ gain: 0.7, fadeIn: T.frameTime(13, R25) });
      expect(((findClip(doc, c.clip)!.clip as any).effects ?? []).length).toBeGreaterThan(0);
    }
    store.undo(t.pid, 'user:local', 'undo');
    expect(JSON.stringify(store.getProject(t.pid).doc)).toBe(before);
  });
  it('a resend with the same idempotencyKey returns the same revision and makes no second commit; a stale expectedRevision → 409', () => {
    const { s, id } = saved('run-key');
    const targets = [s.ids[2]!.clip];
    const a = svc.run(OPEN_AGENT, s.pid, id, { targets, idempotencyKey: 'run_x.3.0' });
    const b = svc.run(OPEN_AGENT, s.pid, id, { targets, idempotencyKey: 'run_x.3.0' });
    expect(b.revision).toBe(a.revision);
    expect(b.transactionId).toBe(a.transactionId);
    expect(store.getProject(s.pid).revision).toBe(a.revision);
    expect(codeOf(() => svc.run(OWNER, s.pid, id, { targets: [s.ids[3]!.clip], expectedRevision: a.revision - 1 }))).toBe('stale_revision');
  });
  it('chosen without targets → 422 needs_targets; a kind selector that matches nothing → 200 nothing_matched with the revision unchanged; the source clip is never a target', () => {
    const { s, id } = saved('run-select');
    expect(codeOf(() => svc.run(OWNER, s.pid, id, {}))).toBe('needs_targets');
    // the learned-from clip (and its sound) is dropped from the targets in its own project
    const rev = store.getProject(s.pid).revision;
    const self = svc.run(OWNER, s.pid, id, { targets: [s.ids[0]!.clip, s.ids[0]!.sound] });
    expect({ outcome: self.outcome, revision: self.revision }).toEqual({ outcome: 'nothing_matched', revision: rev });
    // a title kind skill in a project with no title
    const p = scene('run-title-src', 1);
    const title = out(commit(p.pid, [{ op: 'add_text', args: { text: 't', trackId: 'trk_text', start: f30(0), duration: f30(30) } }])).clipId!;
    commit(p.pid, [{ op: 'apply_text_preset', args: { clipId: title, presetId: getTextPreset() } }]);
    const t = svc.save(OWNER, { projectId: p.pid, clipId: title, name: 'title look' });
    expect(t.skill.selector).toEqual({ by: 'kind', kinds: ['title'] });
    const none = scene('run-title-none', 1);
    const r0 = store.getProject(none.pid).revision;
    const nm = svc.run(OWNER, none.pid, t.skillId!, {});
    expect({ outcome: nm.outcome, revision: nm.revision, targets: nm.targets }).toEqual({ outcome: 'nothing_matched', revision: r0, targets: 0 });
  });
  it('a part whose stored op version differs is rehearsed, kept and listed op_changed (with the warning); a broken part is dropped alone and the skill still runs (C8)', () => {
    const { s, id } = saved('run-drift');
    const raw = JSON.parse(fs.readFileSync(skillsFile(), 'utf8'));
    const e = raw.skills[0];
    e.opVersions.apply_look = 0;
    e.parts.push({ key: 'retired', kind: 'no-longer-a-kind', steps: [{ op: 'apply_look', args: {} }] });
    fs.writeFileSync(skillsFile(), JSON.stringify(raw));
    const got = svc.get(OWNER, id);
    const lookKey = got.parts.find((p) => p.kind === 'look')!.key;
    expect({ available: got.available, opChanged: got.opChanged, dropped: got.dropped.map((d) => d.code) }).toEqual({ available: true, opChanged: [lookKey], dropped: ['part_shape'] });
    const r = svc.run(OWNER, s.pid, id, { targets: [s.ids[1]!.clip] });
    expect({ outcome: r.outcome, opChanged: r.opChanged, codes: r.warnings.map((w) => w.code) }).toEqual({ outcome: 'applied', opChanged: [lookKey], codes: ['op_changed'] });
  });
  it('an unavailable entry → 409 skill_unavailable; an unknown id → 404', () => {
    const { s } = saved('run-unavailable');
    writeSkills(dir, [{ format: 1, id: 'skl_broken0001', name: 'b', from: 'owner', selector: { by: 'chosen' }, parts: [{ junk: true }], opVersions: {} }]);
    expect(svc.get(OWNER, 'skl_broken0001')).toMatchObject({ available: false, unavailable: 'no_parts_left' });
    expect(codeOf(() => svc.run(OWNER, s.pid, 'skl_broken0001', { targets: [s.ids[1]!.clip] }))).toBe('skill_unavailable');
    expect(codeOf(() => svc.run(OWNER, s.pid, 'skl_nothere0001', { targets: [s.ids[1]!.clip] }))).toBe('skill_not_found');
  });
});

describe('delete (C9)', () => {
  it('the answer holds the export and says it cannot be undone; importing the export brings the same skill back', () => {
    const s = scene('delete');
    teach(s.pid, s.ids[0]!);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'gone' });
    const d = svc.remove(OPEN_AGENT, a.skillId!);
    expect({ deleted: d.deleted, undoable: d.undoable, codes: d.warnings.map((w) => w.code), kind: d.export?.kind }).toEqual({ deleted: true, undoable: false, codes: ['not_undoable'], kind: 'pulseframe.skill' });
    expect(svc.list(OWNER).skills).toEqual([]);
    expect(svc.import(OWNER, JSON.stringify(d.export)).skillId).toBe(a.skillId);
    expect(codeOf(() => svc.remove(GUARDED_AGENT, a.skillId!))).toBe('owner_required');
  });
});

describe('integration review (defects found when the three workers were merged)', () => {
  it('(guard, passed before) a name of 60 characters outside the BMP (emoji: two UTF-16 units each) is saved, stays available on the next read, exports and imports back', () => {
    const s = scene('emoji-name');
    teach(s.pid, s.ids[0]!);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: '🎬'.repeat(70) });
    expect(svc.get(OWNER, a.skillId!).available).toBe(true);
    expect([...a.skill.name].length).toBe(SKILL_LIMITS.nameChars); // characters (code points), as zod counts them
    const b = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: '🎬'.repeat(70), partKeys: [a.skill.parts[0]!.key] });
    expect(svc.get(OWNER, b.skillId!).available).toBe(true); // the « (2)» name fits as well
    const exp = svc.file(OWNER, a.skillId!).body as SkillExport;
    svc.remove(OWNER, a.skillId!);
    expect(svc.import(OWNER, JSON.stringify(exp)).outcome).toBe('imported');
  });
  it('an entry this build cannot read can be deleted (the refusal of a run says «delete it and save it again»); the answer holds the stored entry as it was', () => {
    const future = { format: 2, id: 'skl_future000002', name: 'from a later build' };
    const broken = { id: 'skl_broken000002', name: 7 };
    writeSkills(dir, [future, broken]);
    const d1 = svc.remove(OWNER, 'skl_future000002');
    expect({ deleted: d1.deleted, export: d1.export, stored: d1.stored, codes: d1.warnings.map((w) => w.code) }).toEqual({ deleted: true, export: null, stored: future, codes: ['not_undoable'] });
    svc.remove(OWNER, 'skl_broken000002');
    expect(JSON.parse(fs.readFileSync(skillsFile(), 'utf8')).skills).toEqual([]);
  });
  it('a key the caller already used for another kind of edit is refused 409 idempotency_key_reused, never answered as a skill run', () => {
    const s = scene('key-reused');
    teach(s.pid, s.ids[0]!);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'k' });
    commit(s.pid, [{ op: 'set_clip_gain', args: { clipId: s.ids[2]!.sound, gain: 0.5 } }], 'user:local', { idempotencyKey: 'used-for-gain' });
    const rev = store.getProject(s.pid).revision;
    expect(codeOf(() => svc.run(OWNER, s.pid, a.skillId!, { targets: [s.ids[1]!.clip], idempotencyKey: 'used-for-gain' }))).toBe('idempotency_key_reused');
    expect(store.getProject(s.pid).revision).toBe(rev);
  });
});

describe('the store (C9)', () => {
  it('an unreadable skills.json (empty, truncated, not a skills file) is set aside as skills.unreadable-<n>.json, named in store_set_aside, and saving continues', () => {
    const s = scene('store-aside');
    teach(s.pid, s.ids[0]!);
    fs.writeFileSync(skillsFile(), '');
    expect(svc.list(OWNER)).toEqual({ skills: [], warnings: [expect.objectContaining({ code: 'store_set_aside', files: ['skills.unreadable-1.json'] })] });
    fs.writeFileSync(skillsFile(), '{"version":1,"skills":[{"format":1');
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'after' });
    expect(a.outcome).toBe('saved');
    expect(a.warnings).toEqual([expect.objectContaining({ code: 'store_set_aside', files: ['skills.unreadable-1.json', 'skills.unreadable-2.json'] })]);
    expect(fs.readFileSync(path.join(dir, 'skills.unreadable-2.json'), 'utf8')).toBe('{"version":1,"skills":[{"format":1');
    expect(svc.list(OWNER).skills.map((x) => x.name)).toEqual(['after']);
  });
  it('entries this build cannot read (a future format, a broken entry) are listed unavailable and written back as they are', () => {
    const s = scene('store-unknown');
    teach(s.pid, s.ids[0]!);
    const future = { format: 2, id: 'skl_future000001', name: 'from a later build', whatever: [1, 2, 3] };
    const broken = { id: 'skl_broken000001', name: 7 };
    writeSkills(dir, [future, broken]);
    expect(svc.list(OWNER).skills.map((x) => [x.id, x.available, x.unavailable])).toEqual([['skl_future000001', false, 'future_format'], ['skl_broken000001', false, 'unreadable']]);
    const a = svc.save(OWNER, { projectId: s.pid, clipId: s.ids[0]!.clip, name: 'new' });
    const raw = JSON.parse(fs.readFileSync(skillsFile(), 'utf8'));
    expect(raw.skills.slice(0, 2)).toEqual([future, broken]);
    svc.remove(OWNER, a.skillId!);
    expect(JSON.parse(fs.readFileSync(skillsFile(), 'utf8')).skills).toEqual([future, broken]);
  });
  it('writes go tmp → fsync → rename; a rename refused (EPERM) is retried, then copied (LABELLED stand-in of the rename); 0600 where the system has modes', () => {
    const real = { ...skillsIo };
    let calls = 0;
    const eperm = () => Object.assign(new Error('EPERM: operation not permitted (labelled stand-in: a virus scanner holding the file)'), { code: 'EPERM' });
    try {
      skillsIo.retryWaitMs = 0;
      skillsIo.rename = (a, b) => { calls++; if (calls < 3) throw eperm(); real.rename(a, b); };
      writeSkills(dir, [{ format: 2, id: 'skl_retry0000001' }]);
      expect(calls).toBe(3);
      calls = 0;
      skillsIo.rename = () => { calls++; throw eperm(); };
      writeSkills(dir, [{ format: 2, id: 'skl_copied000001' }]);
      expect(calls).toBe(skillsIo.renameTries);
      expect(JSON.parse(fs.readFileSync(skillsFile(), 'utf8')).skills[0].id).toBe('skl_copied000001');
      expect(fs.existsSync(`${skillsFile()}.tmp`)).toBe(false);
      skillsIo.rename = () => { throw Object.assign(new Error('ENOSPC (labelled stand-in)'), { code: 'ENOSPC' }); };
      expect(() => writeSkills(dir, [])).toThrow(/ENOSPC/);
      expect(JSON.parse(fs.readFileSync(skillsFile(), 'utf8')).skills[0].id).toBe('skl_copied000001');
    } finally { Object.assign(skillsIo, real); }
    if (process.platform !== 'win32') expect(fs.statSync(skillsFile()).mode & 0o777).toBe(0o600);
  });
});

/** A text preset id of this build (core's catalogue). */
const getTextPreset = (): string => TEXT_PRESETS[0]!.id;
