import { describe, expect, it } from 'vitest';
import type { SoundChecks } from '@pulseframe/core';
import type { PreflightReport } from '../../api.ts';
import { fill, pieces, quietRules, soundViewAt, summaryCounts } from './qc.logic.ts';

const rt = (value: number, timescale = 1) => ({ value: String(value), timescale });
const issue = (code: string, severity: 'blocker' | 'warning' | 'note') => ({ code, severity, message: '', ids: [] });
const report = { revision: 1, ok: true, blockers: 0, warnings: 0, notes: 0, output: null, scope: '', issues: [issue('flash_clip', 'warning'), issue('held_past_picture', 'note'), issue('no_loudness_target', 'note'), issue('missing_media', 'blocker')] } as PreflightReport;
const f = (kind: 'silence' | 'clipped', at: number, explained?: 'freeze_hold') => ({ kind, from: rt(at * 48000, 48000), to: rt((at + 2) * 48000, 48000), measured: {}, ...(explained ? { explained } : {}) });
const sound = (findings: ReturnType<typeof f>[], status: 'measured' | 'not_measured' = 'measured') => ({ method: 'm', status, findings }) as SoundChecks;

describe('qc logic', () => {
  it('counts the listed issues (not the loudness target) and the unexplained sound findings', () => {
    expect(summaryCounts(report, sound([f('silence', 1), f('clipped', 4), f('silence', 9, 'freeze_hold')]))).toEqual({ blockers: 1, warnings: 1, notes: 1, sound: 2 });
    expect(summaryCounts(report, 'measuring').sound).toBe('measuring');
    expect(summaryCounts(report, null).sound).toBe('none');
    expect(summaryCounts(report, sound([], 'not_measured')).sound).toBe('none');
  });
  it('lists sound findings at the project rate and keeps the explained apart', () => {
    const v = soundViewAt(sound([f('silence', 2), f('silence', 9, 'freeze_hold')]), { num: 30, den: 1 })!;
    expect(v.open.map((r) => r.frame)).toEqual([60]);
    expect(v.explained).toHaveLength(1);
    expect(soundViewAt(null, { num: 30, den: 1 })).toBeNull();
  });
  it('the quiet rules carry their numbers; the sound rules only when the sound was measured', () => {
    const r = quietRules({ num: 30, den: 1 }, true);
    expect(r.find((x) => x.key === 'flash_clip')!.vars).toEqual({ n: 3 });
    expect(quietRules({ num: 60, den: 1 }, false).find((x) => x.key === 'flash_clip')!.vars).toEqual({ n: 6 });
    expect(r.find((x) => x.key === 'silence')!.vars).toEqual({ db: -60, s: 2 });
    expect(quietRules({ num: 30, den: 1 }, false).some((x) => x.key === 'silence' || x.key === 'clipped')).toBe(false);
  });
  it('fills and splits placeholders', () => {
    expect(fill('a {n} b', { n: 3 })).toBe('a 3 b');
    expect(pieces('a {n} b', { n: 3 })).toEqual([{ text: 'a ', num: false }, { text: '3', num: true }, { text: ' b', num: false }]);
  });
});
