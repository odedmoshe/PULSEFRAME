import { describe, expect, it } from 'vitest';
import type { PickupEventView, PickupLinkView } from '@pulseframe/core';
import { mergePickupEvent } from './pickup.logic.ts';

const ev = (over: Partial<PickupEventView> = {}): PickupEventView => ({ pickupId: 'pku_1', projectId: 'prj_1', jobId: 'job_1', state: 'waiting', closeReason: null, issuedAt: 'a', claimUntil: 'b', closesAt: 'c', closedAt: null, device: null, fileBytes: 1000, ...over });
describe('mergePickupEvent', () => {
  it('keeps the url only while the link waits; the event\'s fields win', () => {
    const link: PickupLinkView = { ...ev(), address: '192.168.1.20', port: 8789, url: 'http://192.168.1.20:8789/#t' };
    expect(mergePickupEvent({ pku_1: link }, ev()).pku_1!.url).toBe(link.url);
    const claimed = mergePickupEvent({ pku_1: link }, ev({ state: 'sending', device: { ip: '192.168.1.34', claimedAt: 'd', sentInFullAt: null, bytesSent: 0 } }));
    expect(claimed.pku_1).toMatchObject({ state: 'sending', url: null, address: '192.168.1.20', device: { ip: '192.168.1.34' } });
  });
  it('records a link it never saw without a url', () => expect(mergePickupEvent({}, ev()).pku_1).toMatchObject({ address: '', port: 0, url: null }));
});

describe('dialog logic', () => {
  it('clock, link of a job, problems, controls, close-cancels', async () => {
    const { pickupClock, linkOfJob, problemOf, controlsFor, closeCancels } = await import('./pickup.logic.ts');
    expect([pickupClock(600_000), pickupClock(59_001), pickupClock(-5)]).toEqual(['10:00', '1:00', '0:00']);
    const a: PickupLinkView = { ...ev({ pickupId: 'a', state: 'closed', issuedAt: '2026-12-01T10:00:00Z' }), address: '', port: 0, url: null };
    const b: PickupLinkView = { ...ev({ pickupId: 'b', state: 'waiting', issuedAt: '2026-12-01T09:00:00Z' }), address: '', port: 0, url: 'u' };
    expect(linkOfJob({ a, b }, 'job_1')!.pickupId).toBe('b');
    expect(linkOfJob({ a, b }, 'job_2')).toBeNull();
    expect(problemOf('not_sendable', { reason: 'browser_route' })).toEqual({ key: 'browser_route' });
    expect(problemOf('pickup_listen_failed', { port: 8789 })).toEqual({ key: 'pickup_listen_failed', port: 8789 });
    expect(problemOf('no_private_network', {})).toEqual({ key: 'no_private_network' });
    expect(controlsFor(null)).toEqual({ qr: false, cancel: false, renew: false, start: true });
    expect(controlsFor(b)).toEqual({ qr: true, cancel: true, renew: true, start: false });
    expect(controlsFor({ state: 'sending', url: null })).toEqual({ qr: false, cancel: true, renew: false, start: false });
    expect(controlsFor(a)).toEqual({ qr: false, cancel: false, renew: true, start: false });
    expect([closeCancels(b), closeCancels({ state: 'sending' }), closeCancels(null)]).toEqual([true, false, false]);
  });
});
