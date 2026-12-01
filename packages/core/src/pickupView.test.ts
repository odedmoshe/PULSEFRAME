/** The pickup contract's numbers and words (wave 8 pickup pre-pass; ADR-0035, pickup-verify.md C1, C3, C10). */
import { describe, expect, it } from 'vitest';
import { PICKUP_CLAIM_MS, PICKUP_CLOSE_REASONS, PICKUP_CUTS_IN_FLIGHT, PICKUP_MAX_BAD, PICKUP_MAX_BAD_PER_PEER, PICKUP_MAX_DEVICES, PICKUP_MAX_LIFE_MS, PICKUP_MAX_LIVE, PICKUP_PAGE_TITLE, PICKUP_STATUS_WORDS, PICKUP_TICKET_BYTES, PICKUP_TICKET_PATTERN, PICKUP_TOKEN_BYTES, PICKUP_TOKEN_PATTERN, pickupStatus } from './index.ts';

describe('pickup contract', () => {
  it('the owner\'s numbers: 128-bit token, 256-bit ticket, 10 minutes to claim, 30 at most, one device, three live links, lockout 3 per peer and 5 in all', () => {
    expect([PICKUP_TOKEN_BYTES * 8, PICKUP_TICKET_BYTES * 8, PICKUP_CLAIM_MS, PICKUP_MAX_LIFE_MS, PICKUP_MAX_DEVICES, PICKUP_MAX_LIVE, PICKUP_MAX_BAD_PER_PEER, PICKUP_MAX_BAD]).toEqual([128, 256, 600_000, 1_800_000, 1, 3, 3, 5]);
    expect(Buffer.alloc(PICKUP_TOKEN_BYTES).toString('base64url')).toMatch(PICKUP_TOKEN_PATTERN);
    expect(Buffer.alloc(PICKUP_TICKET_BYTES).toString('base64url')).toMatch(PICKUP_TICKET_PATTERN);
    for (const bad of ['a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}%`, `${'a'.repeat(42)}.`, `${'a'.repeat(42)}=`]) expect(PICKUP_TICKET_PATTERN.test(bad), bad).toBe(false);
  });
  it('only \'sent\' leaves in-flight answers running; every other close reason cuts them (C9)', () => {
    expect(Object.keys(PICKUP_CUTS_IN_FLIGHT).sort()).toEqual([...PICKUP_CLOSE_REASONS].sort());
    expect(PICKUP_CLOSE_REASONS.filter((r) => !PICKUP_CUTS_IN_FLIGHT[r])).toEqual(['sent']);
  });
  it('the verifier\'s words (C10), both languages for every key, and the status of each view', () => {
    expect(Object.keys(PICKUP_STATUS_WORDS.en).sort()).toEqual(Object.keys(PICKUP_STATUS_WORDS.he).sort());
    const he = PICKUP_STATUS_WORDS.he;
    expect([he.waiting, he.sending, he.sent, he.expired, he.owner]).toEqual(['ממתין לטלפון', 'בשליחה…', 'נשלח במלואו', 'פג תוקף', 'בוטל']);
    expect(Object.values(he).join(' ')).not.toMatch(/בהורדה|ירד|נשמר בטלפון/);
    expect(pickupStatus({ state: 'waiting', closeReason: null })).toBe('waiting');
    expect(pickupStatus({ state: 'sending', closeReason: null })).toBe('sending');
    expect(pickupStatus({ state: 'closed', closeReason: 'max-life' })).toBe('expired');
    for (const r of PICKUP_CLOSE_REASONS) expect(he[pickupStatus({ state: 'closed', closeReason: r })], r).toBeTruthy();
  });
  it('the page title never names a film (C2)', () => expect(PICKUP_PAGE_TITLE).toBe('PULSEFRAME · קבלת קובץ / Receive a file'));
});
