// The Gemini picture adapter (wave 8 generate, W2) against the LABELLED double `double: gemini-gen` (packages/evals/src/doubles/generate).
// The double encodes the adapter's own reading of the documentation, so these tests prove build and parse agree with that reading and
// stay narrow — never that Google answers this way (laptop rows). The requests here go to the double on 127.0.0.9 through a plain
// node:http POST (a test sender, labelled); the server's transport is tested in apps/server/src/generate/transport.test.ts.
import { createHash } from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codedPng, codeOf, lyingPictures } from '../../../evals/src/doubles/generate/media.ts';
import { GEMINI_DOUBLE_KEY, GEMINI_DOUBLE_LABEL, startGeminiDouble, type GeminiAnswer, type GeminiDouble } from '../../../evals/src/doubles/generate/gemini.ts';
import { GEMINI_GENERATOR } from './catalog.ts';
import { aspectRatioOf, createGeminiAdapter, GEMINI_ADAPTER_BUILT, GeminiBuildRefused, parseGeminiAnswer } from './gemini.ts';
import type { GenBuiltRequest, GenRequest } from './adapter.ts';

const MODEL = 'gemini-3.1-flash-image';
let dbl: GeminiDouble;
let pics: Buffer[];
const words = (over: Partial<GenRequest> = {}): GenRequest => ({ task: 'image', model: MODEL, prompt: 'a lighthouse at dusk, «מגדלור»', candidates: 2, size: null, input: null, clientRequestId: 'req-1', ...over });
const sha = (b: Uint8Array) => `sha256:${createHash('sha256').update(b).digest('hex')}`;

/** TEST SENDER (labelled): posts a built request to the double with the double's key; the product path is transport.ts. */
function post(b: GenBuiltRequest, key: string | null = GEMINI_DOUBLE_KEY): Promise<{ status: number; body: Buffer; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(b.url, { method: b.method, headers: { ...b.headers, ...(key ? { 'x-goog-api-key': key } : {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), headers: res.headers }));
    });
    req.on('error', reject);
    req.end(b.body);
  });
}
async function roundTrip(a: GeminiAnswer, req = words()) {
  const adapter = createGeminiAdapter({ baseUrl: dbl.url });
  dbl.answers.push(a);
  const built = adapter.build(req);
  const r = await post(built);
  return { built, r, parsed: adapter.parse(r.status, r.body, r.headers) };
}

beforeAll(async () => {
  pics = [1, 2, 3, 4].map((n) => codedPng(0x100 + n));
  dbl = await startGeminiDouble({ fallback: { kind: 'pictures', pngs: [pics[0]!] } });
}, 60_000);
afterAll(async () => { await dbl?.close(); });

describe('gemini adapter: build (pure, no call)', () => {
  it('is built and keeps the catalog row; ready needs a key', () => {
    expect(GEMINI_ADAPTER_BUILT).toBe(true);
    const a = createGeminiAdapter();
    expect(a.descriptor).toBe(GEMINI_GENERATOR);
    expect(a.ready(false)).toEqual({ ok: false, state: 'not_connected' });
    expect(a.ready(true)).toEqual({ ok: true });
  });

  it('builds the documented endpoint on the one API host, the words part, no key anywhere, one request per candidate', () => {
    const b = createGeminiAdapter().build(words({ candidates: 3 }));
    expect(b.method).toBe('POST');
    expect(b.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent');
    expect(new URL(b.url).search).toBe('');
    expect(Object.keys(b.headers).map((h) => h.toLowerCase())).toEqual(['content-type']);
    expect(b.requests).toBe(3); // catalog candidates.native false (R6)
    expect(b.attachments).toEqual([]);
    const body = JSON.parse(b.body as string);
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'a lighthouse at dusk, «מגדלור»' }] }]);
    expect(body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1', imageSize: '2K' } });
    expect(JSON.stringify(body)).not.toContain('req-1'); // R7: no idempotency field is documented, none is sent
  });

  it('maps the size to an aspect ratio and the price variant', () => {
    expect(aspectRatioOf('2048x1152')).toBe('16:9');
    expect(aspectRatioOf('1152x2048')).toBe('9:16');
    const b = JSON.parse(createGeminiAdapter().build(words({ size: '1152x2048' })).body as string);
    expect(b.generationConfig.imageConfig).toEqual({ aspectRatio: '9:16', imageSize: '2K' });
  });

  it('image-edit carries the picture inline and its attachment hashes exactly the bytes in the body (C5)', () => {
    const bytes = new Uint8Array(pics[1]!);
    const b = createGeminiAdapter().build(words({ task: 'image-edit', candidates: 1, input: { assetId: 'asset_7', bytes, mimeType: 'image/png', w: 512, h: 288, sha256: 'sha256:stored-hash-not-used' } }));
    const body = JSON.parse(b.body as string);
    const part = body.contents[0].parts[1].inline_data;
    expect(part.mime_type).toBe('image/png');
    expect(sha(Buffer.from(part.data, 'base64'))).toBe(sha(bytes));
    expect(b.attachments).toEqual([{ assetId: 'asset_7', what: 'picture', sha256: sha(bytes), bytes: bytes.byteLength, w: 512, h: 288, mimeType: 'image/png' }]);
  });

  it('refuses what it will not put on the wire, before any call', () => {
    const a = createGeminiAdapter();
    const input = { assetId: 'a', bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/gif', w: 1, h: 1, sha256: 'x' };
    expect(() => a.build(words({ model: 'no-such-model' }))).toThrow(GeminiBuildRefused);
    expect(() => a.build(words({ size: '640x480' }))).toThrow(/size 640x480/);
    expect(() => a.build(words({ task: 'image-edit' }))).toThrow(/needs the picture/);
    expect(() => a.build(words({ task: 'image-edit', input }))).toThrow(/image\/gif/);
    expect(() => a.build(words({ task: 'video' }))).toThrow(/does not do video/);
    const big = { ...input, mimeType: 'image/png', bytes: new Uint8Array(16 * 1024 * 1024) };
    expect(() => a.build(words({ task: 'image-edit', input: big }))).toThrow(/20 MB/);
  });

  it('a double base URL makes the double host the only API host (tests and the proof)', () => {
    const a = createGeminiAdapter({ baseUrl: dbl.url });
    expect(a.descriptor.apiHosts).toEqual(['127.0.0.9']);
    expect(a.build(words()).url).toBe(`${dbl.url}/v1beta/models/gemini-3.1-flash-image:generateContent`);
    expect(GEMINI_GENERATOR.apiHosts).toEqual(['generativelanguage.googleapis.com']);
  });
});

