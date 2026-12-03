/**
 * The «יצירה» network edge (generate/transport.ts; verify C4, C6) with the real Gemini adapter against the LABELLED double
 * `double: gemini-gen` (packages/evals/src/doubles/generate) on 127.0.0.9 port 0, reached through the injected test address policy
 * (doublePolicy: 127.0.0.9 public, 127.0.0.10 private, everything else the default refusal). No service is contacted; the key is the
 * double's labelled stand-in. Short downloader timers (labelled test option) keep the stall cases quick.
 */
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGeminiAdapter, type GenBuiltRequest, type GeneratorDescriptor, type GenRequest } from '@pulseframe/providers';
import { codedPng, codeOf } from '../../../../packages/evals/src/doubles/generate/media.ts';
import { DOUBLE_PRIVATE_HOST, doublePolicy, GEMINI_DOUBLE_KEY, startGeminiDouble, type GeminiDouble } from '../../../../packages/evals/src/doubles/generate/gemini.ts';
import { startLinkHost, type LinkHost } from '../../../../packages/evals/src/doubles/sources/doubles.ts';
import { defaultAddressPolicy, FetchRefusal } from '../connectors/fetch.ts';
import { createGenerateTransport, GENERATE_TRANSPORT_BUILT, GenerateOutputError, splitRefusal } from './transport.ts';
import type { GenerateSendResult } from './contract.ts';

const policy = doublePolicy(defaultAddressPolicy); // labelled test policy
const MODEL = 'gemini-3.1-flash-image';
const PATH = `/v1beta/models/${MODEL}:generateContent`;
let dbl: GeminiDouble, target: GeminiDouble, files: LinkHost;
let pics: Buffer[];
const transport = createGenerateTransport({ headerTimeoutMs: 600, idleTimeoutMs: 400 }); // labelled short timers
const results: unknown[] = [];
const words = (over: Partial<GenRequest> = {}): GenRequest => ({ task: 'image', model: MODEL, prompt: 'a red kite over the sea', candidates: 1, size: null, input: null, clientRequestId: 'c1', ...over });
async function send(built: GenBuiltRequest, d: GeneratorDescriptor, o: { signal?: AbortSignal; policy?: typeof policy | undefined } = {}): Promise<GenerateSendResult> {
  const r = await transport.send(d, built, GEMINI_DOUBLE_KEY, { signal: o.signal ?? new AbortController().signal, ...('policy' in o ? (o.policy ? { policy: o.policy } : {}) : { policy }) });
  results.push(r);
  return r;
}

beforeAll(async () => {
  pics = [codedPng(0x21), codedPng(0x22), codedPng(0x23)];
  dbl = await startGeminiDouble({ fallback: { kind: 'pictures', pngs: [pics[0]!, pics[1]!] } });
  target = await startGeminiDouble({ host: DOUBLE_PRIVATE_HOST, requireKey: false, fallback: { kind: 'pictures', pngs: [pics[2]!] } });
  files = await startLinkHost();
}, 60_000);
afterAll(async () => {
  // key walk: no result of any test carries the key
  expect(JSON.stringify(results, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v))).not.toContain(GEMINI_DOUBLE_KEY);
  await dbl?.close(); await target?.close(); await files?.close();
});

