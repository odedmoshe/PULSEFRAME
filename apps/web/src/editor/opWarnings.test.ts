/**
 * Warnings an edit's result carries (journey audit 2026-12-02, round 3): transition_short_handle after a move or trim, merge_dropped
 * after merging captions, and any later code, reached only API callers. The editor now says them in the notice the make-room notice
 * uses, in the interface language, never blocking.
 */
import { describe, expect, it } from 'vitest';
import { MERGE_CUES_DROPPED, TRANSITION_HANDLE_WARNING } from '@pulseframe/core';
import { opWarningsNotice } from './opWarnings.ts';

describe('opWarningsNotice', () => {
  it('a transition short on handle after a trim, in Hebrew and English', () => {
    const results = [{ op: 'trim_clip', output: { warnings: [{ code: 'transition_short_handle', clipId: 'c', previousClipId: 'p', needFrames: 15, haveFrames: 3 }] } }];
    expect(opWarningsNotice(results, 'he')).toEqual({ kind: 'info', title: TRANSITION_HANDLE_WARNING.he });
    expect(opWarningsNotice(results, 'en')!.title).toBe(TRANSITION_HANDLE_WARNING.en);
  });
  it('merged captions that dropped the second one\'s own settings', () => {
    expect(opWarningsNotice([{ op: 'merge_cues', output: { warnings: [{ code: 'merge_dropped', clipId: 'x' }] } }], 'he')!.title).toBe(MERGE_CUES_DROPPED.he);
  });
  it('two kinds at once are said together, each once; an unknown code is said in words, never as its code', () => {
    const n = opWarningsNotice([{ op: 'move_clip', output: { warnings: [{ code: 'transition_short_handle' }, { code: 'transition_short_handle' }] } }, { op: 'x', output: { warnings: [{ code: 'some_new_code' }] } }], 'he')!;
    expect(n.title.split(TRANSITION_HANDLE_WARNING.he).length).toBe(2);
    expect(n.title).not.toMatch(/some_new_code/);
    expect(n.title).toMatch(/הערה/);
  });
  it('nothing without warnings; set_transition rows are left to the make-room notice, format_keys_kept to the replace notice', () => {
    expect(opWarningsNotice([{ op: 'trim_clip', output: {} }], 'he')).toBeNull();
    expect(opWarningsNotice([{ op: 'set_transition', output: { warnings: [{ code: 'transition_short_handle' }] } }], 'he')).toBeNull();
    expect(opWarningsNotice([{ op: 'replace_clip_media', output: { warnings: [{ code: 'format_keys_kept' }] } }], 'he')).toBeNull();
  });
});
