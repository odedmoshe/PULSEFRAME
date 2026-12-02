/**
 * The network edge of «יצירה» (wave 8 generate, builder W2; contract.ts GenerateTransport, verify C4 and C6). ONE provider request,
 * never retried, through the safe downloader (connectors/fetch.ts safeOpen):
 * - allowHosts = the descriptor's apiHosts (every hop), secretHeaders = [auth.keyHeader] (dropped on a redirect to another host), the
 *   key in that header only; a built URL that carries a `key` query parameter or leads outside apiHosts is refused BEFORE connecting;
 * - the answer is read capped at GEN_LIMITS.maxAnswerBytes; the key never appears in a result, a reason or an error (reasons are the
 *   downloader's own sentences, which name hosts, never URLs or headers).
 *
 * The C6 split. `sent: false` = no byte reached the service, the job releases the row: link_address_refused, link_not_http,
 * host_not_allowed ON THE FIRST HOP, an abort before the call started, and a connect failure (the downloader's `network` refusal whose
 * system code is ECONNREFUSED, ENOTFOUND, EAI_AGAIN, EHOSTUNREACH, ENETUNREACH or EADDRNOTAVAIL). `sent: true, lost: true` = the request
 * may have been written and its answer is gone, the row stays 'unknown': header_timeout, stalled, canceled during the call, every
 * other network failure, too_many_redirects and host_not_allowed on a LATER hop (the service answered a redirect: it had the
 * request), and an answer longer than the cap.
 * Written or not (integration 2026-12-02): safeOpen's additive `onRequestWritten` hook says when hop 0's whole request was handed to
 * the connection (the request's 'finish', which comes only after the connection is made). A cancel, a header timeout or a network
 * failure BEFORE that is `sent: false` (released: nothing reached the service); after it, as above (unknown, the safe side).
 *
 * fetchOutput: an output given as a URL, no key, allowHosts = the descriptor's outputHosts (every hop; a host outside them or an empty
 *   list is refused before connecting), the address floor as well, status 200 only, capped per task.
 */
import { GEN_LIMITS } from '@pulseframe/core';
import type { GenBuiltRequest, GeneratorDescriptor } from '@pulseframe/providers';
import { FetchRefusal, readCapped, safeOpen } from '../connectors/fetch.ts';
import type { GenerateSendResult, GenerateTransport } from './contract.ts';

/** True once W2 has built the transport. */
export const GENERATE_TRANSPORT_BUILT: boolean = true;

const USER_AGENT = 'PULSEFRAME-Studio';
/** The downloader's network refusals that happen before any byte of the request leaves (the system code it puts in its sentence). */
const CONNECT_CODES = /\((ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL)\)$/;

/** Why fetchOutput gave up (the job maps it: output_too_large, else the output is lost). */
export class GenerateOutputError extends Error {
  constructor(readonly code: 'output_too_large' | 'output_status' | 'output_network' | 'output_host', message: string) { super(message); }
}

export interface GenerateTransportOptions {
  /** TESTS only (labelled): shorter downloader timers than SOURCES_LIMITS */ headerTimeoutMs?: number; idleTimeoutMs?: number;
}

function hostOf(url: string): string | null { try { return new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return null; } }

/** The C6 split of a downloader refusal (see the header). `firstHost` is the host of the built URL. */
export function splitRefusal(e: unknown, firstHost: string | null, written?: boolean): GenerateSendResult {
  if (!(e instanceof FetchRefusal)) return { sent: true, lost: true, reason: 'the request failed in an unexpected way after it was started' };
  // `written === false`: hop 0's request never left (onRequestWritten did not fire) — nothing reached the service
  if (written === false && (e.code === 'canceled' || e.code === 'header_timeout' || e.code === 'network')) return { sent: false, reason: e.message };
  switch (e.code) {
    case 'link_address_refused': case 'link_not_http': return { sent: false, reason: e.message };
    case 'host_not_allowed': return e.host !== null && e.host === firstHost ? { sent: false, reason: e.message } : { sent: true, lost: true, reason: e.message };
    case 'network': return CONNECT_CODES.test(e.message) ? { sent: false, reason: e.message } : { sent: true, lost: true, reason: e.message };
    default: return { sent: true, lost: true, reason: e.message }; // header_timeout, stalled, canceled, too_many_redirects
  }
}

