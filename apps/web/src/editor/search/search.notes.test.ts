/** The notes section helpers of «חיפוש בצילומים» (wave 8 understand). Documents and answers are LABELLED local stand-ins. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import type { NoteMoment, ProjectDocument } from '@pulseframe/core';
import { noteRowsOf, notesLineKey } from './search.logic.ts';

const doc = { assets: { a1: { id: 'a1', name: 'clip.mp4', kind: 'video', video: {} }, p1: { id: 'p1', name: 'pic.png', kind: 'image' }, l1: { id: 'l1', name: 'x.cube', kind: 'lut' } } } as unknown as ProjectDocument;
const m = (assetId: string, over: Partial<NoteMoment> = {}): NoteMoment => ({ assetId, start: T.rt(2, 1), end: T.rt(6, 1), sources: ['seen'], snippet: 'x', by: 'model-1', ...over });

describe('noteRowsOf', () => {
  it('takes the file name from the document, drops files that are gone or LUTs, views video only', () => {
    const rows = noteRowsOf(doc, [m('a1'), m('p1', { start: null, end: null, sources: ['onscreen'] }), m('l1'), m('gone')]);
    expect(rows.map((r) => [r.name, r.span, r.canView])).toEqual([['clip.mp4', '0:02.0–0:06.0', true], ['pic.png', null, false]]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });
  it('is empty without notes or a document', () => { expect(noteRowsOf(doc, undefined)).toEqual([]); expect(noteRowsOf(null, [m('a1')])).toEqual([]); });
});
describe('notesLineKey', () => {
  it('names the state honestly', () => {
    expect(notesLineKey(undefined, null, false)).toBeNull();
    expect(notesLineKey(undefined, 501, true)).toBe('understand.describer.not_built');
    expect(notesLineKey('none', null, true)).toBe('understand.search.none');
    expect(notesLineKey('partly', null, true)).toBe('understand.search.partly');
    expect(notesLineKey('ready', null, true)).toBeNull();
    expect(notesLineKey('not_built', null, true)).toBe('understand.describer.not_built');
    expect(notesLineKey(undefined, 500, true)).toBeNull();
  });
});
