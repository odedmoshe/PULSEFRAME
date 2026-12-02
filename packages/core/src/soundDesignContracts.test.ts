/**
 * Lead contracts of «הצעות סאונד» (wave 8 sounddesign): the exhaustive transition table (verify C8 — fails when a transition is added
 * without a class), the cue kinds and the ten sounds, the explicit alternatives (C4), the level rule (C6), the run record (C10), the
 * op's registration (internal, refusing not-built until W1), and W1's todo list named after the plan's checks.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, assistantOps, createProject, CUE_ALTERNATIVES, CUE_KINDS, CUE_PRIORITY, cueKey, getOp, isShortTransition, OpError, SOUND_DESIGN_LIMITS, SOUND_DESIGN_OP,
  SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_PLAN_BUILT, SOUND_DESIGN_REFUSALS, SOUND_DESIGN_SFX_IDS, SOUND_DESIGN_SOUNDS, SOUND_FOR_CUE, SOUND_FOR_TRANSITION, soundDesignRunOf,
  SoundDesignNotBuilt, soundForTransition, soundGainCap, soundLevel, planSoundSuggestions, TRANSITIONS, transitionIdsForSound,
} from './index.ts';

describe('the transition table (C8)', () => {
  it('classifies exactly the registry, with move only for push, zoom, cross-zoom, whip and spin and flash only for the flash', () => {
    expect(Object.keys(SOUND_FOR_TRANSITION).sort()).toEqual(transitionIdsForSound().sort());
    const move = TRANSITIONS.filter((t) => SOUND_FOR_TRANSITION[t.id] === 'move').map((t) => t.kernel);
    expect([...new Set(move)].sort()).toEqual(['cross-zoom', 'push', 'spin', 'whip', 'zoom']);
    expect(Object.entries(SOUND_FOR_TRANSITION).filter(([, v]) => v === 'flash').map(([k]) => k)).toEqual(['flash']);
    for (const id of ['glitch-cut', 'punch-in', 'punch-out', 'slices-h', 'slices-v', 'dissolve', 'dip-black']) expect(soundForTransition(id), id).toBe('none');
    expect(soundForTransition('not-a-transition')).toBe('none');
  });
  it('"short" is exact integer arithmetic: at most half a second (2·frames·den ≤ num)', () => {
    expect(isShortTransition(15, { num: 30, den: 1 })).toBe(true);
    expect(isShortTransition(16, { num: 30, den: 1 })).toBe(false);
    expect(isShortTransition(14, { num: 30000, den: 1001 })).toBe(true); // 14 / 29.97 = 0.467 s
    expect(isShortTransition(15, { num: 30000, den: 1001 })).toBe(false); // 0.5005 s
    expect(isShortTransition(12, { num: 24000, den: 1001 })).toBe(false); // 0.5005 s
  });
});

describe('cue kinds, the ten sounds, alternatives (C4)', () => {
  it('seven kinds (no ramps), each with a priority, a default sound and an explicit alternatives list holding its defaults', () => {
    expect(CUE_KINDS).toHaveLength(7);
    for (const k of CUE_KINDS) {
      expect(CUE_PRIORITY[k], k).toBeGreaterThan(0);
      for (const s of SOUND_FOR_CUE[k]) expect(CUE_ALTERNATIVES[k], k).toContain(s);
    }
    expect(new Set(Object.values(CUE_PRIORITY)).size).toBe(7);
    expect(CUE_ALTERNATIVES.freeze).not.toContain('sfx.pop'); // C4: never "same category" (shutter and pop are both ui)
  });
  it('ten distinct sounds, peak inside each sound, every alternative one of the ten', () => {
    expect(new Set(SOUND_DESIGN_SFX_IDS).size).toBe(10);
    for (const s of SOUND_DESIGN_SOUNDS) expect(T.cmp(s.peakAt, s.seconds) <= 0 && !T.isNegative(s.peakAt), s.id).toBe(true);
    for (const list of Object.values(CUE_ALTERNATIVES)) for (const id of list) expect(SOUND_DESIGN_SFX_IDS).toContain(id);
  });
  it('keys: kind:anchor, reveal with the section index', () => {
    expect(cueKey('title', 'clp_a')).toBe('title:clp_a');
    expect(cueKey('reveal', 'clp_m', 2)).toBe('reveal:clp_m@2');
  });
});

describe('levels (C6)', () => {
  it('gainDb = min(0, L − P, ceiling − P) + step; linear rounded to 4 decimals, never above the cap; never raises', () => {
    expect(soundLevel('sfx.whoosh', -3)).toEqual({ gainDb: -11, gain: 0.2818 });
    expect(soundLevel('sfx.chime', -20)).toEqual({ gainDb: 0, gain: 1 }); // quieter than its rule level: left as it is
    expect(soundLevel('sfx.thud', -1, -6)).toEqual({ gainDb: -17, gain: 0.1413 });
    expect(soundLevel('sfx.pop', null)).toEqual({ gainDb: 0, gain: 1 });
    expect(soundGainCap(-1)).toBe(0.3548); // 10^(−9/20) floored
    expect(soundGainCap(-20)).toBe(1);
    for (const s of SOUND_DESIGN_SOUNDS) for (const p of [-30, -12, -6, -0.1, 0]) {
      const { gain } = soundLevel(s.id, p);
      expect(gain, `${s.id} ${p}`).toBeLessThanOrEqual(soundGainCap(p));
      expect(20 * Math.log10(gain) + p, `${s.id} ${p}`).toBeLessThanOrEqual(SOUND_DESIGN_LIMITS.ceilingDbfs + 1e-9 + (p <= SOUND_DESIGN_LIMITS.ceilingDbfs ? 99 : 0));
    }
  });
});

describe('the run record (C10)', () => {
  it('soundDesignRunOf finds the one run of the sequence and ignores runs whose params do not parse', () => {
    const doc = createProject({ id: 'prj_sdc', name: 'SDC', width: 640, height: 360 });
    const params = { version: 1, sequenceId: doc.mainSequenceId, trackId: 'trk_fx', cues: { 'title:clp_t': { clipId: 'clp_s', kind: 'title', anchorClipId: 'clp_t', cueAt: T.rt(1, 1), start: T.rt(1, 1), sfxId: 'sfx.thud' } } };
    doc.recipeRuns.rrn_b = { id: 'rrn_b', recipeId: 'sounddesign', params, createdIds: [], fingerprints: {}, steps: [] };
    doc.recipeRuns.rrn_a = { id: 'rrn_a', recipeId: 'sounddesign', params: { ...params, version: 2 }, createdIds: [], fingerprints: {}, steps: [] };
    doc.recipeRuns.rrn_c = { id: 'rrn_c', recipeId: 'sounddesign', params: { ...params, sequenceId: 'seq_other' }, createdIds: [], fingerprints: {}, steps: [] };
    expect(soundDesignRunOf(doc)?.run.id).toBe('rrn_b');
    expect(soundDesignRunOf(doc, 'seq_none')).toBeNull();
  });
});

describe('apply_sound_suggestions registration', () => {
  it('is internal (not offered to the assistants, the reviewed prompt digests unchanged) and refuses without allowInternal', () => {
    const op = getOp(SOUND_DESIGN_OP)!;
    expect(op.internal).toBe(true);
    expect(assistantOps()).not.toContain(SOUND_DESIGN_OP);
    const doc = createProject({ id: 'prj_sdo', name: 'SDO', width: 640, height: 360 });
    expect(() => applyTransaction(doc, [{ op: SOUND_DESIGN_OP, args: {} }], { idSeed: 'x_', actor: 'agent:x' })).toThrow(OpError);
  });
  it.runIf(!SOUND_DESIGN_OPS_BUILT)('until W1 builds it, a well-formed call refuses with the typed not-built refusal and changes nothing', () => {
    const doc = createProject({ id: 'prj_sdo2', name: 'SDO2', width: 640, height: 360 });
    const asset = { kind: 'audio', name: 'Thud.wav', contentHash: `sha256:${'7'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(4, 10), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id: 'sfx.thud', version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } };
    const args = { assets: [{ sfxId: 'sfx.thud', asset, peakDbfs: -3 }], track: { create: true, name: 'אפקטים קוליים' }, duck: null, placements: [{ key: 'title:clp_t', kind: 'title', anchorClipId: 'clp_t', cueAt: T.rt(0, 1), sfxId: 'sfx.thud', start: T.rt(0, 1), gain: 0.2 }], steps: [] };
    try { applyTransaction(doc, [{ op: SOUND_DESIGN_OP, args }], { idSeed: 'x_', actor: 'server', allowInternal: true }); throw new Error('accepted'); } catch (e) {
      expect(e).toBeInstanceOf(OpError);
      expect((e as OpError).message).toBe(SOUND_DESIGN_REFUSALS.notBuilt.message());
      expect((e as OpError).details.reason).toBe('sounddesign_not_built');
    }
  });
  it.runIf(!SOUND_DESIGN_PLAN_BUILT)('until W1 builds it, the planner throws SoundDesignNotBuilt', () => {
    expect(() => planSoundSuggestions(createProject({ id: 'prj_sdp', name: 'P', width: 640, height: 360 }), { unheardAllowed: false, ownerView: true })).toThrow(SoundDesignNotBuilt);
  });
});

// W1's rows are real tests now: soundDesignPlan.test.ts (D2, D2 at 23.976/29.97/25, D3, C3 filter, C5, C9, C10, D9) and
// soundDesignOps.test.ts (C2 D5a–c and the own track id, C10 run update, every refusal provoked through the op).
