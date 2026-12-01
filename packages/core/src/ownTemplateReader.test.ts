/**
 * ownSummaryForReader (wave 8 owntemplate, verifier C2h): the W2 row of ownTemplateContracts.test.ts made real. The owner's own session
 * reads a template's kept words; every other reader reads each title's role words; the name stays (names only); a template saved
 * without its words is returned as it is.
 */
import { describe, expect, it } from 'vitest';
import { ownSummaryForReader, type OwnTemplateSummary } from './ownTemplateContract.ts';
import { TEMPLATE_METHOD } from './templateContract.ts';

const summary = (keptWords: boolean): OwnTemplateSummary => ({
  id: 'tpl.own-0123456789ab', version: 1, name: { he: 'הקצב שלנו', en: 'Our rhythm' }, hint: { he: '3 צילומים', en: '3 shots' }, genre: 'montage', designedFor: 'wide',
  slots: [{ key: 'shot1', role: { he: 'צילום 1', en: 'Shot 1' }, accept: 'any' }],
  texts: [
    { key: 'title1', role: { he: 'כותרת 1', en: 'Title 1' }, default: { he: 'מסיבה באגם', en: 'Party at the lake' }, maxChars: 60 },
    { key: 'title2', role: { he: 'כותרת 2', en: 'Title 2' }, default: { he: 'סוף', en: 'The end' }, maxChars: 60 },
  ],
  seconds: 3, needs: { music: 'optional', elements: false, gpu: false, model: null }, available: true, unavailableReason: null, method: TEMPLATE_METHOD,
  pack: null, fields: [], liveFields: false, builtinMusic: null,
  own: { madeFrom: 'own-film', axis: 'frames', bpm: null, schematic: { unit: 'frames', meter: 4, lead: 0, slots: [{ len: 90, accept: 'any' }], texts: [], looks: [] }, keptWords },
});

describe('ownSummaryForReader (C2h)', () => {
  it('the owner\'s own session reads the kept words unchanged', () => {
    const s = summary(true);
    expect(ownSummaryForReader(s, { ownerSession: true })).toBe(s);
  });
  it('every other reader reads the role words of each title; the name, slots and schematic stay; the input is not changed', () => {
    const s = summary(true);
    const before = JSON.stringify(s);
    const r = ownSummaryForReader(s, { ownerSession: false });
    expect(r.texts.map((t) => t.default)).toEqual([{ he: 'כותרת 1', en: 'Title 1' }, { he: 'כותרת 2', en: 'Title 2' }]);
    expect(r.name).toEqual(s.name);
    expect(r.slots).toEqual(s.slots);
    expect(r.own).toEqual(s.own);
    expect(JSON.stringify(r)).not.toMatch(/מסיבה|Party|סוף|The end/);
    expect(JSON.stringify(s)).toBe(before);
  });
  it('a template saved without its words is returned as it is, for any reader', () => {
    const s = summary(false);
    expect(ownSummaryForReader(s, { ownerSession: false })).toBe(s);
  });
});