describe('generate transport (C4, C6)', () => {
  it('is built; one request reaches the double with the key in its header only, and the adapter reads the answer', async () => {
    expect(GENERATE_TRANSPORT_BUILT).toBe(true);
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    const before = dbl.seen.length;
    const r = await send(a.build(words()), a.descriptor);
    expect(r).toMatchObject({ sent: true, lost: false, status: 200 });
    expect(dbl.seen.length).toBe(before + 1);
    const s = dbl.seen.at(-1)!;
    expect(s.path).toBe(PATH);
    expect(s.headers['x-goog-api-key']).toBe(GEMINI_DOUBLE_KEY);
    expect(s.headers['user-agent']).toBe('PULSEFRAME-Studio');
    expect(s.headers.referer).toBeUndefined();
    expect(s.prompt).toBe('a red kite over the sea');
    if (r.sent && !r.lost) {
      expect(r.headers['x-double']).toBe('gemini-gen');
      const p = a.parse(r.status, r.body, r.headers);
      expect(p.state === 'done' && p.outputs.map((o) => (o.kind === 'inline' ? codeOf(Buffer.from(o.base64, 'base64')) : null))).toEqual([0x21, 0x22]);
    }
  }, 30_000);

  it('image-edit: the picture the double received hashes to attachments[0].sha256 (C5)', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    const built = a.build(words({ task: 'image-edit', input: { assetId: 'asset_1', bytes: new Uint8Array(pics[1]!), mimeType: 'image/png', w: 512, h: 288, sha256: 'x' } }));
    expect((await send(built, a.descriptor)).sent).toBe(true);
    expect(dbl.seen.at(-1)!.pictureSha256).toBe(built.attachments[0]!.sha256);
  });

  it('service refusals and errors come back as answers the adapter maps', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    dbl.answers.push({ kind: 'refusal', via: 'finish', code: 'IMAGE_SAFETY', text: 'double: not made' }, { kind: 'error', status: 401, status_code: 'authentication', message: 'double: key' }, { kind: 'error', status: 429, status_code: 'quota_exceeded', message: 'double: quota' });
    const parsed = [];
    for (let i = 0; i < 3; i++) { const r = await send(a.build(words()), a.descriptor); if (r.sent && !r.lost) parsed.push(a.parse(r.status, r.body, r.headers)); }
    expect(parsed.map((p) => (p.state === 'failed' ? p.code : p.state === 'refused' ? p.providerCode : p.state))).toEqual(['IMAGE_SAFETY', 'provider_unauthorized', 'provider_no_credit']);
  });

  it('refuses before connecting: a host outside apiHosts, a key in the address, a key header from the adapter, an abort before the call', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    const before = dbl.seen.length;
    const built = a.build(words());
    expect(await send(built, { ...a.descriptor, apiHosts: ['generativelanguage.googleapis.com'] })).toMatchObject({ sent: false });
    expect(await send({ ...built, url: `${built.url}?key=${'leak'}` }, a.descriptor)).toMatchObject({ sent: false, reason: expect.stringMatching(/header only/) });
    expect(await send({ ...built, headers: { ...built.headers, 'X-Goog-Api-Key': 'x' } }, a.descriptor)).toMatchObject({ sent: false });
    const ac = new AbortController(); ac.abort();
    expect(await send(built, a.descriptor, { signal: ac.signal })).toMatchObject({ sent: false });
    expect(dbl.seen.length).toBe(before);
  });

  it('nothing sent: the default address policy refuses the loopback double; a closed port is a connect failure', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    const before = dbl.seen.length;
    expect(await send(a.build(words()), a.descriptor, { policy: undefined })).toMatchObject({ sent: false });
    expect(dbl.seen.length).toBe(before);
    const free = await new Promise<number>((r) => { const s = net.createServer().listen(0, '127.0.0.9', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
    const closed = createGeminiAdapter({ baseUrl: `http://127.0.0.9:${free}` });
    expect(await send(closed.build(words()), closed.descriptor)).toMatchObject({ sent: false, reason: expect.stringMatching(/ECONNREFUSED/) });
  });

  it('a redirect to another host never carries x-goog-api-key (C4); outside apiHosts it is refused and counted as sent', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    dbl.answers.push({ kind: 'redirect', to: target.url + PATH, status: 307 });
    const both = { ...a.descriptor, apiHosts: [dbl.host, target.host] };
    const r = await send(a.build(words()), both);
    expect(r).toMatchObject({ sent: true, lost: false, status: 200 });
    const got = target.seen.at(-1)!;
    expect(Object.keys(got.headers).map((h) => h.toLowerCase())).not.toContain('x-goog-api-key');
    expect(got.prompt).toBe('a red kite over the sea'); // 307 keeps the POST body
    const seenByTarget = target.seen.length;
    dbl.answers.push({ kind: 'redirect', to: target.url + PATH, status: 307 });
    expect(await send(a.build(words()), a.descriptor)).toMatchObject({ sent: true, lost: true, reason: expect.stringMatching(/not one of its API hosts/) });
    expect(target.seen.length).toBe(seenByTarget);
  });

  it('sent and lost: no answer (header timeout), headers then silence (stalled), cancel during the call', async () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    dbl.answers.push({ kind: 'stall' });
    expect(await send(a.build(words()), a.descriptor)).toMatchObject({ sent: true, lost: true });
    dbl.answers.push({ kind: 'stall', afterHeaders: true });
    expect(await send(a.build(words()), a.descriptor)).toMatchObject({ sent: true, lost: true });
    dbl.answers.push({ kind: 'stall' });
    const ac = new AbortController();
    const slow = createGenerateTransport({ headerTimeoutMs: 10_000 });
    const p = slow.send(a.descriptor, a.build(words()), GEMINI_DOUBLE_KEY, { signal: ac.signal, policy });
    await new Promise((r) => setTimeout(r, 150));
    expect(dbl.stalled).toBeGreaterThan(0); // the double holds the request: it was received
    ac.abort();
    const r = await p; results.push(r);
    expect(r).toMatchObject({ sent: true, lost: true });
  }, 30_000);

  it('a cancel before the request was written is NOT sent (onRequestWritten never fired): the row is released, not unknown', async () => {
    // a listener on the double's host that accepts the connection and never reads: a body far larger than the socket buffers is never
    // written whole, so hop 0's request never finishes; the stop comes while the transport is still writing
    const held: net.Socket[] = [];
    const sink = net.createServer((s) => { held.push(s); s.pause(); s.on('error', () => {}); });
    await new Promise<void>((r) => sink.listen(0, dbl.host, () => r()));
    try {
      const port = (sink.address() as net.AddressInfo).port;
      const a = createGeminiAdapter({ baseUrl: `http://${dbl.host}:${port}` });
      const built = { ...a.build(words()), body: JSON.stringify({ pad: 'x'.repeat(64 * 1024 * 1024) }) };
      const ac = new AbortController();
      const slow = createGenerateTransport({ headerTimeoutMs: 10_000 });
      const p = slow.send(a.descriptor, built, GEMINI_DOUBLE_KEY, { signal: ac.signal, policy });
      await new Promise((r) => setTimeout(r, 300));
      ac.abort();
      const r = await p; results.push({ ...r });
      expect(r).toMatchObject({ sent: false });
    } finally { for (const s of held) s.destroy(); await new Promise<void>((r) => sink.close(() => r())); }
  }, 30_000);

  it('the split by written: before the request was written a stop, a header timeout or a network failure is not sent; after, unknown', () => {
    for (const c of ['canceled', 'header_timeout', 'network'] as const) {
      expect(splitRefusal(new FetchRefusal(c, 'x (ECONNRESET)', 'h'), 'h', false).sent).toBe(false);
      expect(splitRefusal(new FetchRefusal(c, 'x (ECONNRESET)', 'h'), 'h', true)).toMatchObject({ sent: true, lost: true });
    }
    for (const c of ['stalled', 'too_many_redirects'] as const) expect(splitRefusal(new FetchRefusal(c, 'x', 'h'), 'h', true)).toMatchObject({ sent: true, lost: true });
  });

  it('the C6 split of each downloader refusal', () => {
    const f = (code: ConstructorParameters<typeof FetchRefusal>[0], msg = 'x', host: string | null = 'h') => splitRefusal(new FetchRefusal(code, msg, host), 'h');
    expect(f('link_address_refused').sent).toBe(false);
    expect(f('link_not_http').sent).toBe(false);
    expect(f('host_not_allowed').sent).toBe(false);
    expect(f('host_not_allowed', 'x', 'other')).toMatchObject({ sent: true, lost: true });
    expect(f('network', 'h could not be reached (ENOTFOUND)').sent).toBe(false);
    expect(f('network', 'h could not be reached (ECONNRESET)')).toMatchObject({ sent: true, lost: true });
    for (const c of ['header_timeout', 'stalled', 'canceled', 'too_many_redirects'] as const) expect(f(c)).toMatchObject({ sent: true, lost: true });
    expect(splitRefusal(new Error('?'), 'h')).toMatchObject({ sent: true, lost: true });
  });
});

