/** Lead contract of the pickup dialog's ids and words (wave 8 pre-pass): ids unique; every word the dialog reads exists in both languages. */
import { describe, expect, it } from 'vitest';
import { PICKUP_CLOSE_REASONS } from '@pulseframe/core';
import { PICKUP_HE } from '@pulseframe/i18n';
import { PICKUP_TESTIDS } from './pickup.testids.ts';
import { pickupStatusWord, pickupT } from './pickup.strings.ts';

describe('pickup dialog contract', () => {
  it('test ids are unique and kebab-case', () => {
    const ids = Object.values(PICKUP_TESTIDS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^pickup-[a-z0-9-]+$/);
  });
  it('pickupT reads every pickup.* word in both languages and fills placeholders', () => {
    for (const key of Object.keys(PICKUP_HE).filter((k) => k.startsWith('pickup.') && !k.startsWith('pickup.page.')).map((k) => k.slice(7))) for (const lang of ['he', 'en'] as const) expect(pickupT(lang)(key), `${lang} ${key}`).not.toBe(key);
    expect(pickupT('he')('receivedOn', { ip: '192.168.1.34' })).toBe('התקבל במכשיר אחד · 192.168.1.34');
    expect(pickupT('he')('open')).toBe('הורדה לטלפון');
  });
  it('the status words for every close reason, in both languages', () => {
    expect(pickupStatusWord('he', { state: 'sending', closeReason: null })).toBe('בשליחה…');
    for (const r of PICKUP_CLOSE_REASONS) for (const lang of ['he', 'en'] as const) expect(pickupStatusWord(lang, { state: 'closed', closeReason: r }).length, `${lang} ${r}`).toBeGreaterThan(1);
  });
});
