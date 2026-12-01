/** The «הורדה לטלפון» dialog from props only (createElement + renderToStaticMarkup; the ds Dialog's portal and focus are the proof's). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PickupLinkView } from '@pulseframe/core';
import { PhonePickupBody, type PhonePickupBodyProps } from './PhonePickup.tsx';
import { pickupButtonShows } from './PickupButton.tsx';
import { PICKUP_TESTIDS as ID } from './pickup.testids.ts';

const T0 = Date.parse('2026-12-01T10:00:00Z');
const addresses = [{ address: '192.168.1.20', netmask: '255.255.255.0', interfaceName: 'Wi-Fi', preferred: true }, { address: '10.0.0.5', netmask: '255.0.0.0', interfaceName: 'VPN', preferred: false }];
const link = (over: Partial<PickupLinkView> = {}): PickupLinkView => ({
  pickupId: 'pku_1', projectId: 'p', jobId: 'j', state: 'waiting', closeReason: null, issuedAt: new Date(T0).toISOString(), claimUntil: new Date(T0 + 600_000).toISOString(),
  closesAt: new Date(T0 + 1_800_000).toISOString(), closedAt: null, device: null, fileBytes: 48_200_000, address: '192.168.1.20', port: 8789, url: 'http://192.168.1.20:8789/#AAAAAAAAAAAAAAAAAAAAAA', ...over,
});
const base: PhonePickupBodyProps = { lang: 'he', file: { format: 'MP4', bytes: 48_200_000, seconds: 92 }, addresses, view: null, problem: null, busy: false, now: T0, onStart() {}, onCancel() {}, onClose() {} };
const html = (p: Partial<PhonePickupBodyProps>) => renderToStaticMarkup(createElement(PhonePickupBody, { ...base, ...p }));
const id = (t: string) => `data-testid="${t}"`;

describe('PhonePickupBody', () => {
  it('before a code: the file line, the home-only sentence directly above the address and «הצגת קוד», preferred address first', () => {
    const h = html({});
    expect(h).toContain('MP4 · 48.2 MB · אורך 1:32');
    expect(h.indexOf(id(ID.homeOnly))).toBeLessThan(h.indexOf(id(ID.start)));
    expect(h.indexOf('192.168.1.20 (Wi-Fi)')).toBeLessThan(h.indexOf('10.0.0.5 (VPN)'));
    expect(h).toContain('הצגת קוד');
    expect(h).not.toContain(id(ID.qr));
    expect(h).toContain('החיבור ברשת הביתית אינו מוצפן');
  });
  it('waiting: the QR, the address to type, the countdown, «ביטול הקוד», «קוד חדש», «סגירה» that says it cancels', () => {
    const h = html({ view: link(), now: T0 + 30_000 });
    for (const t of [ID.qr, ID.cancel, ID.renew, ID.close, ID.countdown, ID.status]) expect(h).toContain(id(t));
    expect(h).toContain('ממתין לטלפון');
    expect(h).toContain('הקוד תקף עוד 9:30');
    expect(h).toContain('http://192.168.1.20:8789/#AAAAAAAAAAAAAAAAAAAAAA');
    expect(h).toContain('סגירת החלון מבטלת את הקוד');
    expect(h).not.toContain(id(ID.start));
  });
  it('sending with bytes, then sent in full; expired', () => {
    const sending = html({ view: link({ state: 'sending', url: null, device: { ip: '192.168.1.34', claimedAt: 'x', sentInFullAt: null, bytesSent: 12_000_000 } }) });
    expect(sending).toContain('בשליחה… · נשלחו 12.0 MB מתוך 48.2 MB');
    expect(sending).toContain('192.168.1.34');
    expect(sending).not.toContain(id(ID.qr));
    expect(sending).not.toContain(id(ID.renew));
    const sent = html({ view: link({ state: 'closed', closeReason: 'sent', url: null, device: { ip: '192.168.1.34', claimedAt: 'x', sentInFullAt: new Date(T0 + 60_000).toISOString(), bytesSent: 48_200_000 } }) });
    expect(sent).toContain('נשלח במלואו');
    expect(sent).toContain('רק בטלפון אפשר לראות אם הקובץ נשאר שם');
    expect(sent).not.toContain(id(ID.cancel));
    expect(html({ view: link({ state: 'closed', closeReason: 'expired', url: null }) })).toContain('פג תוקף');
  });
  it('honest states: no home network, the port taken (with its number), a browser-route export', () => {
    expect(html({ addresses: [] })).toContain('המחשב אינו מחובר לרשת ביתית');
    expect(html({ problem: { key: 'pickup_listen_failed', port: 8789 } })).toContain('תוכנה אחרת משתמשת בפתח 8789');
    expect(html({ problem: { key: 'browser_route' } })).toContain('הקובץ נשמר בדפדפן בלבד');
  });
  it('English', () => expect(html({ lang: 'en', view: link() })).toContain('Waiting for the phone'));
  it('the button shows only when built and in the owner\'s own session', () => {
    expect([pickupButtonShows(true, 'user:local'), pickupButtonShows(true, 'agent:x'), pickupButtonShows(true, null), pickupButtonShows(false, 'user:local')]).toEqual([true, false, false, false]);
  });
});
