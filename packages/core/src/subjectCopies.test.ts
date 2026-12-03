/**
 * «מאחורי הדמות» (wave 8 behind, verifier C14): every place a clip is copied, rebuilt or given another file, checked against the row
 * of BEHIND_COPY_SITES (subject.ts) that says whether `subject` (pictures) and `behind` (titles, drawings) are carried, dropped,
 * cleared or never made there. A row without a check here fails the last test, so a new copier has to be decided.
 * Also the rules about a picture deleted or moved out from under the title (nothing is fixed up: the link is not an id).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, AUDIENCE_PROJECTION_BUILT, LEARN, toInterchange, OWN_CLIP_TYPES, OWN_MEDIA_CLIP_KEYS, OWN_TEXT_CLIP_KEYS, BEHIND_CLIP_FIELDS, BEHIND_COPY_SITES, composeRestore, describeDiff, findClip, fingerprint, getOp, OpError, ProjectSchema, projectVariant, validateProject,
  type MediaClip, type OpCall, type ProjectDocument, type Subject, type TextClip,
} from './index.ts';
import { behindSetup } from './subject.testFixture.ts';
import { podcast } from './multicam.testFixture.ts';

const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `c${n++}_`, actor: 'test', allowInternal });
const all = (d: ProjectDocument) => Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
const clipOf = <C = MediaClip>(d: ProjectDocument, id: string) => findClip(d, id)!.clip as C;
const SUBJECT: Subject = { source: 'shape', shape: 'ellipse', x: 0.1, y: 0, width: 0.3, height: 0.4, motionTrackId: null, feather: 0.002 };
/** behindSetup with a subject on the video picture (following its point track) and on the still, and the title behind. */
function marked() {
  const s = behindSetup();
  const r = tx(s.doc, [
    { op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...SUBJECT, motionTrackId: s.mtA } } },
    { op: 'set_clip_subject', args: { clipId: s.stillClip, subject: SUBJECT } },
    { op: 'set_clip_behind', args: { clipIds: [s.title], behind: true } },
  ]);
  return { ...s, doc: r.doc };
}
const subjects = (d: ProjectDocument) => all(d).filter((c) => c.type === 'media' && c.subject).length;
const behinds = (d: ProjectDocument) => all(d).filter((c) => (c.type === 'text' || c.type === 'drawn') && c.behind).length;
const checked = new Set<string>();
const site = (name: string) => { const row = BEHIND_COPY_SITES.find((r) => r.site === name); if (!row) throw new Error(`no row ${name}`); checked.add(name); return row; };

