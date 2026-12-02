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

// W1 (opus): what the planner and the op must make pass (plan §5 D1–D3, D5, verify C2, C5, C8, C9, C10). Write each as a real test.
describe('W1 todo', () => {
  it.todo('D2: on the fixture film the plan has exactly the hand-derived keys, sounds and start frames (whip → whoosh-short peaking on switchFrame(n, beatSwitchFrame); flash → shutter; title → thud; closing title → chime; freeze → shutter; element → pop; riser ends on the peak section ±1 frame); dissolve and dip get nothing');
  it.todo('D2 exact placement on 23.976, 29.97 and 25 fps: starts floor to the frame grid once; reveal mapped through sourceIn and speed exactly');
  it.todo('D3: 20 s with 40 transitions: no two starts < 1.5 s apart, no 10 s span with > 2, total ≤ ⌈20/8⌉ = 3; skipped reasons named');
  it.todo('C5: speech sources are audio tracks whose every clip with sound has a transcript; a partly transcribed track is left out and named; a suggestion under a phrase defaults off');
  it.todo('C9: existing-sound counts procedural, library sound and instrument-sample clips within minGap; camera audio and music never count');
  it.todo('C3/booth filter: bad → first alternative not bad, else dropped (droppedBad owner view only); unheard offered only with unheardAllowed, reason unheard');
  it.todo('C10: a key served by a live clip or removed by hand is not offered again; removedByHand lists removed keys; kept lists edited and cue-gone clips; a rebuild does not count them as its own edits');
  it.todo('C2: the op always passes its own track id; an asset already in the project (same contentHash) stays after undo (D5a); a new asset is removed by undo and back on redo (D5b); two applies with one sound → one asset (D5c)');
  it.todo('C2/C10: one run per sequence, updated by each apply (runId), cues record every key placed; every refusal of SOUND_DESIGN_REFUSALS provoked through the op');
  it.todo('D9 core half: the plan is deterministic (string order with <, rational arithmetic only); deep-equal across two runs on structuredClone');
});