describe('generate transport: fetchOutput (the descriptor\'s outputHosts and the address floor, no key)', () => {
  const hostOfUrl = (u: string) => new URL(u).hostname;
  it('fetches a file, refuses one too large or not 200, and never sends a key', async () => {
    const url = files.put('/out.png', { bytes: pics[0]!, contentType: 'image/png' });
    const hosts = [hostOfUrl(url)];
    const got = await transport.fetchOutput(url, 1_000_000, { signal: new AbortController().signal, hosts, policy });
    expect(Buffer.from(got.bytes).equals(pics[0]!)).toBe(true);
    expect(got.contentType).toBe('image/png');
    expect(Object.keys(files.seen.at(-1)!.headers)).not.toContain('x-goog-api-key');
    const err = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof GenerateOutputError ? e.code : String(e); } };
    expect(await err(transport.fetchOutput(url, 100, { signal: new AbortController().signal, hosts, policy }))).toBe('output_too_large');
    const chunked = files.put('/chunked.png', { bytes: pics[0]!, contentType: 'image/png', noContentLength: true });
    expect(await err(transport.fetchOutput(chunked, 100, { signal: new AbortController().signal, hosts, policy }))).toBe('output_too_large');
    expect(await err(transport.fetchOutput(`${files.url}/missing.png`, 1000, { signal: new AbortController().signal, hosts, policy }))).toBe('output_status');
    expect(await err(transport.fetchOutput(url, 1000, { signal: new AbortController().signal, hosts }))).toBe('output_network'); // default policy: loopback refused
  });
  it('refuses a host outside outputHosts (and an empty list) before connecting, and a redirect hop to another host', async () => {
    const url = files.put('/only.png', { bytes: pics[0]!, contentType: 'image/png' });
    const err = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof GenerateOutputError ? `${e.code}: ${e.message}` : String(e); } };
    const seen = files.seen.length;
    expect(await err(transport.fetchOutput(url, 1_000_000, { signal: new AbortController().signal, hosts: [], policy }))).toMatch(/^output_host: .*returns its files inline/);
    expect(await err(transport.fetchOutput(url, 1_000_000, { signal: new AbortController().signal, hosts: ['files.example.invalid'], policy }))).toMatch(/^output_host: .*not one of its file hosts/);
    expect(files.seen.length).toBe(seen); // nothing reached the file host
    const hop = files.put('/hop.png', { bytes: Buffer.alloc(0), redirectTo: 'https://elsewhere.example.invalid/x.png' });
    expect(await err(transport.fetchOutput(hop, 1_000_000, { signal: new AbortController().signal, hosts: [hostOfUrl(hop)], policy }))).toMatch(/^output_network: .*elsewhere\.example\.invalid/);
  });
});
