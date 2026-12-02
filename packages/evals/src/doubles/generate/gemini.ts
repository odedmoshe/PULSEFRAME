/**
 * LABELLED TEST DOUBLE `double: gemini-gen` (wave 8 generate, W2): a STAND-IN for Gemini's picture generation, for unit tests and
 * proof:generate ONLY. It is NOT Google and claims nothing about how the real service answers. Every answer carries `x-double: gemini-gen`.
 *
 *   from documentation <https://ai.google.dev/gemini-api/docs/function-calling.md.txt, https://aistudio.google.com/docs/image-understanding.md,
 *   https://aistudio.google.com/docs/api-errors.md — as recorded in .artifacts/wave8/providers-research.md §4.2/§4.3/§4.6, read 2026-11-26>,
 *   not verified; and W2's reading where the repository records no shape (R1–R7 in packages/providers/src/generate/gemini.ts), not verified.
 *
 * The double encodes exactly the adapter's reading, so a test passing here proves the editor's own path (build → transport → parse →
 * job), never the service. The laptop run is what finds the differences; the adapter's narrow parse turns them into labelled failures.
 *
 * One node:http server on DOUBLE_HOST (127.0.0.9, a loopback address of its own; the proof's injected address policy calls exactly it
 * public), port 0. `POST /v1beta/models/{model}:generateContent` with `x-goog-api-key` equal to the double's labelled key (else 401 in
 * the R5 shape, the answers queue untouched). The answer of each request is taken from `answers` (a queue) or else `fallback`:
 *   pictures 1–4 inline (R3) · a 200 with no picture: a candidate's finishReason (R4, e.g. IMAGE_SAFETY) or promptFeedback.blockReason ·
 *   words only (STOP, no picture) · an HTTP error in the R5 shape (401, 403, 402, 429 rate, 429 quota_exceeded, 5xx) · a malformed body ·
 *   a redirect to another host (a second double on DOUBLE_PRIVATE_HOST records the headers it got: the key must not be among them) ·
 *   a stall (no answer at all, or headers then silence) for cancel and timeouts. The lying pictures of G10 (text as image/png, zero
 *   bytes, a truncated PNG) are `pictures` answers made from media.ts lyingPictures.
 * Records: every request (path, headers, body text), and for a request carrying a picture the sha256 of the decoded bytes (C5: the
 * proof compares it with the job's attachments[0].sha256). No real key exists here; GEMINI_DOUBLE_KEY is a labelled stand-in.
 */
import { createHash } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DOUBLE_HOST, DOUBLE_PRIVATE_HOST, doublePolicy, type PolicyLike } from '../sources/doubles.ts';

export { DOUBLE_HOST, DOUBLE_PRIVATE_HOST, doublePolicy, type PolicyLike };
export const GEMINI_DOUBLE_LABEL = 'double: gemini-gen';
export const GEMINI_DOUBLE_SOURCE = 'from documentation <providers-research.md §4.2/§4.3/§4.6: ai.google.dev function-calling.md.txt, aistudio.google.com image-understanding.md and api-errors.md, read 2026-11-26>, not verified; W2 reading R1–R7 where not recorded, not verified';
/** A labelled stand-in key of the double (not a Google key). */
export const GEMINI_DOUBLE_KEY = 'gemkey-double-3c9d0e51a7';

export type GeminiAnswer =
  | { kind: 'pictures'; pngs: Buffer[]; mimeType?: string; text?: string; responseId?: string; /** the answer is sent after this many ms (proof G17: a request still running when Esc is pressed) */ delayMs?: number }
  | { kind: 'refusal'; via: 'finish' | 'prompt'; code: string; text?: string }
  | { kind: 'words-only'; text: string }
  | { kind: 'error'; status: number; status_code: string; message: string; reason?: string }
  | { kind: 'malformed'; body: string; contentType?: string; status?: number }
  | { kind: 'redirect'; to: string; status?: 301 | 302 | 303 | 307 | 308 }
  | { kind: 'stall'; afterHeaders?: boolean };

export interface GeminiSeen {
  method: string; path: string; headers: Record<string, string | string[] | undefined>; body: string;
  /** the words of the request as the double read them (R1 shape), or null */ prompt: string | null;
  /** the sha256 (`sha256:<hex>`) of the decoded inline picture of the request, or null */ pictureSha256: string | null;
  /** the answer kind given ('unauthorized' when the key did not match, 'not_found' for another path) */ answered: string;
}
export interface GeminiDouble {
  label: string; url: string; host: string; port: number;
  seen: GeminiSeen[];
  /** answers given in order, one per request; `fallback` when the queue is empty */ answers: GeminiAnswer[];
  fallback: GeminiAnswer;
  /** false: the key is not checked (the redirect target, which must show the key did NOT arrive) */ requireKey: boolean;
  key: string;
  /** requests whose answer is held open right now (stall) */ readonly stalled: number;
  close(): Promise<void>;
}

