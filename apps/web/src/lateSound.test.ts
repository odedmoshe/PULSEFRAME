import { describe, expect, it } from 'vitest';
import { LATE_SOUND_HINT, LATE_SOUND_HINT_GAP_MS, LateSkipLog, shouldHintLateSound } from './lateSound.ts';

describe('late preview sound (final audit F5)', () => {
  it('counts only buffers that were really late, with the seconds skipped and the time of the last one', () => {
    const log = new LateSkipLog();
    log.note(0, 100);
    log.note(-0.01, 120);
    log.note(Number.NaN, 130);
    expect(log.count).toBe(0);
    expect(log.skippedWithin(140)).toBe(false);
    log.note(0.04, 200);
    log.note(0.01, 250);
    expect(log.count).toBe(2);
    expect(log.seconds).toBeCloseTo(0.05, 9);
    expect(log.lastAtMs).toBe(250);
    expect(log.skippedWithin(1250)).toBe(true);
    expect(log.skippedWithin(1251)).toBe(false);
    log.reset();
    expect([log.count, log.seconds, log.skippedWithin(260)]).toEqual([0, 0, false]);
  });
  it('hints only while the preview plays, never during an export, only for a skip in the last second, and not again within the gap', () => {
    const base = { nowMs: 10_000, lastSkipAtMs: 9_500, lastHintAtMs: Number.NEGATIVE_INFINITY, playing: true, exporting: false };
    expect(shouldHintLateSound(base)).toBe(true);
    expect(shouldHintLateSound({ ...base, playing: false })).toBe(false);
    expect(shouldHintLateSound({ ...base, exporting: true })).toBe(false);
    expect(shouldHintLateSound({ ...base, lastSkipAtMs: 8_999 })).toBe(false);
    expect(shouldHintLateSound({ ...base, lastSkipAtMs: Number.NEGATIVE_INFINITY })).toBe(false);
    expect(shouldHintLateSound({ ...base, lastHintAtMs: 10_000 - LATE_SOUND_HINT_GAP_MS + 1 })).toBe(false);
    expect(shouldHintLateSound({ ...base, lastHintAtMs: 10_000 - LATE_SOUND_HINT_GAP_MS })).toBe(true);
  });
  it('says it in Hebrew first and English second', () => {
    expect(LATE_SOUND_HINT.he).toBe('התצוגה המקדימה דילגה על קול — המחשב עמוס');
    expect(LATE_SOUND_HINT.en).toMatch(/skipped/);
  });
});
