/**
 * Keeps the Hebrew of «הקלטה» (packages/i18n/src/capture.ts HE_CAPTURE) in step with the fixed English of core CAPTURE_REFUSALS (the op)
 * and RECORDING_API (the routes): every sentence is worded in Hebrew with a next step by its own pattern, and every pattern is used. Also:
 * the shared strings exist in both languages with the same keys; Hebrew is plural-addressed and never calls the delay «השהיה» (pause);
 * nothing calls a take good or in sync. W1 adds the provoked versions once the body and the routes are built (todo below).
 */
import { describe, expect, it } from 'vitest';
import { CAPTURE_REFUSALS, RECORDING_API } from '@pulseframe/core';
import { CAPTURE_EN, CAPTURE_HE, CAPTURE_REFUSAL_PATTERNS, dictionaries, HE_CAPTURE, translateRefusal } from '../../i18n/src/index.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [
  CAPTURE_REFUSALS.notBuilt.message(), CAPTURE_REFUSALS.duplicateRole.message('camera'), CAPTURE_REFUSALS.roleMismatch.message('ast_a', 'voice'), CAPTURE_REFUSALS.layoutNeedsPair.message(),
];
const apiSentences = [
  RECORDING_API.notBuilt.message(), RECORDING_API.notARecording.message('job_a'), RECORDING_API.notYours.message(), RECORDING_API.closed.message('succeeded'),
  RECORDING_API.outOfOrder.message(3), RECORDING_API.busy.message(), RECORDING_API.resendDiffers.message(2), RECORDING_API.partTooLarge.message(33554432),
  RECORDING_API.capReached.message(2147483648), RECORDING_API.diskFull.message(), RECORDING_API.partsMissing.message(9, 7),
];

describe('capture refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = CAPTURE_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_CAPTURE[i]![1](HE_CAPTURE[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(CAPTURE_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(CAPTURE_REFUSALS).length + Object.keys(RECORDING_API).length);
  });
  it('every route refusal has its error.code wording in both languages (disk_full is the import queue\'s)', () => {
    for (const r of Object.values(RECORDING_API)) for (const lang of ['he', 'en'] as const) expect((dictionaries[lang] as Record<string, string>)[`error.code.${r.code}`], `${lang} ${r.code}`).toBeTruthy();
  });
  it.todo('W1: each op refusal provoked through place_recording and each route refusal provoked through the routes is worded by the same pattern');
});

describe('capture strings', () => {
  it('he and en have the same keys, all in the dictionaries; no «השהיה» for the delay; nothing says good or in sync', () => {
    expect(Object.keys(CAPTURE_EN).sort()).toEqual(Object.keys(CAPTURE_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(CAPTURE_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    for (const v of Object.values(CAPTURE_HE)) { expect(v).not.toMatch(/השהיה|מסונכרן|מושלם/); expect(v).not.toMatch(/\bבחר\b|\bלחץ\b/); }
    for (const v of Object.values(CAPTURE_EN)) expect(v).not.toMatch(/\bin sync\b|\bperfect\b|\bpause\b/i);
    expect(CAPTURE_HE['capture.latencyStated']).toContain('לא נמדד');
  });
});
