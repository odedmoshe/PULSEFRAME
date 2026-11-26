/**
 * Preflight rows of «מאחורי הדמות» (wave 8 behind; preflight.behind.ts). The builder's checks (W1), named after the plan's checks as
 * corrected by the verifier (C5, C6, C13, C2, C1). Built now: every row's code is one of the contract's, worded, a warning.
 */
import { describe, expect, it } from 'vitest';
import { BEHIND_PREFLIGHT_CODES, BEHIND_PREFLIGHT_MESSAGES, BEHIND_PREFLIGHT_SEVERITY } from '@pulseframe/core';
import { BEHIND_HE } from '../../../packages/i18n/src/behind.ts';

describe('behind preflight rows: the contract', () => {
  it('five codes, all warnings (none blocks in shapes-only v1), each with an English message and a Hebrew title and line', () => {
    expect([...BEHIND_PREFLIGHT_CODES]).toEqual(['behind_no_subject', 'behind_in_transition', 'subject_track_loss', 'behind_covered', 'subject_masked']);
    for (const code of BEHIND_PREFLIGHT_CODES) {
      expect(BEHIND_PREFLIGHT_SEVERITY[code]).toBe('warning');
      expect(BEHIND_PREFLIGHT_MESSAGES[code]('the title "x"', 'frames 3–9')).toMatch(/^on frames 3–9 .*the title "x"/);
      expect((BEHIND_HE as Record<string, string>)[`behind.preflight.${code}`]).toBeTruthy();
    }
  });
  it.todo('W1 check 11: a behind title over frames with no subject below lists behind_no_subject with exactly those frames; with the subject present, none');
  it.todo('W1 check 12: after a trim and a move of the title onto the uncovered part, behind_no_subject lists the uncovered frames; deleting the picture lists the whole title');
  it.todo('W1 check 15 / C6: a transition on the subject picture lists behind_in_transition over its frames, the previous clip\'s out side included');
  it.todo('W1 C5: a track with a markLost span lists subject_track_loss over the timeline frames the closing filter flags (speed and reverse mapped as rendered)');
  it.todo('W1 C2: a see-through (opacity < 1), masked or blended picture between lists behind_covered; an opaque one between lists nothing');
  it.todo('W1 C1: a shape past the subject picture\'s mask lists subject_masked');
  it.todo('W1: the frame walk evaluates each frame once (like trackingIssues), keeps only the tracks it needs, and caps ranges at MAX_TRACK_RUNS');
});
