/**
 * Preview sound that came too late (final audit F5, 2026-12-03). When decoding falls behind the clock, the player starts a plain
 * clip's buffer part-way (or drops it) instead of playing it out of time: what is already in the past is skipped. That used to be
 * silent; effect voices were counted (`fxLateSkips`) but plain clips were not, so a proof could not tell "skipped because late" from
 * "never scheduled". This module keeps the count and the time of the last skip (no DOM, no audio: tested in lateSound.test.ts), and
 * decides when the editor shows its quiet hint over the viewer.
 */

/** A count of late skips and how much sound they dropped, with the wall-clock time (ms, performance.now) of the last one. */
export class LateSkipLog {
  count = 0;
  /** seconds of sound skipped (on the playback clock) */
  seconds = 0;
  lastAtMs = Number.NEGATIVE_INFINITY;
  /** Record one buffer that was started late by `lateSeconds` (> 0); a zero or negative lateness is not a skip and is ignored. */
  note(lateSeconds: number, nowMs: number): void {
    if (!(lateSeconds > 0)) return;
    this.count++;
    this.seconds += lateSeconds;
    this.lastAtMs = nowMs;
  }
  reset(): void { this.count = 0; this.seconds = 0; this.lastAtMs = Number.NEGATIVE_INFINITY; }
  /** True when a skip was recorded within the last `windowMs` (default one second). */
  skippedWithin(nowMs: number, windowMs = 1000): boolean { return nowMs - this.lastAtMs <= windowMs; }
}

/** The hint's words: Hebrew first, English second (plural address, no gendered forms). */
export const LATE_SOUND_HINT = {
  he: 'התצוגה המקדימה דילגה על קול — המחשב עמוס',
  en: 'The preview skipped some sound — the computer is busy',
} as const;

/** How long after one hint another may be shown (the stage note fades by itself after about four seconds). */
export const LATE_SOUND_HINT_GAP_MS = 5000;

/**
 * Whether to show the hint now: sound was skipped within the last second, the preview is playing, no export is running (the hint
 * is about the preview only and never stands over an export), and no hint was shown in the last LATE_SOUND_HINT_GAP_MS.
 */
export function shouldHintLateSound(a: { nowMs: number; lastSkipAtMs: number; lastHintAtMs: number; playing: boolean; exporting: boolean }): boolean {
  if (!a.playing || a.exporting) return false;
  if (a.nowMs - a.lastSkipAtMs > 1000) return false;
  return a.nowMs - a.lastHintAtMs >= LATE_SOUND_HINT_GAP_MS;
}
