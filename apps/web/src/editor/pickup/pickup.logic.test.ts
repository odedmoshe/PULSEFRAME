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