describe('every copier decides subject and behind (BEHIND_COPY_SITES)', () => {
  it('split_clip: both halves keep both', () => {
    const row = site('split_clip');
    const s = marked();
    const r = tx(s.doc, [{ op: 'split_clip', args: { clipId: s.pic, at: f(30) } }, { op: 'split_clip', args: { clipId: s.title, at: f(30) } }]);
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    expect([subjects(r.doc), behinds(r.doc)]).toEqual([3, 2]);
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('trim_clip / slip / speed / reverse / freeze: the same clip keeps both', () => {
    const row = site('trim_clip / slip / speed / reverse / freeze');
    const s = marked();
    const r = tx(s.doc, [{ op: 'trim_clip', args: { clipId: s.pic, edge: 'end', to: f(90) } }, { op: 'trim_clip', args: { clipId: s.title, edge: 'end', to: f(40) } }, { op: 'set_clip_speed', args: { clipId: s.pic, speed: 2 } }]);
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    expect([clipOf(r.doc, s.pic).subject, clipOf<TextClip>(r.doc, s.title).behind]).toEqual([clipOf(s.doc, s.pic).subject, true]);
    // freeze_frame (audit 2026-12-02): the held picture is a NEW clip of the same file and frame; it carries the subject as it carries
    // the mask, the privacy regions and the follow, so a title behind the subject stays behind it through the hold
    const fz = tx(s.doc, [{ op: 'freeze_frame', args: { clipId: s.pic, at: f(30), duration: f(15) } }]);
    const held = fz.results[0]!.output!.freezeClipId as string;
    expect(clipOf(fz.doc, held).subject).toEqual(clipOf(s.doc, s.pic).subject);
    expect(validateProject(fz.doc)).toEqual([]);
  });
  it('duplicate_clips (copy and paste): the copies keep both', () => {
    const row = site('duplicate_clips (copy and paste)');
    const s = marked();
    const r = tx(s.doc, [{ op: 'duplicate_clips', args: { clipIds: [s.pic, s.title], at: f(150) } }]);
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    expect([subjects(r.doc), behinds(r.doc)]).toEqual([3, 2]);
  });
  it('paste_attributes: no group carries either', () => {
    const row = site('paste_attributes');
    const s = marked();
    const r1 = tx(s.doc, [{ op: 'add_text', args: { text: 'שני', start: f(70), duration: f(30) } }]);
    const other = r1.results[0]!.output!.clipId as string;
    const groups = ['transform', 'animation', 'effects', 'titleStyle'];
    const r = (() => { try { return tx(r1.doc, [{ op: 'paste_attributes', args: { fromClipId: s.title, toClipIds: [other], groups } }]); } catch (e) { if (e instanceof OpError) return { doc: r1.doc }; throw e; } })();
    const pics = (() => { try { return tx(r1.doc, [{ op: 'paste_attributes', args: { fromClipId: s.pic, toClipIds: [s.picB], groups: ['colour', 'effects', 'transform', 'animation'] } }]); } catch (e) { if (e instanceof OpError) return { doc: r1.doc }; throw e; } })();
    expect([row.subject, row.behind]).toEqual(['dropped', 'dropped']);
    expect(clipOf<TextClip>(r.doc, other).behind).toBeUndefined();
    expect(clipOf(pics.doc, s.picB).subject).toBeUndefined();
  });
  it('replace_clip_asset: the subject is cleared (a still given a derived copy of itself), behind is untouched', () => {
    const row = site('replace_clip_asset');
    const s = marked();
    const still = s.doc.assets[s.S]!;
    const copy = { ...still, id: undefined, name: 'p-upscaled.png', contentHash: `sha256:${'9'.repeat(64)}`, provenance: { origin: 'derived' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test', derived: { jobId: 'job_fixture', capabilityId: 'comfy.image.upscale', capabilityVersion: '0.1.0', graphDigest: `sha256:${'a'.repeat(64)}`, params: {}, sourceAssetIds: [s.S], outputName: 'image', outputRole: 'primary', encoding: 'display', provider: { id: 'fixture' }, logicDigest: `sha256:${'a'.repeat(64)}` } } };
    delete (copy as Record<string, unknown>).id;
    const imp = tx(s.doc, [{ op: 'import_asset', args: { asset: copy } }], true);
    const r = tx(imp.doc, [{ op: 'replace_clip_asset', args: { clipId: s.stillClip, assetId: imp.results[0]!.output!.assetId as string } }]);
    expect([row.subject, row.behind]).toEqual(['cleared', 'carried']);
    expect(clipOf(r.doc, s.stillClip).subject).toBeUndefined();
    expect(clipOf<TextClip>(r.doc, s.title).behind).toBe(true);
  });
  it('replace_clip_media: another file clears the subject', () => {
    const row = site('replace_clip_media');
    const s = marked();
    const r = tx(s.doc, [{ op: 'replace_clip_media', args: { clipId: s.pic, assetId: s.B } }]);
    expect([row.subject, row.behind]).toEqual(['cleared', 'carried']);
    expect(clipOf(r.doc, s.pic).subject).toBeUndefined();
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('multicam switch (apply_take / cut points): a segment switched to another angle\'s file loses its subject', () => {
    const row = site('multicam switch (apply_take / cut points)');
    const p = podcast();
    const placed = tx(p.doc, [{ op: 'place_multicam', args: { groupId: p.groupId, at: T.ZERO, angleId: p.camA, range: { from: T.rt(10, 1), to: T.rt(40, 1) } } }]);
    const seg = all(placed.doc).find((c) => c.type === 'media' && c.multicam)!.id;
    // set_clip_subject refuses a multicam segment; the clearing is the switch's own rule, so the subject is planted by hand
    const planted = structuredClone(placed.doc);
    clipOf(planted, seg).subject = SUBJECT;
    expect(validateProject(planted)).toEqual([]);
    const r = tx(planted, [{ op: 'switch_angles', args: { groupId: p.groupId, cuts: [{ at: f(0), angleId: p.camB }] } }]);
    expect([row.subject, row.behind]).toEqual(['cleared', 'carried']);
    expect(all(r.doc).filter((c) => c.type === 'media' && c.subject)).toEqual([]);
  });
  it('remove_motion_track: refused while a subject follows it (the hint names set_clip_subject); unbind removes that subject', () => {
    const row = site('remove_motion_track unbind');
    const s = marked();
    const e = (() => { try { tx(s.doc, [{ op: 'remove_motion_track', args: { motionTrackId: s.mtA } }]); } catch (x) { return x as OpError; } return null; })();
    expect([e?.code, e?.details.subject, /set_clip_subject subject=null/.test(e?.hint ?? '')]).toEqual(['incompatible', [s.pic], true]);
    const r = tx(s.doc, [{ op: 'remove_motion_track', args: { motionTrackId: s.mtA, unbind: true } }]);
    expect([row.subject, row.behind]).toEqual(['cleared', 'carried']);
    expect(clipOf(r.doc, s.pic).subject).toBeUndefined();
    expect(clipOf(r.doc, s.stillClip).subject).toEqual(SUBJECT); // a fixed subject is not the track's
    expect(r.results[0]!.output!.detachedClipIds).toEqual([s.pic]);
  });
  it('apply_template (templates and packs) and the planners: their steps cannot make either; a regenerated clip with one counts as edited by hand', () => {
    const rows = [site('apply_template (templates and packs)'), site('family film, story, growing-up planners and the beat montage'), site('shorts (shortsPlan)')];
    for (const row of rows) expect([row.subject, row.behind]).toEqual(['not-made', 'not-made']);
    const s = marked();
    // the steps of every planner and template are add_clip / add_text / add_track …: none takes the fields
    expect(getOp('add_clip')!.args.safeParse({ assetId: s.A, start: f(0), subject: SUBJECT }).success).toBe(false);
    expect(getOp('add_text')!.args.safeParse({ text: 'x', start: f(0), duration: f(10), behind: true }).success).toBe(false);
    // the fingerprint a run records hashes the whole clip, so marking or un-marking is a hand edit there (ops.ts:1869)
    const fresh = behindSetup();
    const plain = clipOf(fresh.doc, fresh.pic);
    expect(fingerprint({ ...plain, subject: SUBJECT })).not.toBe(fingerprint(plain));
    const title = clipOf<TextClip>(fresh.doc, fresh.title);
    expect(fingerprint({ ...title, behind: true })).not.toBe(fingerprint(title));
  });
  it('own template: listed as not kept (sibling track owntemplate decides it through its key classification)', () => {
    const row = site('own template (save the film as a template, sibling track owntemplate)');
    expect([row.subject, row.behind]).toEqual(['dropped', 'dropped']);
    expect(BEHIND_CLIP_FIELDS).toEqual({ media: ['subject'], text: ['behind'], drawn: ['behind'] });
  });
  it('own template: its whitelist key classification lists subject (media) and behind (text) as NOT KEPT, and a drawn clip is not kept at all', () => {
    expect(OWN_MEDIA_CLIP_KEYS.subject).toEqual(expect.objectContaining({ notKept: 'subject' }));
    expect(OWN_TEXT_CLIP_KEYS.behind).toEqual(expect.objectContaining({ notKept: 'behind' }));
    expect(OWN_CLIP_TYPES.drawn).toEqual(expect.objectContaining({ notKept: 'drawn' }));
  });
  it('a made, engine or generated file replacing a clip clears its subject (through replace_clip_media)', () => {
    const row = site('a made, engine or generated file replacing a clip (apply_generation, apply_engine_result, apply_made_clip)');
    const s = marked();
    const sha = `sha256:${'9'.repeat(64)}`;
    const generation = { v: 1, jobId: 'job_g', service: 'gemini', model: 'gemini-3.1-flash-image', task: 'image', prompt: 'x', params: { size: '2048x2048' }, sent: [], candidate: { index: 1, of: 2 },
      cost: { estimatedCents: 12, actualCents: null, basis: 'price-table' }, watermark: 'synthid', terms: ['gemini.synthid'], providerRequestId: null, wireStatus: 'documented-unverified',
      requestedAt: '2026-12-02T00:00:00Z', finishedAt: '2026-12-02T00:00:09Z', sha256: sha };
    const asset = { kind: 'image', name: 'gen.png', contentHash: sha, byteSize: 1, container: 'png', mimeType: 'image/png', duration: f(0), image: { width: 2048, height: 2048, codec: 'png', hasAlpha: false },
      provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:10Z', importedBy: 'user:local', generation } };
    const r = tx(s.doc, [{ op: 'apply_generation', args: { asset, replaceClipId: s.stillClip } }], true);
    expect([row.subject, row.behind]).toEqual(['cleared', 'carried']);
    expect(clipOf(r.doc, s.stillClip).subject).toBeUndefined();
    expect(clipOf<TextClip>(r.doc, s.title).behind).toBe(true);
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('new clips of recordings, timeline import, sources and lessons: none carries either field; a lesson never replays the two ops', () => {
    const row = site('new clips of recordings, timeline import, sources and lessons (place_recording, apply_timeline_import, use_source_item, apply_lesson)');
    expect([row.subject, row.behind]).toEqual(['not-made', 'not-made']);
    expect([LEARN.set_clip_subject?.learn, LEARN.set_clip_behind?.learn]).toEqual(['no', 'no']);
  });
  it('variants and audience versions: the projection keeps both', () => {
    const row = site('variants and audience versions (projectVariant)');
    const s = marked();
    // an audience version is a variant projected the same way (schema.ts:579-590); until its projection is merged (wave 8 audiences)
    // the op refuses, and only the format is checked here
    const r = tx(s.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }, ...(AUDIENCE_PROJECTION_BUILT ? [{ op: 'add_audience_version', args: { profile: 'calm' } }] : [])]);
    expect(Object.keys(r.doc.variants ?? {}).length).toBe(AUDIENCE_PROJECTION_BUILT ? 2 : 1);
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    for (const v of Object.keys(r.doc.variants ?? {})) {
      const pv = projectVariant(r.doc, v);
      expect([v, subjects(pv), behinds(pv)]).toEqual([v, 2, 1]);
      expect(validateProject(pv)).toEqual([]);
    }
  });
  it('versions: restore takes the clips whole and brings back a followed motion track deleted since; «מה השתנה» names the change', () => {
    const row = site('versions (composeRestore) and «מה השתנה» (describeDiff)');
    const s = marked();
    const now = tx(s.doc, [{ op: 'remove_motion_track', args: { motionTrackId: s.mtA, unbind: true } }, { op: 'set_clip_behind', args: { clipIds: [s.title], behind: false } }]).doc;
    const restored = composeRestore(now, s.doc);
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    expect(clipOf(restored, s.pic).subject?.motionTrackId).toBe(s.mtA);
    expect(restored.motionTracks[s.mtA]).toBeDefined();
    expect(clipOf<TextClip>(restored, s.title).behind).toBe(true);
    expect(validateProject(restored)).toEqual([]);
    expect(describeDiff(now, s.doc).rows.length).toBeGreaterThan(0);
  });
  it('export to another editor: the subject is noted as not carried; the title is not written', () => {
    const row = site('export to another editor (interchange toInterchange)');
    const s = marked();
    const { notes } = toInterchange(s.doc);
    expect([row.subject, row.behind]).toEqual(['dropped', 'dropped']);
    expect(JSON.stringify(notes.filter((n) => n.code === 'ix_clip_extra_dropped'))).toContain('subject');
    expect(notes.some((n) => n.code === 'ix_title_dropped')).toBe(true);
  });
  it('archives and backups: the document travels whole (schema round trip)', () => {
    const row = site('archives and backups');
    const s = marked();
    expect([row.subject, row.behind]).toEqual(['carried', 'carried']);
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(s.doc)))).toEqual(s.doc);
  });
  it('every row of BEHIND_COPY_SITES has a check above', () => {
    expect(BEHIND_COPY_SITES.map((r) => r.site).filter((x) => !checked.has(x))).toEqual([]);
  });
});

describe('a picture deleted or moved out from under the title: nothing is fixed up', () => {
  it('the title keeps behind and stays valid; the picture is simply not under it (the engine shows it in front, preflight says so)', () => {
    const s = marked();
    const del = tx(s.doc, [{ op: 'delete_clip', args: { clipId: s.pic } }]);
    expect(clipOf<TextClip>(del.doc, s.title).behind).toBe(true);
    expect(validateProject(del.doc)).toEqual([]);
    const moved = tx(s.doc, [{ op: 'move_clip', args: { clipId: s.pic, start: f(150) } }]);
    expect(clipOf<TextClip>(moved.doc, s.title).behind).toBe(true);
    expect(clipOf(moved.doc, s.pic).subject).toBeDefined();
  });
  // the engine and preflight halves of this rule are todos of W1 (engine behindGraph.test.ts, server preflight.behind.test.ts)
});
