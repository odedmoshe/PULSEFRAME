/**
 * «הצעות סאונד» × the calm audience version, end to end on the real parts (verify C7; the integration's step 3 without a browser):
 * the real planner's plan of a film with a whip and a push, applied through the real apply_sound_suggestions op, then a calm version
 * (add_audience_version). The document the export renders for that version (export.ts variantDoc) gives the whip's sound gain 0 in the
 * engine's audio plan — the plan the export mixes — and lists ONE transition_sound change row; «להשאיר כמו במקור» (set_audience_keep)
 * brings it back. The push sound (push stays a push in calm) and the title sound are unchanged. Asset records are LABELLED synthetic.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, audienceChanges, createProject, planSoundSuggestions, SOUND_DESIGN_SFX_IDS, soundLevel, type ProjectDocument, type SoundDesignSfxId } from '@pulseframe/core';
import { audioPlan } from '@pulseframe/engine';
import { variantDoc } from './export.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const HASH = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
const sfxAsset = (sfxId: SoundDesignSfxId, i: number) => ({
  kind: 'audio' as const, name: `${sfxId}.wav`, contentHash: HASH(0xbeef00 + i), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(3, 2),
  audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' },
  provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id: sfxId, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } },
});

function film() {
  let doc: ProjectDocument = createProject({ id: 'prj_sdc', name: 'SDC', width: 640, height: 360, frameRate: R });
  doc.assets.ast_v = { id: 'ast_v', kind: 'video', name: 'v.mp4', contentHash: HASH(1), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(40, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 1200 }, provenance: { origin: 'fixture', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' } } as never;
  let n = 0;
  const step = (op: string, args: Record<string, unknown>) => { const r = applyTransaction(doc, [{ op, args }], { idSeed: `c${n++}_`, actor: 'test' }); doc = r.doc; return r.results[0]!.output ?? {}; };
  const v = [0, 1, 2, 3].map((i) => step('add_clip', { assetId: 'ast_v', start: f(300 * i), sourceIn: f(300 * i), duration: f(300), withLinkedAudio: false }).clipId as string);
  step('set_transition', { clipId: v[1], type: 'whip-left', frames: 10 });
  step('set_transition', { clipId: v[2], type: 'push-left', frames: 10 });
  step('add_text', { text: 'שלום', start: f(30), duration: f(60) });
  return { doc, whipAnchor: v[1]!, pushAnchor: v[2]! };
}

describe('calm version: a whip sound placed by sound suggestions is silent in what the export mixes, and kept on demand (C7)', () => {
  it('real planner + real op + add_audience_version calm + variantDoc + engine audioPlan', () => {
    const fm = film();
    const plan = planSoundSuggestions(fm.doc, { heard: Object.fromEntries(SOUND_DESIGN_SFX_IDS.map((id) => [id, 'ok'])), peaks: {}, unheardAllowed: false, ownerView: true });
    const whip = plan.suggestions.find((s) => s.anchorClipId === fm.whipAnchor)!;
    const push = plan.suggestions.find((s) => s.anchorClipId === fm.pushAnchor)!;
    expect(whip?.kind).toBe('transition-move');
    expect(push?.kind).toBe('transition-move');
    const used = [...new Set(plan.suggestions.map((s) => s.sfxId))];
    const applied = applyTransaction(fm.doc, [{ op: 'apply_sound_suggestions', args: {
      sequenceId: plan.sequenceId, assets: used.map((id, i) => ({ sfxId: id, asset: sfxAsset(id, i), peakDbfs: -6 })), track: { create: true, name: 'אפקטים קוליים' }, duck: null,
      placements: plan.suggestions.map((s) => ({ key: s.key, kind: s.kind, anchorClipId: s.anchorClipId, cueAt: s.cueAt, sfxId: s.sfxId, start: s.start, gain: soundLevel(s.sfxId, -6).gain })), steps: ['test'],
    } }], { idSeed: 'sd_', actor: 'user:local', allowInternal: true });
    const clipIds = (applied.results[0]!.output as { clipIds: Record<string, string> }).clipIds;
    const v = applyTransaction(applied.doc, [{ op: 'add_audience_version', args: { profile: 'calm' } }], { idSeed: 'av_', actor: 'user:local' });
    const id = v.results[0]!.output!.variantId as string;
    const mixGain = (d: ProjectDocument, clipId: string) => {
      const src = Object.values(d.sequences).flatMap((s) => s.tracks).flatMap((t) => t.clips).find((c) => c.id === clipId) as { assetId: string; start: T.RationalTime };
      const at = Math.round(T.toSeconds(src.start) * 48000);
      const row = audioPlan(d, d.mainSequenceId).clips.find((c) => c.assetId === src.assetId && Math.abs(c.at - at) <= 1);
      return row ? row.gain : 0; // a clip at gain 0 may be left out of the plan entirely: silent either way
    };
    const master = variantDoc(v.doc), calm = variantDoc(v.doc, id);
    expect(mixGain(master, clipIds[whip.key]!)).toBeGreaterThan(0);
    expect(mixGain(calm, clipIds[whip.key]!)).toBe(0);
    expect(mixGain(calm, clipIds[push.key]!)).toBe(mixGain(master, clipIds[push.key]!));
    for (const s of plan.suggestions.filter((x) => x.kind === 'title')) expect(mixGain(calm, clipIds[s.key]!)).toBe(mixGain(master, clipIds[s.key]!));
    const rows = audienceChanges(v.doc, id, 1).changes.filter((c) => c.rule === 'transition_sound');
    expect(rows).toEqual([expect.objectContaining({ clipId: clipIds[whip.key], keepable: true, kept: false, after: 0 })]);
    // «להשאיר כמו במקור» on that sound clip: heard again in the calm version's mix
    const k = applyTransaction(v.doc, [{ op: 'set_audience_keep', args: { variantId: id, clipId: clipIds[whip.key], rule: 'transition_sound', keep: true } }], { idSeed: 'k_', actor: 'user:local' }).doc;
    expect(mixGain(variantDoc(k, id), clipIds[whip.key]!)).toBe(mixGain(master, clipIds[whip.key]!));
  });
});
