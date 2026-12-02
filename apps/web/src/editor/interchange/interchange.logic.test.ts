/** The pure logic of the interchange dialogs (wave 8 interchange, W3). Plans and answers below are LABELLED STAND-INS typed by hand: no server, no media. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { IX_NOTE_CODES, IX_LIMITS, type IxNote, type ProjectDocument } from '@pulseframe/core';
import {
  detailLine, effectiveBinding, exportBlob, exportQuery, failureText, fileProblem, foundCount, groupNotes, hasCaptions, importBody, isNotBuilt, isStale, jumpFrame, keepChoices, projectFiles,
  rateText, saveBlob, sequenceChoices, skippedClipCount, variantChoices, type MediaRow,
} from './interchange.logic.ts';

const R30 = { num: 30, den: 1 };
const note = (code: IxNote['code'], level: IxNote['level'], count = 1, atFrame: number | null = null, detail?: IxNote['detail']): IxNote =>
  ({ code, level, count, at: atFrame === null ? null : T.frameTime(atFrame, R30), ...(detail ? { detail } : {}) });
const row = (ref: string, how: MediaRow['binding']['how'], assetId: string | null, off?: number): MediaRow => ({ ref, name: `${ref}.mov`, binding: { ref, assetId, how, ...(off ? { durationOffFrames: off } : {}) } });

describe('groupNotes', () => {
  it('groups by level in the order approximated, dropped, information; approximated and dropped start folded, information open', () => {
    const g = groupNotes([note('ix_title_dropped', 'dropped'), note('ix_gain_metadata', 'info'), note('ix_transition_approx', 'approximated', 3)]);
    expect(g.map((x) => [x.level, x.folded, x.total])).toEqual([['approximated', true, 3], ['dropped', true, 1], ['info', false, 1]]);
  });
  it('merges rows with one code (counts add, the first time wins) and keeps the contract\'s code order', () => {
    const g = groupNotes([note('ix_effects_dropped', 'dropped', 2, 90), note('ix_title_dropped', 'dropped', 1, 30), note('ix_effects_dropped', 'dropped', 1, 10)]);
    expect(g[0]!.rows.map((r) => r.code)).toEqual(['ix_title_dropped', 'ix_effects_dropped']);
    const eff = g[0]!.rows[1]!;
    expect(eff.count).toBe(3);
    expect(T.eq(eff.at!, T.frameTime(10, R30))).toBe(true);
    expect(IX_NOTE_CODES.indexOf('ix_title_dropped')).toBeLessThan(IX_NOTE_CODES.indexOf('ix_effects_dropped'));
  });
  it('an empty list makes no groups', () => { expect(groupNotes([])).toEqual([]); });
  it('does not change its input', () => {
    const a = [note('ix_title_dropped', 'dropped', 1, 5), note('ix_title_dropped', 'dropped', 1, 2)];
    const copy = structuredClone(a);
    groupNotes(a);
    expect(a).toEqual(copy);
  });
});

describe('detailLine', () => {
  it('shows values sorted by key, numbers as numbers, and strips hidden characters and bidi overrides from names', () => {
    expect(detailLine({ b: 3, a: 'clip‮ one\u0007' })).toBe('clip one · 3');
    expect(detailLine(undefined)).toBe('');
    expect(detailLine({ a: '‮' })).toBe('');
  });
});

describe('export call and download', () => {
  it('the query leaves out the main sequence and «בלי»', () => {
    expect(exportQuery('otio', null, null)).toEqual({ format: 'otio' });
    expect(exportQuery('xmeml', 'seq_2', 'var_1')).toEqual({ format: 'xmeml', sequenceId: 'seq_2', variantId: 'var_1' });
  });
  it('the Blob holds exactly the answer\'s text (Hebrew too), under its fileName and mimeType (C6)', async () => {
    const text = '{"OTIO_SCHEMA":"Timeline.1","name":"סרט משפחה"}';
    const { blob, fileName } = exportBlob({ text, mimeType: 'application/json', fileName: 'סרט משפחה.otio' });
    expect(await blob.text()).toBe(text);
    expect(blob.type).toBe('application/json;charset=utf-8');
    expect(fileName).toBe('סרט משפחה.otio');
  });
  it('a file name from the server is cleaned again (controls and overrides removed) and never empty', () => {
    expect(exportBlob({ text: 'x', mimeType: 'text/xml', fileName: 'a‮b\u0001.xml' }).fileName).toBe('ab.xml');
    expect(exportBlob({ text: 'x', mimeType: 'text/xml', fileName: '‮' }).fileName).toBe('timeline');
  });
  it('saveBlob makes one temporary link with the file name, clicks it, removes it (STAND-IN document and URL)', () => {
    const made: { href?: string; download?: string; clicked?: boolean; removed?: boolean }[] = [];
    const g = globalThis as unknown as Record<string, unknown>;
    const realDoc = g.document, realUrl = g.URL;
    g.document = { createElement: () => { const el: { [k: string]: unknown } = { style: {}, click() { el.clicked = true; }, remove() { el.removed = true; } }; made.push(el); return el; }, body: { appendChild() {} } };
    g.URL = Object.assign(function URLStandIn() {}, { createObjectURL: () => 'blob:stand-in', revokeObjectURL: () => undefined });
    try {
      expect(saveBlob(new Blob(['x']), 'a.otio')).toBe(true);
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({ href: 'blob:stand-in', download: 'a.otio', clicked: true, removed: true });
    } finally { g.document = realDoc; g.URL = realUrl; }
  });
  it('saveBlob says false when the page cannot download', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const realDoc = g.document;
    g.document = undefined;
    try { expect(saveBlob(new Blob(['x']), 'a.otio')).toBe(false); } finally { g.document = realDoc; }
  });
});

const doc = {
  id: 'p1', mainSequenceId: 'main', settings: { frameRate: R30 },
  sequences: {
    main: { name: 'x', tracks: [{ kind: 'video', clips: [] }, { kind: 'caption', clips: [{}] }] },
    s2: { name: 'קצר', tracks: [{ kind: 'caption', clips: [] }] },
  },
  variants: { b: { id: 'b', name: 'Wide' }, a: { id: 'a', name: 'אנכי' } },
  assets: {
    a1: { id: 'a1', kind: 'video', name: 'B.mov' }, a2: { id: 'a2', kind: 'audio', name: 'a.wav' }, a3: { id: 'a3', kind: 'image', name: 'c.png' }, a4: { id: 'a4', kind: 'lut', name: 'look.cube' },
  },
} as unknown as ProjectDocument;

describe('the choosers', () => {
  it('lists the main sequence first under the given name, then the others', () => {
    expect(sequenceChoices(doc, 'ראשי')).toEqual([{ id: 'main', name: 'ראשי', main: true }, { id: 's2', name: 'קצר', main: false }]);
  });
  it('lists linked formats by name', () => { expect(variantChoices(doc).map((v) => v.id).sort()).toEqual(['a', 'b']); });
  it('captions exist only on a caption track that has a cue', () => {
    expect(hasCaptions(doc, 'main')).toBe(true);
    expect(hasCaptions(doc, 's2')).toBe(false);
    expect(hasCaptions(doc, 'nope')).toBe(false);
  });
  it('offers the project\'s video, sound and picture files, never a LUT', () => {
    expect(projectFiles(doc).map((f) => f.id)).toEqual(['a2', 'a1', 'a3'].sort((x, y) => projectFiles(doc).findIndex((f) => f.id === x) - projectFiles(doc).findIndex((f) => f.id === y)));
    expect(projectFiles(doc).map((f) => f.kind).sort()).toEqual(['audio', 'image', 'video']);
    expect(projectFiles(doc).some((f) => f.id === 'a4')).toBe(false);
  });
  it('a jump goes to the frame nearest the note\'s time, and nowhere without a time', () => {
    expect(jumpFrame(T.frameTime(45, R30), R30)).toBe(45);
    expect(jumpFrame(null, R30)).toBeNull();
  });
});

describe('import media rows', () => {
  const media = [row('m1', 'hash', 'a1'), row('m2', 'name', 'a2', 3), row('m3', 'none', null)];
  it('shows the server\'s suggestion until the owner chooses', () => {
    expect(effectiveBinding(media[1]!, {})).toEqual({ assetId: 'a2', how: 'name', durationOffFrames: 3 });
    expect(effectiveBinding(media[2]!, {})).toMatchObject({ assetId: null, how: 'none' });
  });
  it('an owner choice shows as «נבחר ביד»; choosing the suggested file again keeps how it was bound; «להשאיר חסר» is none', () => {
    expect(effectiveBinding(media[2]!, { m3: 'a3' })).toEqual({ assetId: 'a3', how: 'owner', durationOffFrames: 0 });
    expect(effectiveBinding(media[1]!, { m2: 'a2' }).how).toBe('name');
    expect(effectiveBinding(media[0]!, { m1: null })).toEqual({ assetId: null, how: 'none', durationOffFrames: 0 });
  });
  it('counts the found files with the owner\'s choices laid over', () => {
    expect(foundCount(media, {})).toBe(2);
    expect(foundCount(media, { m3: 'a3', m1: null })).toBe(2);
  });
  it('the choices that survive a new plan are those of refs it still lists whose file is still in the project', () => {
    expect(keepChoices({ m1: 'a1', m2: null, m9: 'a1', m3: 'gone' }, media, new Set(['a1', 'a2', 'a3']))).toEqual({ m1: 'a1', m2: null });
  });
  it('the import body carries the plan\'s revision and only the owner\'s choices, with the language for the «חסר:» labels', () => {
    expect(importBody({ revision: 7 }, '{}', 'x.otio', {}, 'he')).toEqual({ content: '{}', fileName: 'x.otio', lang: 'he', expectedRevision: 7 });
    expect(importBody({ revision: 7 }, '{}', 'x.otio', { m3: 'a3', m1: null }, 'en')).toEqual({ content: '{}', fileName: 'x.otio', bindings: { m3: 'a3', m1: null }, lang: 'en', expectedRevision: 7 });
  });
});

describe('words and checks', () => {
  it('rates read as the plain number', () => { expect(rateText({ num: 24000, den: 1001 })).toBe('23.976'); expect(rateText(R30)).toBe('30'); expect(rateText({ num: 30000, den: 1001 })).toBe('29.97'); });
  it('only .otio files up to the body limit are read', () => {
    expect(fileProblem({ name: 'a.OTIO', size: 10 })).toBeNull();
    expect(fileProblem({ name: 'a.xml', size: 10 })).toBe('notOtio');
    expect(fileProblem({ name: 'a.otio', size: IX_LIMITS.maxBodyBytes + 1 })).toBe('tooBig');
  });
  it('501 and interchange_not_built say not built; 409 and stale_revision are stale', () => {
    expect(isNotBuilt({ status: 501 })).toBe(true); expect(isNotBuilt({ code: 'interchange_not_built' })).toBe(true); expect(isNotBuilt({ status: 422 })).toBe(false);
    expect(isStale({ status: 409 })).toBe(true); expect(isStale({ code: 'stale_revision' })).toBe(true); expect(isStale({ status: 422 })).toBe(false);
    expect(failureText('he', { status: 501, message: 'x' }, 'עוד לא נבנה')).toBe('עוד לא נבנה');
  });
  it('a refusal is in Hebrew with its next step when the table knows it, else the server\'s sentence and its hint', () => {
    const he = failureText('he', { status: 422, code: 'ix_unreadable', message: 'the file cannot be read as an OpenTimelineIO timeline: bad json' }, 'nb');
    expect(he).toMatch(/OTIO/);
    expect(he).toMatch(/ייצאו/);
    expect(failureText('en', { status: 422, message: 'the file has no media reference m9', hint: 'Use the refs listed by the plan.' }, 'nb')).toBe('the file has no media reference m9. Use the refs listed by the plan.');
    expect(failureText('he', { status: 500, message: 'odd', hint: 'try later' }, 'nb')).toBe('odd. try later');
  });
});

describe('skippedClipCount', () => {
  it('counts the skipped CLIPS of the import answer: marker entries (key m<i>, a marker off the frame grid) are not clips', () => {
    expect(skippedClipCount([{ key: 't0c3', reason: 'overlap', message: 'x' }, { key: 'm0', reason: 'not_aligned', message: 'y' }, { key: 'm12', reason: 'not_aligned', message: 'z' }])).toBe(1);
    expect(skippedClipCount([])).toBe(0);
  });
});
