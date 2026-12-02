/**
 * «בדיקות הקובץ» on the export's file card (journey audit 2026-12-02, round 2): in Hebrew it showed the raw measurement
 * ("frames 41 · minFrames 15 · brightestCellLinear 0 …") on every finding and two English method paragraphs under them. Now each
 * finding is one Hebrew line with its jump; the numbers and the method sit in a closed «איך נבדק» disclosure with Hebrew labels,
 * and the English method text is labelled as such inside it.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import type { ExportChecks } from '@pulseframe/core';
import { ChecksResult } from './ChecksResult.tsx';

const checks: ExportChecks = {
  picture: { method: 'HEURISTIC on the 24 × 24 cells of the flash check (block means of a sample …). Report only.', status: 'measured', findings: [
    { kind: 'black', from: T.rt(52, 10), to: T.rt(66, 10), context: 'gap', measured: { frames: 41, minFrames: 15, brightestCellLinear: 0 } },
  ] },
  sound: { method: 'measured on the written 16-bit sound, before AAC: 0.1 s blocks …', status: 'measured', findings: [] },
  lookedFor: ['black', 'frozen', 'silence', 'clipped'],
};
const html = (lang: 'he' | 'en') => renderToStaticMarkup(createElement(ChecksResult, { lang, checks, onJump: () => {} }));
/** The markup outside every <details> element: what is visible before anything is opened. */
const outsideDetails = (h: string) => h.replace(/<details[\s\S]*?<\/details>/g, '');

describe('the file checks card', () => {
  it('shows no raw measurement keys and no English method text until «איך נבדק» is opened', () => {
    const shown = outsideDetails(html('he'));
    expect(shown).not.toMatch(/minFrames|brightestCellLinear|HEURISTIC|16-bit/);
    expect(shown).toMatch(/תמונה שחורה/);
  });
  it('«איך נבדק» holds the numbers with Hebrew labels and a Hebrew summary of the method; the English method is marked as English', () => {
    const h = html('he');
    expect(h).toMatch(/<details[^>]*data-testid="export-checks-how"/);
    expect(h).toMatch(/<summary>איך נבדק<\/summary>/);
    expect(h).toMatch(/41 פריימים/);
    expect(h).toMatch(/lang="en"[^>]*>HEURISTIC/);
  });
  it('the same in English, with English labels', () => {
    const h = html('en');
    expect(outsideDetails(h)).not.toMatch(/minFrames|brightestCellLinear|HEURISTIC/);
    expect(h).toMatch(/<summary>How it was checked<\/summary>/);
    expect(h).toMatch(/41 frames/);
  });
});
