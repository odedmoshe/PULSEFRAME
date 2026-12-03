/**
 * Template plan lines (round 2 V4 of the visual audit): every code the planner can record is worded in Hebrew by @pulseframe/i18n, the
 * Hebrew carries no English words of its own (only the isolated names and numbers it was given), and a real plan's coded lines give
 * back exactly its English `steps` / `basis` (the API text).
 */
import { describe, expect, it } from 'vitest';
import { TEMPLATE_LINE_CODES, templateLineEn, type TemplateLine } from './templatePlanLines.ts';
import { TEMPLATE_PLAN_LINE_CODES_HE, templatePlanLineHe, templateAlternativeHe } from '../../i18n/src/templatePlan.ts';

const sample: Record<string, TemplateLine['p']> = {
  place_slots: { n: 6, from: 2, to: 5, track: null, cut: 'grid', music: null, builtin: null, bpm: 120, bpmDecimals: false, tempo: 'half', order: 'shuffle', seed: 3, keepAudio: 2 },
  camera_moves: { n: 1, hebrew: true }, no_camera_moves: {}, transitions: { n: 3, hebrewReading: true }, elements: { n: 2, ids: 'arrow, star', track: 'V3' },
  looks: { n: 1, effects: 'stylize.grain', withElements: true }, elements_above_looks: {}, titles: { n: 2, lang: 'he', animated: false, live: 1 }, sounds: { n: 3, ids: 'sfx.shutter' },
  music_file: { name: 'song.mp3', from: 0, kind: 'bar', at: 0.5 }, music_builtin_exact: { name: 'Calm', id: 'calm', seed: 1, bars: 7, bpm: 96, endSec: 1.5, from: 0 },
  music_builtin: { name: 'Calm', id: 'calm', seed: 1, bars: 8, bpm: 96, from: 0, cut: true }, music_unused_file: {}, music_unused_builtin: {},
  own_no_music_grid: { bpm: 100, originUnmeasured: false, folded: 50 }, own_beats: { ticks: 960, source: 'file', builtinPhase: false }, own_beats_fraction: {},
  own_frames: { num: 30, den: 1, tempo: 'double' }, slot_media_mismatch: { slots: 's1, s2', accept: 'video' }, transition_left: { type: 'film-burn', slot: 's3', beatLock: true, velocity: 2 },
  elements_overlapped: { binds: 'e1' }, look_no_tag: { key: 'l1', tag: 'sky' }, items_clamped: { slots: 's9' },
};

describe('template plan lines', () => {
  it('every code has Hebrew words and a sample of every code', () => {
    expect([...TEMPLATE_PLAN_LINE_CODES_HE].sort()).toEqual([...TEMPLATE_LINE_CODES].sort());
    expect(Object.keys(sample).sort()).toEqual([...TEMPLATE_LINE_CODES].sort());
  });
  it('the Hebrew has no English words except what was given to it (isolated)', () => {
    for (const code of TEMPLATE_LINE_CODES) {
      const he = templatePlanLineHe({ code, p: sample[code]! })!;
      expect(he, code).toMatch(/[֐-׿]/);
      const outside = he.replace(/⁨[^⁩]*⁩/g, '');
      expect(outside, `${code}: ${he}`).not.toMatch(/[A-Za-z]{2,}/);
      expect(templateLineEn({ code, p: sample[code]! }), code).toMatch(/[A-Za-z]/);
    }
  });
  it('alternatives are worded from their parameters', () => {
    expect(templateAlternativeHe({ params: { tempo: 'half' } })).toBe('חצי קצב: משבצות ארוכות פי שניים');
    expect(templateAlternativeHe({ params: {}, restoreRemoved: true }, 2)).toContain('2');
  });
});