describe('gemini adapter: parse against the double (every answer kind)', () => {
  it('1–4 pictures inline become inline outputs carrying the same bytes; the double read the words', async () => {
    for (const n of [1, 2, 3, 4]) {
      const { r, parsed } = await roundTrip({ kind: 'pictures', pngs: pics.slice(0, n), text: 'Here you are', responseId: `resp-${n}` });
      expect(r.headers['x-double']).toBe(GEMINI_DOUBLE_LABEL.replace('double: ', ''));
      expect(parsed.state).toBe('done');
      if (parsed.state !== 'done') continue;
      expect(parsed.outputs).toHaveLength(n);
      expect(parsed.usage).toEqual({ units: null, providerRequestId: `resp-${n}` });
      for (let i = 0; i < n; i++) {
        const o = parsed.outputs[i]!;
        expect(o.kind).toBe('inline');
        if (o.kind === 'inline') { expect(o.mimeType).toBe('image/png'); expect(codeOf(Buffer.from(o.base64, 'base64'))).toBe(0x101 + i); }
      }
    }
    expect(dbl.seen.at(-1)!.prompt).toBe('a lighthouse at dusk, «מגדלור»');
  }, 60_000);

  it('the double received the exact picture the attachment names (C5)', async () => {
    const bytes = new Uint8Array(pics[2]!);
    const { built, parsed } = await roundTrip({ kind: 'pictures', pngs: [pics[3]!] }, words({ task: 'image-edit', input: { assetId: 'asset_9', bytes, mimeType: 'image/png', w: 512, h: 288, sha256: 'x' } }));
    expect(parsed.state).toBe('done');
    expect(dbl.seen.at(-1)!.pictureSha256).toBe(built.attachments[0]!.sha256);
  });

  it('a 200 with no picture is a refusal with the service\'s code and words, by finish reason or by block reason', async () => {
    expect((await roundTrip({ kind: 'refusal', via: 'finish', code: 'IMAGE_SAFETY', text: 'double: the picture was not made (safety)' })).parsed)
      .toEqual({ state: 'refused', providerCode: 'IMAGE_SAFETY', providerText: 'double: the picture was not made (safety)' });
    expect((await roundTrip({ kind: 'refusal', via: 'prompt', code: 'PROHIBITED_CONTENT', text: 'double: blocked words' })).parsed)
      .toEqual({ state: 'refused', providerCode: 'PROHIBITED_CONTENT', providerText: 'double: blocked words' });
    expect((await roundTrip({ kind: 'words-only', text: 'double: I can only describe it in words.' })).parsed)
      .toEqual({ state: 'refused', providerCode: 'STOP', providerText: 'double: I can only describe it in words.' });
  });

  it('errors: 401/403 key, 402 and 429 quota_exceeded no credit, other 429 wait, 400 API_KEY_INVALID key', async () => {
    const cases: [GeminiAnswer, string][] = [
      [{ kind: 'error', status: 401, status_code: 'authentication', message: 'double: bad key' }, 'provider_unauthorized'],
      [{ kind: 'error', status: 403, status_code: 'permission_denied', message: 'double: no access' }, 'provider_unauthorized'],
      [{ kind: 'error', status: 402, status_code: 'payment_required', message: 'double: Prepay credit balance is depleted' }, 'provider_no_credit'],
      [{ kind: 'error', status: 429, status_code: 'quota_exceeded', message: 'double: quota' }, 'provider_no_credit'],
      [{ kind: 'error', status: 429, status_code: 'rate_limit_exceeded', message: 'double: slow down' }, 'provider_rate_limited'],
      [{ kind: 'error', status: 400, status_code: 'INVALID_ARGUMENT', message: 'double: API key not valid', reason: 'API_KEY_INVALID' }, 'provider_unauthorized'],
      // integration: an error answer with no picture — a request the service does not take, its own trouble — labelled, never unreadable
      [{ kind: 'error', status: 400, status_code: 'INVALID_ARGUMENT', message: 'double: bad size' }, 'bad_request'],
      [{ kind: 'error', status: 500, status_code: 'INTERNAL', message: 'double: internal' }, 'provider_unavailable'],
      [{ kind: 'error', status: 503, status_code: 'UNAVAILABLE', message: 'double: overloaded' }, 'provider_unavailable'],
    ];
    for (const [a, code] of cases) {
      const { parsed } = await roundTrip(a);
      expect(parsed).toEqual({ state: 'failed', code, providerText: (a as { message: string }).message });
    }
  });

  it('the double itself refuses a missing key in the error shape (the queue is untouched)', async () => {
    const adapter = createGeminiAdapter({ baseUrl: dbl.url });
    const r = await post(adapter.build(words()), null);
    expect(adapter.parse(r.status, r.body, r.headers)).toMatchObject({ state: 'failed', code: 'provider_unauthorized' });
    expect(dbl.seen.at(-1)!.answered).toBe('unauthorized');
  });

  it('anything else is answer_unreadable showing the service\'s own text, never a guess', async () => {
    const bad: GeminiAnswer[] = [
      { kind: 'malformed', body: '<html>double: a proxy page</html>', contentType: 'text/html' },
      { kind: 'malformed', body: '{"predictions":[{"bytesBase64Encoded":"AAAA"}]}' },
      { kind: 'malformed', body: '{"candidates":[{"content":{"parts":[{"fileData":{"fileUri":"gs://x"}}]}}]}' },
      { kind: 'malformed', body: '{"candidates":[]}' },
      // a 5xx / 400 WITHOUT the error shape (a proxy page) stays unreadable; with it, it is provider_unavailable / bad_request (above)
      { kind: 'malformed', body: '<html>double: 503 from a proxy</html>', contentType: 'text/html', status: 503 },
    ];
    for (const a of bad) {
      const { parsed } = await roundTrip(a);
      expect(parsed.state).toBe('failed');
      if (parsed.state === 'failed') {
        expect(parsed.code).toBe('answer_unreadable');
        expect(parsed.providerText).toMatch(/the service said: /);
      }
    }
    const html = parseGeminiAnswer(200, Buffer.from('<html>double: a proxy page</html>'));
    expect(html).toMatchObject({ providerText: expect.stringContaining('<html>double: a proxy page</html>') });
  });

  it('lying pictures pass parse untouched (the job\'s validation judges the bytes: G10)', async () => {
    const lie = lyingPictures(pics[0]!);
    const { parsed } = await roundTrip({ kind: 'pictures', pngs: [lie.textAsPng, lie.zeroBytes, lie.truncated] });
    expect(parsed.state).toBe('done');
    if (parsed.state === 'done') expect(parsed.outputs.map((o) => (o.kind === 'inline' ? Buffer.from(o.base64, 'base64').length : -1))).toEqual([lie.textAsPng.length, 0, lie.truncated.length]);
  });

  it('a thought part is skipped, a non-picture inline part is unreadable', () => {
    const png = pics[0]!.toString('base64');
    const thought = { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png }, thought: true }, { text: 'thinking', thought: true }, { inlineData: { mimeType: 'image/png', data: png } }] }, finishReason: 'STOP' }] };
    const p = parseGeminiAnswer(200, Buffer.from(JSON.stringify(thought)));
    expect(p.state === 'done' && p.outputs.length).toBe(1);
    const audio = { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: 'AAAA' } }] } }] };
    expect(parseGeminiAnswer(200, Buffer.from(JSON.stringify(audio)))).toMatchObject({ state: 'failed', code: 'answer_unreadable' });
  });
});
