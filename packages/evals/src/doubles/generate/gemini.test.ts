// The LABELLED double `double: gemini-gen` and its synthetic media (wave 8 generate, W2): the stand-in behaves as its header says, so a
// test that uses it fails for the product's reasons, not the double's. Plain node:http requests to 127.0.0.9 (port 0); no service.
import { createHash } from 'node:crypto';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { CODE_H, CODE_W, codedPng, codeOf, lyingPictures } from './media.ts';
import { DOUBLE_PRIVATE_HOST, GEMINI_DOUBLE_KEY, GEMINI_DOUBLE_LABEL, GEMINI_DOUBLE_SOURCE, startGeminiDouble, type GeminiDouble } from './gemini.ts';

const open: GeminiDouble[] = [];
afterEach(async () => { for (const d of open.splice(0)) await d.close(); });
const PATH = '/v1beta/models/gemini-3.1-flash-image:generateContent';
function call(url: string, body: string, headers: Record<string, string> = { 'x-goog-api-key': GEMINI_DOUBLE_KEY }, timeoutMs = 5000): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string } | 'timeout'> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: b }));
    });
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve('timeout'); });
    req.on('error', (e) => (String(e).includes('socket hang up') ? resolve('timeout') : reject(e)));
    req.end(body);
  });
}
const reqBody = (pic?: Buffer) => JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'words' }, ...(pic ? [{ inline_data: { mime_type: 'image/png', data: pic.toString('base64') } }] : [])] }] });

describe('media (synthetic, made by ffmpeg at test time)', () => {
  it('a coded 512×288 PNG reads back its number; the lying pictures are what they say', () => {
    for (const n of [0, 1, 0x8001, 0xffff, 0x1234]) {
      const p = codedPng(n);
      expect(p.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect(p.readUInt32BE(16)).toBe(CODE_W); expect(p.readUInt32BE(20)).toBe(CODE_H); // IHDR width / height
      expect(codeOf(p)).toBe(n);
    }
    const l = lyingPictures(codedPng(5));
    expect(l.zeroBytes.length).toBe(0);
    expect(l.textAsPng.subarray(1, 4).toString('latin1')).not.toBe('PNG');
    expect(l.truncated.length).toBeLessThan(codedPng(5).length);
  }, 60_000);
});

describe('double: gemini-gen', () => {
  it('is labelled, says where its shapes come from, answers only its path and only with its key', async () => {
    const d = await startGeminiDouble({ fallback: { kind: 'pictures', pngs: [codedPng(7)] } }); open.push(d);
    expect(d.label).toBe(GEMINI_DOUBLE_LABEL);
    expect(GEMINI_DOUBLE_SOURCE).toMatch(/^from documentation <.*read 2026-11-26>, not verified/);
    expect(d.host).toBe('127.0.0.9');
    const wrong = await call(`${d.url}/v1/other`, reqBody());
    expect(wrong !== 'timeout' && wrong.status).toBe(404);
    const noKey = await call(d.url + PATH, reqBody(), {});
    expect(noKey !== 'timeout' && noKey.status).toBe(401);
    expect(noKey !== 'timeout' && JSON.parse(noKey.body).error.status).toBe('authentication');
    const ok = await call(d.url + PATH, reqBody());
    expect(ok !== 'timeout' && ok.headers['x-double']).toBe('gemini-gen');
    expect(ok !== 'timeout' && codeOf(Buffer.from(JSON.parse(ok.body).candidates[0].content.parts[0].inlineData.data, 'base64'))).toBe(7);
    expect(d.seen.map((s) => s.answered)).toEqual(['not_found', 'unauthorized', 'pictures']);
  }, 30_000);

  it('answers the queue in order, then the fallback; records the words and the sent picture hash', async () => {
    const d = await startGeminiDouble({ fallback: { kind: 'words-only', text: 'fallback' } }); open.push(d);
    d.answers.push({ kind: 'error', status: 429, status_code: 'quota_exceeded', message: 'q' }, { kind: 'refusal', via: 'finish', code: 'IMAGE_SAFETY' });
    const pic = codedPng(9);
    const r = [await call(d.url + PATH, reqBody(pic)), await call(d.url + PATH, reqBody()), await call(d.url + PATH, reqBody())];
    expect(r.map((x) => (x === 'timeout' ? 0 : x.status))).toEqual([429, 200, 200]);
    expect(d.seen.map((s) => s.answered)).toEqual(['error', 'refusal', 'words-only']);
    expect(d.seen[0]!.pictureSha256).toBe(`sha256:${createHash('sha256').update(pic).digest('hex')}`);
    expect(d.seen[1]!.pictureSha256).toBeNull();
    expect(d.seen[1]!.prompt).toBe('words');
  }, 30_000);

  it('redirects to another host, whose double records the headers it got; stalls until closed', async () => {
    const target = await startGeminiDouble({ host: DOUBLE_PRIVATE_HOST, requireKey: false, fallback: { kind: 'pictures', pngs: [codedPng(3)] } }); open.push(target);
    const d = await startGeminiDouble({ fallback: { kind: 'redirect', to: target.url + PATH } }); open.push(d);
    const r = await call(d.url + PATH, reqBody());
    expect(r !== 'timeout' && r.status).toBe(307);
    expect(r !== 'timeout' && r.headers.location).toBe(target.url + PATH);
    d.fallback = { kind: 'stall' };
    expect(await call(d.url + PATH, reqBody(), undefined, 400)).toBe('timeout');
    d.answers.push({ kind: 'stall', afterHeaders: true });
    expect(await call(d.url + PATH, reqBody(), undefined, 400)).toBe('timeout');
  }, 30_000);
});
