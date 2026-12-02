/**
 * The interchange runtime's own helpers (W2): error mapping, note merging, file names. No reader needed (the end-to-end rows are in
 * interchangeContracts.test.ts and run once W1's pure functions are built).
 */
import { describe, expect, it } from 'vitest';
import { InterchangeError, InterchangeNotBuilt, type IxNote } from '@pulseframe/core';
import { ApiError } from '../store.ts';
import { INTERCHANGE_RUNTIME_BUILT, ixFileName, mapInterchange, mergeNotes } from './runtime.ts';

const at = (v: number) => ({ value: String(v), timescale: 30 });

describe('interchange runtime helpers', () => {
  it('is built', () => expect(INTERCHANGE_RUNTIME_BUILT).toBe(true));

  it('maps InterchangeError to its route error and InterchangeNotBuilt to 501; other errors pass through', () => {
    const grab = (fn: () => unknown) => { try { fn(); } catch (e) { return e; } return null; };
    const rate = grab(() => mapInterchange(() => { throw new InterchangeError('rateUnsupported', '12.5', { num: 25, den: 2 }); })) as ApiError;
    expect({ is: rate instanceof ApiError, status: rate.status, code: rate.code, msg: rate.message, details: rate.details }).toEqual({ is: true, status: 422, code: 'ix_rate_unsupported', msg: 'this format cannot state 12.5 frames per second', details: { num: 25, den: 2 } });
    const unread = grab(() => mapInterchange(() => { throw new InterchangeError('unreadable', 'depth 65'); })) as ApiError;
    expect({ status: unread.status, code: unread.code }).toEqual({ status: 422, code: 'ix_unreadable' });
    const many = grab(() => mapInterchange(() => { throw new InterchangeError('tooManyClips', 2001); })) as ApiError;
    expect({ status: many.status, code: many.code, msg: many.message }).toEqual({ status: 422, code: 'ix_too_large', msg: 'the timeline has 2001 clips: at most 2000 can be imported at once' });
    const nb = grab(() => mapInterchange(() => { throw new InterchangeNotBuilt('readOtio'); })) as ApiError;
    expect({ status: nb.status, code: nb.code }).toEqual({ status: 501, code: 'interchange_not_built' });
    const other = new TypeError('x');
    expect(grab(() => mapInterchange(() => { throw other; }))).toBe(other);
    expect(mapInterchange(() => 7)).toBe(7);
  });

  it('merges notes by code: counts summed, the earliest time, the largest shift', () => {
    const a: IxNote[] = [{ code: 'ix_source_rounded', level: 'approximated', count: 2, at: at(30), detail: { maxShiftFrames: 0.25 } }, { code: 'ix_media_offline', level: 'info', count: 1, at: null, detail: { files: 2 } }];
    const b: IxNote[] = [{ code: 'ix_source_rounded', level: 'approximated', count: 1, at: at(10), detail: { maxShiftFrames: 0.5 } }, { code: 'ix_xml_speed_dropped', level: 'dropped', count: 3, at: at(0) }];
    expect(mergeNotes(a, b)).toEqual([
      { code: 'ix_source_rounded', level: 'approximated', count: 3, at: at(10), detail: { maxShiftFrames: 0.5 } },
      { code: 'ix_media_offline', level: 'info', count: 1, at: null, detail: { files: 2 } },
      { code: 'ix_xml_speed_dropped', level: 'dropped', count: 3, at: at(0) },
    ]);
    // inputs untouched
    expect(a[0]!.count).toBe(2);
    expect(a[0]!.detail).toEqual({ maxShiftFrames: 0.25 });
  });

  it('file names: cleaned, no path separators or characters Windows refuses, never empty or hidden', () => {
    expect(ixFileName('הסרט שלנו', '.otio')).toBe('הסרט שלנו.otio');
    expect(ixFileName('a/b\\c:d*e?f"g<h>i|j', '.xml')).toBe('a_b_c_d_e_f_g_h_i_j.xml');
    expect(ixFileName('..‮hidden\u0007', '.otio')).toBe('hidden.otio');
    expect(ixFileName('\u0001', '.xml')).toBe('timeline.xml');
    expect(Array.from(ixFileName('x'.repeat(400), '.otio')).length).toBe(256);
  });
});
