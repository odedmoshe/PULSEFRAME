/**
 * Keeps the Hebrew of «יצירה» (packages/i18n/src/generate.ts HE_GENERATE) in step with the fixed English of core GENERATE_OP_REFUSALS
 * (the op) and GENERATE_API (the routes): every sentence is worded in Hebrew with a next step by its own pattern, and every pattern is
 * used. Also: he and en have the same keys, every failure code has its line, and the open-warning row agent_generate is worded.
 */
import { describe, expect, it } from 'vitest';
import { GEN_FAIL_CODES, GEN_FAILURES, GENERATE_API, GENERATE_OP_REFUSALS } from '@pulseframe/core';
import { dictionaries, GENERATE_EN, GENERATE_HE, GENERATE_REFUSAL_PATTERNS, HE_GENERATE, translateRefusal } from '../../i18n/src/index.ts';
import { openWarning } from '../../../apps/server/src/autonomy-mode.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [GENERATE_OP_REFUSALS.noRecord.message(), GENERATE_OP_REFUSALS.oneThen.message(), GENERATE_OP_REFUSALS.thenKind.message('image', 'replace a sound clip'), GENERATE_OP_REFUSALS.tooShort.message('clp_1', 90)];
const apiSentences = [
  GENERATE_API.notBuilt.message(), GENERATE_API.guarded.message(), GENERATE_API.proposeOnly.message(), GENERATE_API.ownerRequired.message(), GENERATE_API.unknownService.message('dall-e'),
  GENERATE_API.unknownModel.message('m-9'), GENERATE_API.notConnected.message('Google Gemini'), GENERATE_API.priceUnknown.message('gemini-3.1-flash-image'),
  GENERATE_API.spendLimit.message('per-request', 10, 12), GENERATE_API.inputNotImage.message('ast_1'), GENERATE_API.badSize.message('9x9'), GENERATE_API.jobNotFound.message(),
  GENERATE_API.notHeld.message(), GENERATE_API.candidateUnknown.message(5), GENERATE_API.candidateGone.message(1), GENERATE_API.notYours.message(),
];

describe('generate refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = GENERATE_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_GENERATE[i]![1](HE_GENERATE[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(GENERATE_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(GENERATE_OP_REFUSALS).length + Object.keys(GENERATE_API).length);
    expect(translateRefusal('he', GENERATE_API.spendLimit.message('monthly', 500, 12))).toContain('החודשית');
  });
  it('every refusal and failure has a next step', () => {
    for (const r of [...Object.values(GENERATE_API), ...Object.values(GENERATE_OP_REFUSALS), ...Object.values(GEN_FAILURES)]) expect(r.hint.length).toBeGreaterThan(10);
  });
});

describe('generate strings', () => {
  it('he and en have the same keys, all in the dictionaries; every failure code has a line; the button is not motioncode\'s «יצירה»', () => {
    expect(Object.keys(GENERATE_EN).sort()).toEqual(Object.keys(GENERATE_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(GENERATE_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    const fails = Object.keys(GENERATE_HE).filter((k) => k.startsWith('generate.fail.')).map((k) => k.slice('generate.fail.'.length));
    expect(fails.sort()).toEqual([...GEN_FAIL_CODES].sort());
    expect(GENERATE_HE['generate.run']).toBe('יצירה עכשיו');
    expect(GENERATE_HE['generate.libraryOnly']).toBe('לספרייה בלבד');
  });
  it('the open-warning row agent_generate fills its facts in both languages', () => {
    const w = openWarning('agent_generate', { actor: 'agent:local', service: 'Google Gemini', count: 2, cents: 12, sent: 'Sent to Google Gemini: the words only' });
    expect(w.he).toContain('12'); expect(w.en).toContain('Google Gemini'); expect(w.en).not.toMatch(/\{\w+\}/);
  });
});
