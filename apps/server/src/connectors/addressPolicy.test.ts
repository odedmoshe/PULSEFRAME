/**
 * The downloader's address floor against the IANA special-purpose registries (whole-system audit 2026-12-02, round 2): table-driven,
 * addresses only (classifyAddress), no connection is made. IPv6 forms that carry an IPv4 address (mapped, compatible, NAT64, 6to4,
 * Teredo) are as strict as the address they carry.
 */
import { describe, expect, it } from 'vitest';
import { classifyAddress, defaultAddressPolicy } from './fetch.ts';

const verdict = (a: string) => classifyAddress(defaultAddressPolicy, a).verdict;
/** Teredo: server 65.54.227.120; client address = the given IPv4 with every bit flipped (groups 7 and 8). */
const teredo = (client: string) => {
  const o = client.split('.').map(Number);
  const hex = (a: number, b: number) => (((a << 8) | b) ^ 0xffff).toString(16);
  return `2001:0:4136:e378:8000:63bf:${hex(o[0]!, o[1]!)}:${hex(o[2]!, o[3]!)}`;
};

const TABLE: [string, 'refuse' | 'private' | 'public'][] = [
  // IPv4 registry
  ['0.0.0.0', 'refuse'], ['0.1.2.3', 'refuse'], ['127.0.0.1', 'refuse'], ['127.255.255.254', 'refuse'],
  ['169.254.169.254', 'refuse'], ['192.0.0.8', 'refuse'], ['192.0.2.10', 'refuse'], ['192.88.99.1', 'refuse'],
  ['198.18.0.1', 'refuse'], ['198.19.255.255', 'refuse'], ['198.51.100.7', 'refuse'], ['203.0.113.9', 'refuse'],
  ['224.0.0.1', 'refuse'], ['239.255.255.250', 'refuse'], ['240.0.0.1', 'refuse'], ['255.255.255.255', 'refuse'],
  ['10.1.2.3', 'private'], ['172.16.0.1', 'private'], ['172.31.255.255', 'private'], ['192.168.1.20', 'private'],
  ['100.64.0.1', 'private'], ['100.127.255.255', 'private'],
  ['8.8.8.8', 'public'], ['100.128.0.1', 'public'], ['172.32.0.1', 'public'], ['198.20.0.1', 'public'], ['192.31.196.1', 'public'],
  // IPv6 registry
  ['::', 'refuse'], ['::1', 'refuse'], ['fe80::1', 'refuse'], ['ff02::1', 'refuse'], ['fec0::1', 'refuse'],
  ['64:ff9b:1::1', 'refuse'], ['100::1', 'refuse'], ['2001:2::1', 'refuse'], ['2001:db8::1', 'refuse'], ['2001:10::1', 'refuse'],
  ['3fff::1', 'refuse'], ['5f00::1', 'refuse'], ['fd00::1', 'private'], ['2606:4700::1111', 'public'],
  // IPv6 carrying IPv4: mapped, compatible, NAT64 (well-known prefix), 6to4, Teredo
  ['::ffff:127.0.0.1', 'refuse'], ['::ffff:7f00:1', 'refuse'], ['::ffff:169.254.169.254', 'refuse'], ['::ffff:192.168.0.1', 'private'], ['::ffff:8.8.8.8', 'public'],
  ['::127.0.0.1', 'refuse'], ['64:ff9b::127.0.0.1', 'refuse'], ['64:ff9b::a9fe:a9fe', 'refuse'], ['64:ff9b::8.8.8.8', 'public'],
  ['2002:7f00:1::1', 'refuse'], ['2002:a9fe:a9fe::', 'refuse'], ['2002:c0a8:101::1', 'private'], ['2002:c612:1::1', 'refuse'], ['2002:808:808::1', 'public'],
  [teredo('127.0.0.1'), 'refuse'], [teredo('192.168.1.2'), 'private'], [teredo('8.8.4.4'), 'public'],
  ['2001:0:7f00:1::1', 'refuse'], // a Teredo server address on loopback
  // not an address at all
  ['example.org', 'refuse'],
];

describe('downloader address policy (IANA special-purpose registries)', () => {
  it.each(TABLE)('%s → %s', (address, expected) => { expect(verdict(address)).toBe(expected); });
});
