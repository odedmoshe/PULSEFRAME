/**
 * Wording of «בדיקה לפני ייצוא» (wave 8 qc): every preflight code the sheet shows has a Hebrew row (verifier C12), and no
 * user-visible string of the section says the film is fine (C7: Q11 is checked on the strings the owner reads, not on the API's
 * `ok`/`verdict` fields). The rows marked todo are B2's: they fail today, by the verifier's count.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PREFLIGHT_CODES_BEHIND, PREFLIGHT_CODES_ENGLISH_ONLY_BEFORE_QC, PREFLIGHT_CODES_SOURCES, PREFLIGHT_CODES_WITH_HEBREW_BEFORE_QC, PREFLIGHT_SHOWN_CODES, QC_CODES } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import { EXPORT_STRINGS, ISSUE_DETAIL_IS_MESSAGE } from '../exportSheet.strings.ts';

const JUDGES_EN = /\b(fine|ok|okay|pass|passed|clean|all clear|no problems|safe|verified)\b/i;
const JUDGES_HE = /(^|[^֐-׿])(תקין|תקינה|עבר|בטוח|מאומת|אין בעיות|לא נמצאו בעיות)([^֐-׿]|$)/;
const judges = (s: string) => JUDGES_EN.test(s) || JUDGES_HE.test(s);

describe('qc wording (wave 8)', () => {
  it('the five new codes and the ten older ones have a Hebrew and an English row in the sheet\'s table', () => {
    for (const code of [...QC_CODES, ...PREFLIGHT_CODES_WITH_HEBREW_BEFORE_QC]) {
      expect(EXPORT_STRINGS.he.issue[code]?.[0], code).toBeTruthy();
      expect(EXPORT_STRINGS.en.issue[code]?.[0], code).toBeTruthy();
    }
  });
  it('no qc string, and no row of the new codes, judges the film (C7, Q11)', () => {
    const qc = (['he', 'en'] as const).flatMap((l) => Object.entries(dictionaries[l]).filter(([k]) => k.startsWith('qc.')).map(([, v]) => v));
    const rows = (['he', 'en'] as const).flatMap((l) => QC_CODES.flatMap((c) => EXPORT_STRINGS[l].issue[c] ?? []));
    expect([...qc, ...rows].filter(judges)).toEqual([]);
  });
  it('the five licence codes of fetched files (wave 8 sources) are shown, with a Hebrew and an English headline; their detail is the server\'s message, which quotes the licence verbatim', () => {
    expect(PREFLIGHT_CODES_SOURCES).toEqual(['licence_no_derivatives', 'licence_share_alike', 'licence_unknown', 'licence_unconfirmed', 'source_terms']);
    for (const code of PREFLIGHT_CODES_SOURCES) {
      expect((PREFLIGHT_SHOWN_CODES as readonly string[]).includes(code), code).toBe(true);
      for (const l of ['he', 'en'] as const) { expect(EXPORT_STRINGS[l].issue[code]?.[0], `${l} ${code}`).toBeTruthy(); expect(EXPORT_STRINGS[l].issue[code]?.[1], `${l} ${code}`).toBe(''); }
      expect(ISSUE_DETAIL_IS_MESSAGE.has(code), code).toBe(true);
      expect(judges(EXPORT_STRINGS.he.issue[code]![0]) || judges(EXPORT_STRINGS.en.issue[code]![0])).toBe(false);
    }
  });
  it('every code of PREFLIGHT_SHOWN_CODES has a Hebrew and an English row (C12); the four of lifeline.ts keep its words', () => {
    for (const code of PREFLIGHT_SHOWN_CODES) for (const l of ['he', 'en'] as const) expect(EXPORT_STRINGS[l].issue[code]?.[0], `${l} ${code}`).toBeTruthy();
    for (const code of ['field_no_data', 'field_sunset_undecided', 'capture_estimated', 'stamp_no_date'] as const) {
      expect(EXPORT_STRINGS.he.issue[code]![0]).toBe(dictionaries.he[`preflight.${code}` as 'preflight.field_no_data']);
      expect(EXPORT_STRINGS.en.issue[code]![0]).toBe(dictionaries.en[`preflight.${code}` as 'preflight.field_no_data']);
    }
  });
  it('the five behind codes (wave 8 behind) are shown, and their rows read i18n behind.preflight.<code> and .line word for word', () => {
    expect([...PREFLIGHT_CODES_BEHIND]).toEqual(['behind_no_subject', 'behind_in_transition', 'subject_track_loss', 'behind_covered', 'subject_masked']);
    for (const code of PREFLIGHT_CODES_BEHIND) for (const l of ['he', 'en'] as const) {
      const d = dictionaries[l] as Record<string, string>;
      expect(EXPORT_STRINGS[l].issue[code], `${l} ${code}`).toEqual([d[`behind.preflight.${code}`], d[`behind.preflight.${code}.line`], '']);
      expect(EXPORT_STRINGS[l].issue[code]!.slice(0, 2).some(judges), `${l} ${code}`).toBe(false);
    }
  });
  it('no user-visible string of the check section or the file card judges the film, and no check icon is left there (C7)', () => {
    const E = (l: 'he' | 'en') => EXPORT_STRINGS[l];
    for (const l of ['he', 'en'] as const) {
      const e = E(l);
      for (const text of [e.allClear, e.flashPass, e.loudOk('−16.0'), e.loudLow('−20.0'), e.loudHigh('−9.0'), e.flashRow, e.flashPending, e.preSummary(0, 0, 0)]) expect(judges(text), text).toBe(false);
      for (const code of [...QC_CODES, ...PREFLIGHT_CODES_ENGLISH_ONLY_BEFORE_QC]) expect(e.issue[code]!.slice(0, 2).some(judges), `${l} ${code}`).toBe(false);
    }
    expect(EXPORT_STRINGS.he.flashPass).not.toContain('עבר');
    const sheet = fs.readFileSync(path.join(import.meta.dirname, '../ExportSheet.tsx'), 'utf8');
    const checks = sheet.slice(sheet.indexOf('function Checks('), sheet.indexOf('function SettingsFooter('));
    expect(checks).not.toMatch(/ShieldCheck|<Check\b/);
    const card = fs.readFileSync(path.join(import.meta.dirname, '../send/ChecksResult.tsx'), 'utf8');
    expect(card).not.toMatch(/ShieldCheck|<Check\b/);
  });
  void PREFLIGHT_SHOWN_CODES;
});
