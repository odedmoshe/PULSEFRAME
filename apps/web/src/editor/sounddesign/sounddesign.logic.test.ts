/** The pure logic of the «הצעות סאונד» card. The plan and the sounds below are a LABELLED STAND-IN for the server (W2 builds the routes); the ghost is also built through the real op once it is built. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_SFX_IDS, applyTransaction, createProject, planSoundSuggestions, soundLevel, soundStart, type OpCall, type SoundDesignSoundRow, type SoundPlan, type SoundSuggestion } from '@pulseframe/core';
import {
  applyBody, againBody, buildGhost, ghostAsset, buildRows, emptyChoices, frameOf, isBad, LISTEN_MS, listenFrom, needsAnswer, noTranscriptLine, readNotHere, replaceChoices, stripVisible,
  tickedCount, timecodeOf, writeNotHere,
} from './sounddesign.logic.ts';
import { soundClips } from './sounddesign.selftest.ts';

const R30 = { num: 30, den: 1 };
const sug = (key: string, at: number, over: Partial<SoundSuggestion> = {}): SoundSuggestion => ({
  key, kind: 'transition-move', anchorClipId: `c_${key}`, cueAt: T.rt(at, 1), sfxId: 'sfx.whoosh-short', start: T.rt(at * 100 - 15, 100), gainDb: -3, default: 'on', reasons: [], alternatives: ['sfx.whoosh', 'sfx.whoosh-low'], ...over,
});
const plan = (s: SoundSuggestion[], over: Partial<SoundPlan> = {}): SoundPlan => ({
  sequenceId: 'seq_main', suggestions: s, removedByHand: [], kept: [], skipped: [], speechSources: [], speechLeftOut: [], trackId: null, runId: null, limiterMissing: true, method: 'rules-v1', ...over,
});
const snd = (sfxId: SoundDesignSoundRow['sfxId'], heard?: 'ok' | 'bad' | 'unheard', sha: string | null = `sha256:${'a'.repeat(64)}`): SoundDesignSoundRow => ({
  sfxId, name: { he: sfxId, en: sfxId }, seconds: T.rt(3, 10), peakDbfs: -6, contentSha256: sha, boothItemId: `sfx:${sfxId}`, ...(heard ? { recipe: 'r', heard } : {}),
});
const ALL = ['sfx.whoosh-short', 'sfx.whoosh', 'sfx.whoosh-low', 'sfx.shutter'] as const;
const sounds = (heard: 'ok' | 'bad' | 'unheard') => ALL.map((id) => snd(id, heard));

describe('time', () => {
  it('shows m:ss.ff, floors the frame once, and seeks at cueAt − 2 s (never below 0)', () => {
    expect(timecodeOf(T.rt(65, 1), R30)).toBe('1:05.00');
    expect(timecodeOf(T.rt(1, 3), R30)).toBe('0:00.10');
    expect(frameOf(T.rt(3, 2), R30)).toBe(45);
    expect(listenFrom(T.rt(5, 1), R30)).toBe(90);
    expect(listenFrom(T.rt(1, 1), R30)).toBe(0);
    expect(LISTEN_MS).toBe(4000);
  });
  it('a replaced sound starts at cueAt − its own peak, floored to the frame, clamped at 0', () => {
    expect(T.toSeconds(soundStart('sfx.whoosh-short', T.rt(5, 1), R30))).toBeCloseTo(4.8333, 3); // 5 − 0.15 → frame 145
    expect(soundStart('sfx.whoosh-low', T.rt(1, 10), R30)).toEqual(T.ZERO);
  });
});

describe('rows, ticks and the two modes', () => {
  const p = plan([sug('b', 9), sug('a', 3), sug('c', 6, { default: 'off', reasons: ['speech'] })]);
  it('are in time order and keep the plan defaults', () => {
    const rows = buildRows(p, sounds('ok'), 'open', emptyChoices(), new Set());
    expect(rows.map((r) => r.s.key)).toEqual(['a', 'c', 'b']);
    expect(rows.map((r) => r.ticked)).toEqual([true, false, true]);
    expect(rows[1]!.underSpeech).toBe(true);
    expect(tickedCount(rows)).toBe(2);
  });
  it('open mode: an unheard row is tickable and marked unheard; guarded mode: not tickable and never ticked', () => {
    const open = buildRows(p, sounds('unheard'), 'open', emptyChoices(), new Set());
    expect(open.every((r) => r.unheard && r.tickable)).toBe(true);
    expect(open[0]!.ticked).toBe(true);
    const guarded = buildRows(p, sounds('unheard'), 'guarded', { ...emptyChoices(), ticked: { a: true } }, new Set());
    expect(guarded.every((r) => r.unheard && !r.tickable && !r.ticked)).toBe(true);
    expect(buildRows(p, sounds('ok'), 'guarded', emptyChoices(), new Set()).every((r) => !r.unheard)).toBe(true);
  });
  it('a credential without booth answers: unheard comes from the row reasons', () => {
    const q = plan([sug('a', 3, { reasons: ['unheard'] })]);
    expect(buildRows(q, ALL.map((i) => snd(i)), 'open', emptyChoices(), new Set())[0]!.unheard).toBe(true);
  });
  it('«לא כאן» hides a row; a replacement uses the replaced sound for the heard state', () => {
    expect(buildRows(p, sounds('ok'), 'open', emptyChoices(), new Set(['a'])).map((r) => r.s.key)).toEqual(['c', 'b']);
    const ss = [snd('sfx.whoosh-short', 'ok'), snd('sfx.whoosh', 'unheard')];
    const r = buildRows(plan([sug('a', 3)]), ss, 'guarded', { ...emptyChoices(), replace: { a: 'sfx.whoosh' } }, new Set())[0]!;
    expect(r.sfxId).toBe('sfx.whoosh');
    expect(r.unheard && !r.tickable).toBe(true);
  });
  it('the strip shows while any sound is not ok; alternatives are the explicit list; answer / bad helpers', () => {
    expect(stripVisible(sounds('ok'))).toBe(false);
    expect(stripVisible([snd('sfx.thud', 'ok'), snd('sfx.pop', 'unheard')])).toBe(true);
    expect(replaceChoices(sug('a', 1))).toEqual(['sfx.whoosh-short', 'sfx.whoosh', 'sfx.whoosh-low']);
    expect(needsAnswer('sfx.whoosh', [snd('sfx.whoosh', 'unheard')])).toBe(true);
    expect(isBad('sfx.whoosh', [snd('sfx.whoosh', 'bad')])).toBe(true);
    expect(noTranscriptLine(plan([sug('a', 1)]))).toBe(true);
    expect(noTranscriptLine(plan([sug('a', 1)], { speechSources: ['t'] }))).toBe(false);
  });
});

describe('the bodies', () => {
  const p = plan([sug('a', 3), sug('b', 6), sug('c', 9, { default: 'off' })]);
  it('apply: ticked keys, only the replacements and −6 steps that differ, the revision, the sequence', () => {
    const rows = buildRows(p, sounds('ok'), 'open', { ticked: {}, replace: { a: 'sfx.whoosh', c: 'sfx.whoosh' }, level: { b: -6, a: 0 } }, new Set());
    expect(applyBody(p, 7, rows, 'seq_2')).toEqual({ expectedRevision: 7, sequenceId: 'seq_2', keys: ['a', 'b'], replace: { a: 'sfx.whoosh' }, levelStep: { b: -6 } });
    expect(applyBody(p, 7, rows, undefined)).not.toHaveProperty('sequenceId');
  });
  it('«הציעו שוב» sends again: true with that key alone', () => {
    expect(againBody(4, 'k', undefined)).toEqual({ expectedRevision: 4, keys: ['k'], again: true });
  });
});

describe('«לא כאן» is a per-viewer convenience that never throws without storage', () => {
  it('reads empty and writes silently when localStorage is missing', () => {
    expect(readNotHere('p', 's').size).toBe(0);
    expect(() => writeNotHere('p', 's', new Set(['a']))).not.toThrow();
  });
});

describe('the ghost for listening in place', () => {
  const doc = createProject({ id: 'prj_sd', name: 'SD', width: 640, height: 360 });
  const p = plan([sug('a', 3)], { sequenceId: doc.mainSequenceId });
  const row = () => buildRows(p, sounds('ok'), 'open', emptyChoices(), new Set())[0]!;
  it('(stand-in apply) builds one internal op with the asset from the sounds route, the run track to create, the planned start and the capped gain', () => {
    const seen: OpCall[][] = [];
    const g = buildGhost(doc, p, row(), sounds('ok'), 'he', (d, ops) => { seen.push(ops); return d; });
    expect(g.ok).toBe(true);
    const a = seen[0]![0]!.args as { assets: { sfxId: string; asset: { contentHash: string; provenance: { procedural: { id: string } } } }[]; track: unknown; placements: { start: unknown; gain: number }[]; duck: unknown };
    expect(seen[0]![0]!.op).toBe('apply_sound_suggestions');
    expect(a.assets[0]!.asset.contentHash).toBe(`sha256:${'a'.repeat(64)}`);
    expect(a.assets[0]!.asset.provenance.procedural.id).toBe('sfx.whoosh-short');
    expect(a.track).toEqual({ create: true, name: 'אפקטים קוליים' });
    expect(a.duck).toBeNull();
    expect(a.placements[0]!.start).toEqual(T.rt(285, 100));
    expect(a.placements[0]!.gain).toBeGreaterThan(0);
  });
  it('a replaced sound is placed at its own start', () => {
    const r = { ...row(), sfxId: 'sfx.whoosh-low' as const };
    const seen: OpCall[][] = [];
    buildGhost(doc, p, r, sounds('ok'), 'en', (d, ops) => { seen.push(ops); return d; });
    const a = seen[0]![0]!.args as { placements: { start: unknown; sfxId: string }[]; track: { name: string } };
    expect(a.placements[0]!.sfxId).toBe('sfx.whoosh-low');
    expect(a.placements[0]!.start).toEqual(soundStart('sfx.whoosh-low', T.rt(3, 1), R30));
    expect(a.track.name).toBe('Sound effects');
  });
  it('says so, never builds a ghost, when the server could not make the sound or the op refuses', () => {
    expect(buildGhost(doc, p, row(), [snd('sfx.whoosh-short', 'ok', null)], 'he', (d) => d)).toEqual({ ok: false, why: 'noSound' });
    const g = buildGhost(doc, p, row(), sounds('ok'), 'he', () => { throw new Error('nope'); });
    expect(g).toEqual({ ok: false, why: 'apply', detail: 'nope' });
  });
  it.runIf(SOUND_DESIGN_OPS_BUILT)('(real op) places the sound as a clip of the ghost, the committed document untouched', () => {
    const before = JSON.stringify(doc);
    const g = buildGhost(doc, p, row(), sounds('ok'), 'he');
    // the plan's anchor clip does not exist in this bare project: the op refuses and the card says so instead of fabricating a ghost
    expect(g.ok === false || Object.keys(g.doc.assets).length > 0).toBe(true);
    expect(JSON.stringify(doc)).toBe(before);
  });  it.runIf(SOUND_DESIGN_OPS_BUILT)('(real op, real anchor) the ghost places what a committed apply of the same row places: same bytes, start sample and gain (ids differ, C11)', () => {
    let d = createProject({ id: 'prj_sdg', name: 'SDG', width: 640, height: 360 });
    d = applyTransaction(d, [{ op: 'add_text', args: { text: 'title', start: T.rt(3, 1), duration: T.rt(1, 1) } }], { idSeed: 'g0_', actor: 'test' }).doc;
    const real = planSoundSuggestions(d, { heard: Object.fromEntries(SOUND_DESIGN_SFX_IDS.map((id) => [id, 'ok'])), peaks: {}, unheardAllowed: false, ownerView: true });
    expect(real.suggestions).toHaveLength(1);
    const s0 = real.suggestions[0]!;
    const rows = [snd(s0.sfxId, 'ok')];
    const r = buildRows(real, rows, 'open', emptyChoices(), new Set())[0]!;
    const before = JSON.stringify(d);
    const g = buildGhost(d, real, r, rows, 'he');
    expect(g.ok, JSON.stringify(g)).toBe(true);
    expect(JSON.stringify(d)).toBe(before);
    // the committed apply as the server would send it for this row (another id seed)
    const committed = applyTransaction(d, [{ op: 'apply_sound_suggestions', args: {
      sequenceId: real.sequenceId, assets: [{ sfxId: s0.sfxId, asset: ghostAsset(rows[0]!)!, peakDbfs: -6 }], track: { create: true, name: 'אפקטים קוליים' }, duck: null,
      placements: [{ key: s0.key, kind: s0.kind, anchorClipId: s0.anchorClipId, cueAt: s0.cueAt, sfxId: s0.sfxId, start: s0.start, gain: soundLevel(s0.sfxId, -6).gain }], steps: ['x'],
    } }], { idSeed: 'commit_', actor: 'user:local', allowInternal: true }).doc;
    const ghostFacts = soundClips((g as { doc: typeof d }).doc);
    expect(ghostFacts).toHaveLength(1);
    expect(ghostFacts).toEqual(soundClips(committed));
    expect(ghostFacts[0]!.at).toBe(Math.round(T.toSeconds(s0.start) * 48000));
  });
});