const PATH = /^\/v1beta\/models\/([^/:]+):generateContent$/;
const json = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=UTF-8' }); res.end(JSON.stringify(v)); };
/** R5 error body. */
export const geminiErrorBody = (status: number, code: string, message: string, reason?: string) => ({ error: { code: status, message, status: code, ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } : {}) } });

function readRequest(body: string): { prompt: string | null; pictureSha256: string | null } {
  try {
    const j = JSON.parse(body) as { contents?: { parts?: { text?: string; inline_data?: { data?: string } }[] }[] };
    const parts = j.contents?.[0]?.parts ?? [];
    const prompt = parts.find((p) => typeof p.text === 'string')?.text ?? null;
    const pic = parts.find((p) => typeof p.inline_data?.data === 'string')?.inline_data?.data;
    return { prompt, pictureSha256: pic === undefined ? null : `sha256:${createHash('sha256').update(Buffer.from(pic, 'base64')).digest('hex')}` };
  } catch { return { prompt: null, pictureSha256: null }; }
}

function answer(res: ServerResponse, a: GeminiAnswer, hold: (res: ServerResponse) => void): void {
  switch (a.kind) {
    case 'pictures': {
      if (a.pngs.length < 1 || a.pngs.length > 4) throw new RangeError('the double answers 1–4 pictures');
      const parts: unknown[] = [];
      if (a.text) parts.push({ text: a.text });
      for (const p of a.pngs) parts.push({ inlineData: { mimeType: a.mimeType ?? 'image/png', data: p.toString('base64') } });
      return json(res, 200, { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 1290 * a.pngs.length }, responseId: a.responseId ?? 'double-response-1' });
    }
    case 'refusal':
      if (a.via === 'prompt') return json(res, 200, { promptFeedback: { blockReason: a.code, ...(a.text ? { blockReasonMessage: a.text } : {}) } });
      return json(res, 200, { candidates: [{ finishReason: a.code, ...(a.text ? { finishMessage: a.text } : {}), index: 0 }] });
    case 'words-only':
      return json(res, 200, { candidates: [{ content: { role: 'model', parts: [{ text: a.text }] }, finishReason: 'STOP', index: 0 }] });
    case 'error':
      return json(res, a.status, geminiErrorBody(a.status, a.status_code, a.message, a.reason));
    case 'malformed':
      res.writeHead(a.status ?? 200, { 'content-type': a.contentType ?? 'application/json' }); res.end(a.body); return;
    case 'redirect':
      res.writeHead(a.status ?? 307, { location: a.to }); res.end(); return;
    case 'stall':
      if (a.afterHeaders) { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"candidates":['); }
      hold(res); return;
  }
}

/** `double: gemini-gen` (see the header). `fallback` is the answer when the queue is empty. */
export async function startGeminiDouble(opts: { fallback: GeminiAnswer; host?: string; requireKey?: boolean; key?: string }): Promise<GeminiDouble> {
  const seen: GeminiSeen[] = [];
  const held = new Set<ServerResponse>();
  const state = { answers: [] as GeminiAnswer[], fallback: opts.fallback, requireKey: opts.requireKey ?? true, key: opts.key ?? GEMINI_DOUBLE_KEY };
  const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let body = '';
    for await (const c of req) body += c;
    res.setHeader('x-double', 'gemini-gen');
    const path = new URL(req.url ?? '/', 'http://double').pathname;
    const s: GeminiSeen = { method: req.method ?? 'GET', path, headers: req.headers, body, ...readRequest(body), answered: '' };
    seen.push(s);
    if (req.method !== 'POST' || !PATH.test(path)) { s.answered = 'not_found'; return json(res, 404, geminiErrorBody(404, 'not_found', `double: no route ${req.method} ${path}`)); }
    if (state.requireKey && req.headers['x-goog-api-key'] !== state.key) { s.answered = 'unauthorized'; return json(res, 401, geminiErrorBody(401, 'authentication', 'double: API key missing or not the double\'s key')); }
    const a = state.answers.shift() ?? state.fallback;
    s.answered = a.kind;
    if (a.kind === 'pictures' && a.delayMs) await new Promise((r) => setTimeout(r, a.delayMs));
    try {
      answer(res, a, (r) => { held.add(r); r.on('close', () => held.delete(r)); });
    } catch (e) { if (!res.headersSent) { res.statusCode = 500; res.end(String(e)); } else res.destroy(); }
  });
  server.keepAliveTimeout = 100;
  const host = opts.host ?? DOUBLE_HOST;
  await new Promise<void>((r, j) => { server.once('error', j); server.listen(0, host, () => r()); });
  const port = (server.address() as AddressInfo).port;
  const d = {
    label: GEMINI_DOUBLE_LABEL, host, port, url: `http://${host}:${port}`, seen,
    get stalled() { return held.size; },
    close: () => new Promise<void>((r) => { for (const h of held) h.destroy(); server.close(() => r()); server.closeAllConnections(); }),
  } as GeminiDouble;
  for (const k of Object.keys(state) as (keyof typeof state)[]) Object.defineProperty(d, k, { enumerable: true, get: () => state[k], set: (v) => { (state as Record<string, unknown>)[k] = v; } });
  return d;
}
