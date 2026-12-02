import { describe, expect, it } from 'vitest';
import { TRANSITION_HANDLE_WARNING } from '@pulseframe/core';
import { transitionRoomNotice, withMakeRoom } from './transitionRoom.ts';

describe('a transition added in the editor makes room for itself (D7)', () => {
  it('every set_transition with a type asks for makeRoom unless it says otherwise; removing one does not', () => {
    expect(withMakeRoom([{ op: 'set_transition', args: { clipId: 'c', type: 'dissolve', frames: 12 } }, { op: 'set_transition', args: { clipId: 'c', type: null } }, { op: 'set_transition', args: { clipId: 'c', type: 'dissolve', makeRoom: false } }, { op: 'move_clip', args: { clipId: 'c' } }]))
      .toEqual([{ op: 'set_transition', args: { clipId: 'c', type: 'dissolve', frames: 12, makeRoom: true } }, { op: 'set_transition', args: { clipId: 'c', type: null } }, { op: 'set_transition', args: { clipId: 'c', type: 'dissolve', makeRoom: false } }, { op: 'move_clip', args: { clipId: 'c' } }]);
  });
  it('the notice says what was trimmed (with undo), or that a picture holds; nothing otherwise', () => {
    expect(transitionRoomNotice([{ op: 'set_transition', output: { madeRoom: [{ clipId: 'a', edge: 'end', frames: 12 }] } }], 'he', 'tx1')).toEqual({ kind: 'undo', title: 'כדי שלמעבר יהיה חומר, קוצרו 12 פריימים מסוף הקליפ הקודם והרצועה נסגרה. ביטול מחזיר את המצב הקודם.', undoes: 'tx1' });
    expect(transitionRoomNotice([{ op: 'set_transition', output: { madeRoom: [{ clipId: 'a', edge: 'end', frames: 12 }] } }], 'en', null)!.title).toMatch(/^To give the transition real pictures, 12 frames/);
    expect(transitionRoomNotice([{ op: 'set_transition', output: { warnings: [{ code: TRANSITION_HANDLE_WARNING.code }] } }], 'he')).toEqual({ kind: 'info', title: TRANSITION_HANDLE_WARNING.he });
    expect(transitionRoomNotice([{ op: 'set_transition', output: { previousClipId: 'a' } }], 'he')).toBeNull();
  });
  it('several cuts in one commit (transitions between all clips, apply to all cuts): one notice that sums the frames trimmed (X2)', () => {
    const results = [{ op: 'set_transition', output: { madeRoom: [{ clipId: 'a', edge: 'end', frames: 12 }] } }, { op: 'set_transition', output: { previousClipId: 'b' } }, { op: 'set_transition', output: { madeRoom: [{ clipId: 'c', edge: 'end', frames: 15 }] } }];
    expect(transitionRoomNotice(results, 'en', 'tx9')).toEqual({ kind: 'undo', title: expect.stringMatching(/^To give the transition real pictures, 27 frames/), undoes: 'tx9' });
  });
});
