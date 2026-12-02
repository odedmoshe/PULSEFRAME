/**
 * «הצעות סאונד» × «גרסה לכל קהל» (wave 8 sounddesign, verify C7, lead pre-pass): in a CALM version, a sound of a sounddesign run whose
 * cue kind is transition-* and whose anchor transition the calm rules soften to a dissolve gets gain 0, listed as a change row
 * `transition_sound` with its frames, keepable (`keep: ['transition_sound']` on the sound clip). A sound whose anchor transition is not
 * softened (push: stir none) or is kept as in the master, titles, pops and chimes are unchanged; grandparents is unchanged.
 * The run is written by hand here (the op body is W1's), in the shape SoundDesignRunParamsSchema fixes.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, audienceChanges, createProject, KEEPABLE, projectVariant, SoundDesignRunParamsSchema, validateProject, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const HASH = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
const PROV = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };

function film() {
  let doc = createProject({ id: 'prj_sda', name: 'SDA', width: 640, height: 360, frameRate: R });
  doc.assets.ast_v = { id: 'ast_v', kind: 'video', name: 'v.mp4', contentHash: HASH(1), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(20, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 600 }, provenance: PROV } as never;
  doc.assets.ast_w = { id: 'ast_w', kind: 'audio', name: 'Short whoosh.wav', contentHash: HASH(2), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(3, 10), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', procedural: { id: 'sfx.whoosh-short', version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } } as never;
  doc.assets.ast_t = { id: 'ast_t', kind: 'audio', name: 'Thud.wav', contentHash: HASH(3), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(4, 10), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', procedural: { id: 'sfx.thud', version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } } as never;
  let n = 0;
  const step = (op: string, args: Record<string, unknown>) => { const r = applyTransaction(doc, [{ op, args }], { idSeed: `sda${n++}_`, actor: 'test' }); doc = r.doc; return r.results[0]!.output ?? {}; };
  const v1 = step('add_clip', { assetId: 'ast_v', start: f(0), duration: f(90), withLinkedAudio: false }).clipId as string;
  const v2 = step('add_clip', { assetId: 'ast_v', start: f(90), sourceIn: f(90), duration: f(90), withLinkedAudio: false }).clipId as string;
  const v3 = step('add_clip', { assetId: 'ast_v', start: f(180), sourceIn: f(180), duration: f(90), withLinkedAudio: false }).clipId as string;
  step('set_transition', { clipId: v2, type: 'whip-left', frames: 10 });
  step('set_transition', { clipId: v3, type: 'push-left', frames: 10 });
  const title = step('add_text', { text: 'שלום', start: f(0), duration: f(60) }).clipId as string;
  const fx = step('add_track', { kind: 'audio', name: 'אפקטים קוליים' }).trackId as string;
  const sWhip = step('add_clip', { assetId: 'ast_w', trackId: fx, start: f(90), withLinkedAudio: false }).clipId as string;
  const sPush = step('add_clip', { assetId: 'ast_w', trackId: fx, start: f(180), withLinkedAudio: false }).clipId as string;
  const sTitle = step('add_clip', { assetId: 'ast_t', trackId: fx, start: f(0), withLinkedAudio: false }).clipId as string;
  const rec = (clipId: string, kind: string, anchorClipId: string, at: number, sfxId: string) => ({ clipId, kind, anchorClipId, cueAt: f(at), start: f(at), sfxId });
  const params = SoundDesignRunParamsSchema.parse({ version: 1, sequenceId: doc.mainSequenceId, trackId: fx, cues: {
    [`transition-move:${v2}`]: rec(sWhip, 'transition-move', v2, 95, 'sfx.whoosh-short'),
    [`transition-move:${v3}`]: rec(sPush, 'transition-move', v3, 185, 'sfx.whoosh-short'),
    [`title:${title}`]: rec(sTitle, 'title', title, 0, 'sfx.thud'),
  } });
  doc = structuredClone(doc);
  doc.recipeRuns.rrn_sd = { id: 'rrn_sd', recipeId: 'sounddesign', params, createdIds: [sWhip, sPush, sTitle], fingerprints: {}, steps: [] };
  return { doc, v1, v2, v3, fx, sWhip, sPush, sTitle };
}
const addVersion = (doc: ProjectDocument, profile: 'calm' | 'grandparents') => { const r = applyTransaction(doc, [{ op: 'add_audience_version', args: { profile } }], { idSeed: `av${profile}_`, actor: 'user:local' }); return { doc: r.doc, id: r.results[0]!.output!.variantId as string }; };
const gainOf = (d: ProjectDocument, id: string) => (Object.values(d.sequences).flatMap((s) => s.tracks).flatMap((t) => t.clips).find((c) => c.id === id) as { gain: number }).gain;

describe('calm silences transition sounds whose transition it softens (C7)', () => {
  it('the film is valid', () => { expect(validateProject(film().doc)).toEqual([]); });
  it('calm: the whip sound gets gain 0 with a keepable change row; the push sound and the title thud are unchanged', () => {
    const fm = film();
    const { doc, id } = addVersion(fm.doc, 'calm');
    const p = projectVariant(doc, id);
    expect(gainOf(p, fm.sWhip)).toBe(0);
    expect(gainOf(p, fm.sPush)).toBe(gainOf(fm.doc, fm.sPush));
    expect(gainOf(p, fm.sTitle)).toBe(gainOf(fm.doc, fm.sTitle));
    const row = audienceChanges(doc, id, 1).changes.find((c) => c.rule === 'transition_sound');
    expect(row).toMatchObject({ clipId: fm.sWhip, trackId: fm.fx, keepable: true, kept: false, before: 1, after: 0, startFrame: 90 });
    expect(audienceChanges(doc, id, 1).changes.filter((c) => c.rule === 'transition_sound')).toHaveLength(1);
    expect(KEEPABLE.calm).toContain('transition_sound');
    expect(KEEPABLE.grandparents).not.toContain('transition_sound');
  });
  it('kept on the sound clip: not silenced, listed kept; set_audience_keep accepts transition_sound on that sound clip only', () => {
    const fm = film();
    const { doc, id } = addVersion(fm.doc, 'calm');
    const k = applyTransaction(doc, [{ op: 'set_audience_keep', args: { variantId: id, clipId: fm.sWhip, rule: 'transition_sound', keep: true } }], { idSeed: 'k_', actor: 'user:local' }).doc;
    expect(validateProject(k)).toEqual([]);
    expect(gainOf(projectVariant(k, id), fm.sWhip)).toBe(gainOf(fm.doc, fm.sWhip));
    expect(audienceChanges(k, id, 2).changes.find((c) => c.rule === 'transition_sound')).toMatchObject({ kept: true });
    // other rules still refuse a sound clip, and transition_sound refuses a picture clip
    expect(() => applyTransaction(doc, [{ op: 'set_audience_keep', args: { variantId: id, clipId: fm.sWhip, rule: 'effect', keep: true } }], { idSeed: 'k2_', actor: 'user:local' })).toThrow();
    expect(() => applyTransaction(doc, [{ op: 'set_audience_keep', args: { variantId: id, clipId: fm.v2, rule: 'transition_sound', keep: true } }], { idSeed: 'k3_', actor: 'user:local' })).toThrow();
  });
  it('the anchor transition kept as in the master: its sound is not silenced', () => {
    const fm = film();
    const { doc, id } = addVersion(fm.doc, 'calm');
    const k = applyTransaction(doc, [{ op: 'set_audience_keep', args: { variantId: id, clipId: fm.v2, rule: 'transition', keep: true } }], { idSeed: 'k4_', actor: 'user:local' }).doc;
    expect(gainOf(projectVariant(k, id), fm.sWhip)).toBe(gainOf(fm.doc, fm.sWhip));
    expect(audienceChanges(k, id, 2).changes.some((c) => c.rule === 'transition_sound')).toBe(false);
  });
  it('grandparents is unchanged for these sounds', () => {
    const fm = film();
    const { doc, id } = addVersion(fm.doc, 'grandparents');
    expect(gainOf(projectVariant(doc, id), fm.sWhip)).toBe(gainOf(fm.doc, fm.sWhip));
    expect(audienceChanges(doc, id, 1).changes.some((c) => c.rule === 'transition_sound')).toBe(false);
  });
});