export function createGenerateTransport(o: GenerateTransportOptions = {}): GenerateTransport {
  const timers = { ...(o.headerTimeoutMs ? { headerTimeoutMs: o.headerTimeoutMs } : {}), ...(o.idleTimeoutMs ? { idleTimeoutMs: o.idleTimeoutMs } : {}) };
  return {
    async send(d: GeneratorDescriptor, built: GenBuiltRequest, key: string, opts): Promise<GenerateSendResult> {
      if (d.auth.kind !== 'key') return { sent: false, reason: `${d.name.en} takes no key: this transport sends keyed requests only` };
      const keyHeader = d.auth.keyHeader;
      const host = hostOf(built.url);
      let u: URL | null = null;
      try { u = new URL(built.url); } catch { u = null; }
      if (!u || !host) return { sent: false, reason: 'the adapter built a request that is not a web address' };
      if ([...u.searchParams.keys()].some((k) => k.toLowerCase() === 'key')) return { sent: false, reason: 'the adapter put a key in the address; keys travel in a header only' };
      if (!d.apiHosts.includes(host)) return { sent: false, reason: `the adapter built a request to ${host}, which is not one of ${d.name.en}'s API hosts` };
      if (Object.keys(built.headers).some((h) => h.toLowerCase() === keyHeader.toLowerCase())) return { sent: false, reason: 'the adapter put the key header in its request; the transport alone adds it' };
      if (opts.signal.aborted) return { sent: false, reason: 'stopped before anything was sent' };
      let written = false;
      try {
        const res = await safeOpen(built.url, {
          userAgent: USER_AGENT, method: built.method,
          headers: { ...built.headers, [keyHeader]: key },
          body: typeof built.body === 'string' ? built.body : Buffer.from(built.body.buffer, built.body.byteOffset, built.body.byteLength),
          allowHosts: d.apiHosts, secretHeaders: [keyHeader], signal: opts.signal, onRequestWritten: () => { written = true; },
          ...(opts.policy ? { policy: opts.policy } : {}), ...timers,
        });
        let body: Buffer;
        try { body = await readCapped(res.body, GEN_LIMITS.maxAnswerBytes); } catch (e) { return splitRefusal(e, host, true); }
        return { sent: true, lost: false, status: res.status, headers: { ...res.headers }, body: new Uint8Array(body.buffer, body.byteOffset, body.byteLength) };
      } catch (e) {
        return splitRefusal(e, host, written);
      }
    },

    async fetchOutput(url: string, maxBytes: number, opts) {
      const host = hostOf(url);
      if (!host || !opts.hosts.includes(host)) {
        throw new GenerateOutputError('output_host', opts.hosts.length
          ? `the service gave a file at ${host ?? 'an address that is not a web address'}, which is not one of its file hosts (${opts.hosts.join(', ')}); nothing was fetched`
          : `the service gave a file at ${host ?? 'an address that is not a web address'}, but it returns its files inline; nothing was fetched`);
      }
      let res;
      try {
        res = await safeOpen(url, { userAgent: USER_AGENT, method: 'GET', signal: opts.signal, allowHosts: [...opts.hosts], ...(opts.policy ? { policy: opts.policy } : {}), ...timers });
      } catch (e) {
        throw new GenerateOutputError('output_network', e instanceof Error ? e.message : 'the file could not be fetched');
      }
      if (res.status !== 200) { res.body.resume(); res.body.destroy(); throw new GenerateOutputError('output_status', `${res.host} answered ${res.status} for the file`); }
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) { res.body.destroy(); throw new GenerateOutputError('output_too_large', `the file is ${declared} bytes, more than ${maxBytes}`); }
      try {
        const bytes = await readCapped(res.body, maxBytes);
        const ct = res.headers['content-type'];
        return { bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), contentType: typeof ct === 'string' ? ct : null };
      } catch (e) {
        const m = e instanceof Error ? e.message : 'the file ended early';
        throw new GenerateOutputError(/longer than/.test(m) ? 'output_too_large' : 'output_network', m);
      }
    },
  };
}
