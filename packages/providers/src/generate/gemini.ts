/**
 * The Gemini picture adapter (wave 8 `generate`, builder W2): picture-from-words (`image`) and change-a-still-by-words (`image-edit`)
 * on `gemini-3.1-flash-image`. Pure: build makes no call, parse reads an answer the server's transport fetched (transport.ts).
 *
 * NOTHING HERE WAS TRIED AGAINST THE SERVICE. No provider was contacted and no key exists in this repository. Every wire shape below
 * is either "from documentation, not verified" (the repository records it, with the page and read date) or "W2's reading, not in the
 * repository, not verified" (written from the builder's own understanding of Google's public API conventions, because the repository
 * records no image-generation page). Both kinds are laptop checks (generate-plan §5 G1/G5; the W2 report's table). Where an answer does
 * not match, parse fails `answer_unreadable` with the service's own text: never a guess, never a retry.
 *
 * From documentation, not verified (repository records):
 *  - endpoint `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, key header `x-goog-api-key`,
 *    `Content-Type: application/json` — providers-research.md §4.3 and §4.2 (https://ai.google.dev/gemini-api/docs/function-calling.md.txt,
 *    read 2026-11-26). The same index says generateContent is "still supported … considered a legacy API" and the Interactions API is
 *    the default (https://ai.google.dev/gemini-api/docs/llms.txt, read 2026-11-26): version 1 uses generateContent because the
 *    repository records its request body (`contents[].parts[].text`) and no image shape of Interactions; a laptop row asks which one.
 *  - request body words: `{"contents":[{"role":"user","parts":[{"text":"…"}]}]}` — providers-research.md §4.3 (same page).
 *  - input picture formats image/png, image/jpeg, image/webp, image/heic, image/heif; "Inline image data limits your total request
 *    size (text prompts, system instructions, and inline bytes) to 20MB" — providers-research.md §4.2
 *    (https://aistudio.google.com/docs/image-understanding.md, read 2026-11-26).
 *  - error codes: authentication 401, payment_required 402 ("Prepay credit balance is depleted … Don't retry"), permission_denied 403,
 *    rate_limit_exceeded / quota_exceeded / too_many_requests 429; blocked-content codes safety, recitation, language,
 *    prohibited_content, spii, blocklist, image_safety — providers-research.md §4.6 (https://aistudio.google.com/docs/api-errors.md,
 *    read 2026-11-26). WHERE in the answer body those codes stand is not recorded.
 *  - model id `gemini-3.1-flash-image` ("Nano Banana 2") — TOOL_RADAR_AI_2026-11-26.md §3 (ai.google.dev pricing, read 2026-11-26).
 *
 * W2's reading, NOT in the repository, not verified (each one is a row of the laptop table in the W2 report):
 *  R1 the picture in the request: a part `{"inline_data":{"mime_type":"image/png","data":"<base64>"}}` after the words part;
 *  R2 `generationConfig: {"responseModalities":["TEXT","IMAGE"], "imageConfig":{"aspectRatio":"16:9","imageSize":"2K"}}`, the aspect
 *     ratio reduced from the catalog size and the image size from its price variant (catalog priceVariantFor);
 *  R3 the answer: `{"candidates":[{"content":{"parts":[{"text":"…"},{"inlineData":{"mimeType":"image/png","data":"<base64>"}}]},
 *     "finishReason":"STOP"}], "usageMetadata":{…}, "responseId":"…"}` — pictures are `inlineData` parts (camelCase); a part marked
 *     `"thought": true` is the model's working and is skipped; any other part kind is unreadable;
 *  R4 a refusal arrives as 200: `promptFeedback.blockReason` (+ `blockReasonMessage`) or a candidate with a `finishReason` other than a
 *     picture (e.g. `IMAGE_SAFETY`, + `finishMessage`) and no picture part — shown as given, never retried;
 *  R5 an error body `{"error":{"code":<http status>,"message":"…","status":"<code>"}}`; 429 is a lack of quota/credit
 *     (provider_no_credit) only when a code string reads `quota_exceeded` (the recorded name), else the service asks to wait
 *     (provider_rate_limited); a 400 whose details carry `reason: "API_KEY_INVALID"` is a refused key;
 *     any other 400 with that error shape is bad_request, a 500/502/503/504 with it provider_unavailable (integration; released);
 *  R6 one picture per request: no candidate count is sent (catalog candidates.native false), so n candidates are n requests;
 *  R7 no idempotency field is documented in the repository: clientRequestId is NOT sent.
 * The usage of the answer is in tokens, not in the price unit (pictures): `units` is null and the job settles at the price table.
 *
 * The labelled double with the same shapes: packages/evals/src/doubles/generate/gemini.ts (`double: gemini-gen`).
 */
import { createHash } from 'node:crypto';
import { GEMINI_GENERATOR, priceVariantFor } from './catalog.ts';
import type { GenAttachment, GeneratorDescriptor } from './descriptor.ts';
import type { GeneratorAdapter, GenBuiltRequest, GenParsed, GenRemoteOutput, GenRequest } from './adapter.ts';

/** True once W2 has built the adapter (the runtime and the proof read it). */
export const GEMINI_ADAPTER_BUILT: boolean = true;

/** Input picture types the repository records for Gemini (providers-research.md §4.2). */
export const GEMINI_INPUT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'] as const;
/** "Inline image data limits your total request size … to 20MB" (providers-research.md §4.2): a body above it is not built. */
export const GEMINI_MAX_REQUEST_BYTES = 20 * 1024 * 1024;
/** How much of a service text the adapter keeps (the server redacts it and cuts it again to GEN_LIMITS.providerTextChars). */
const TEXT_KEEP = 2000;
const API_BASE = 'https://generativelanguage.googleapis.com';

export interface GeminiAdapterOptions {
  /**
   * TESTS AND THE PROOF ONLY (labelled): the base URL of `double: gemini-gen` in place of the service. The descriptor's apiHosts
   * become the double's host, so the transport's allowHosts still holds exactly one host. Never from the environment or a route.
   */
  baseUrl?: string;
}

/** Thrown by build for a request the adapter will not put on the wire (the runtime checks these first; nothing is sent). */
export class GeminiBuildRefused extends Error {
  constructor(readonly reason: 'unknown_model' | 'task_not_supported' | 'bad_size' | 'input_missing' | 'input_type' | 'too_large', message: string) { super(message); }
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
/** '2048x1152' → '16:9' (R2). */
export function aspectRatioOf(size: string): string {
  const [w, h] = size.split('x').map(Number) as [number, number];
  const g = gcd(w, h) || 1;
  return `${w / g}:${h / g}`;
}

function toBase64(b: Uint8Array): string { return Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64'); }
const sha256Hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** The body (as an object) the adapter sends: the words, then for image-edit the picture inline (R1, R2). */
export function geminiRequestBody(req: Pick<GenRequest, 'prompt' | 'input'>, size: string): Record<string, unknown> {
  const parts: Record<string, unknown>[] = [{ text: req.prompt }];
  if (req.input) parts.push({ inline_data: { mime_type: req.input.mimeType, data: toBase64(req.input.bytes) } });
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspectRatioOf(size), imageSize: priceVariantFor(size) } },
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const cut = (s: string) => (s.length > TEXT_KEEP ? `${s.slice(0, TEXT_KEEP)}…` : s);

/** The service's own words from an error body (R5): error.message when the body is that shape, else the raw text. */
function errorText(raw: string, j: unknown): string {
  if (isObj(j) && isObj(j.error) && typeof j.error.message === 'string') return cut(j.error.message);
  return cut(raw);
}
/** Every code string an error body carries (R5: error.status, a string error.code, details[].reason), lower-cased. */
function errorCodes(j: unknown): string[] {
  if (!isObj(j) || !isObj(j.error)) return [];
  const e = j.error, out: string[] = [];
  if (typeof e.status === 'string') out.push(e.status.toLowerCase());
  if (typeof e.code === 'string') out.push(e.code.toLowerCase());
  if (Array.isArray(e.details)) for (const d of e.details) if (isObj(d) && typeof d.reason === 'string') out.push(d.reason.toLowerCase());
  return out;
}
const unreadable = (why: string, raw: string): GenParsed => ({ state: 'failed', code: 'answer_unreadable', providerText: `${why}; the service said: ${cut(raw) || '(nothing)'}` });

/** parse, exported for the unit tests (the adapter's parse is this function). */
export function parseGeminiAnswer(status: number, body: Uint8Array): GenParsed {
  const raw = Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8');
  let j: unknown = undefined;
  try { j = raw.length ? JSON.parse(raw) : undefined; } catch { j = undefined; }
  if (status !== 200) {
    const text = errorText(raw, j);
    if (status === 401 || status === 403) return { state: 'failed', code: 'provider_unauthorized', providerText: text };
    if (status === 402) return { state: 'failed', code: 'provider_no_credit', providerText: text };
    if (status === 429) return { state: 'failed', code: errorCodes(j).includes('quota_exceeded') ? 'provider_no_credit' : 'provider_rate_limited', providerText: text };
    if (status === 400 && errorCodes(j).includes('api_key_invalid')) return { state: 'failed', code: 'provider_unauthorized', providerText: text };
    // integration 2026-12-02 (W2's report): an error ANSWER of the service with no picture — a request it does not take (400) or its own
    // trouble (500, 502, 503, 504) — is a labelled failure, released (no picture was made; billing of such answers is a laptop check)
    if (status === 400 && isObj(j) && isObj(j.error)) return { state: 'failed', code: 'bad_request', providerText: text };
    if ((status === 500 || status === 502 || status === 503 || status === 504) && isObj(j) && isObj(j.error)) return { state: 'failed', code: 'provider_unavailable', providerText: text };
    return unreadable(`HTTP ${status} is not an answer this version reads`, raw);
  }
  if (!isObj(j)) return unreadable('HTTP 200 without a JSON object', raw);
  // R4: the words were blocked before any candidate
  const pf = j.promptFeedback;
  if (pf !== undefined && !isObj(pf)) return unreadable('promptFeedback is not an object', raw);
  if (isObj(pf) && typeof pf.blockReason === 'string') {
    return { state: 'refused', providerCode: pf.blockReason, providerText: cut(typeof pf.blockReasonMessage === 'string' ? pf.blockReasonMessage : '') };
  }
  const cands = j.candidates;
  if (!Array.isArray(cands) || cands.length === 0) return unreadable('HTTP 200 with no candidates and no block reason', raw);
  const outputs: GenRemoteOutput[] = [];
  const texts: string[] = [];
  const finish: string[] = [];
  for (const c of cands) {
    if (!isObj(c)) return unreadable('a candidate is not an object', raw);
    if (c.finishReason !== undefined && typeof c.finishReason !== 'string') return unreadable('finishReason is not a string', raw);
    if (typeof c.finishReason === 'string') finish.push(c.finishReason);
    if (typeof c.finishMessage === 'string') texts.push(c.finishMessage);
    if (c.content === undefined) continue; // a blocked candidate may carry no content (R4)
    if (!isObj(c.content) || !Array.isArray(c.content.parts)) return unreadable('a candidate\'s content has no parts list', raw);
    for (const p of c.content.parts) {
      if (!isObj(p)) return unreadable('a part is not an object', raw);
      if (typeof p.text === 'string') { if (p.thought !== true) texts.push(p.text); continue; }
      if (isObj(p.inlineData)) {
        const { mimeType, data } = p.inlineData;
        if (typeof mimeType !== 'string' || typeof data !== 'string' || !BASE64.test(data)) return unreadable('a picture part has no mimeType or no base64 data', raw.slice(0, 400));
        if (p.thought === true) continue;
        if (!/^image\//i.test(mimeType)) return unreadable(`a returned part is ${mimeType}, not a picture`, raw.slice(0, 400));
        // the bytes are NOT judged here: what they really are is the job's validation (sniff, decode, sides)
        outputs.push({ kind: 'inline', mimeType: mimeType.toLowerCase(), base64: data });
        continue;
      }
      return unreadable('a part is neither text nor a picture', raw.slice(0, 400));
    }
  }
  if (outputs.length > 0) return { state: 'done', outputs, usage: { units: null, providerRequestId: typeof j.responseId === 'string' ? j.responseId.slice(0, 200) : null } };
  return { state: 'refused', providerCode: finish[0] ?? 'NO_PICTURE', providerText: cut(texts.join('\n')) };
}

/** The adapter's descriptor: the catalog row, or (tests and the proof, labelled) the same row with the double's host as its one API host. */
function descriptorFor(base: string | undefined): GeneratorDescriptor {
  if (!base) return GEMINI_GENERATOR;
  const host = new URL(base).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return { ...GEMINI_GENERATOR, apiHosts: [host] };
}

export function createGeminiAdapter(opts: GeminiAdapterOptions = {}): GeneratorAdapter {
  const descriptor = descriptorFor(opts.baseUrl);
  const base = (opts.baseUrl ?? API_BASE).replace(/\/+$/, '');
  return {
    descriptor,
    ready: (keySet) => (!GEMINI_ADAPTER_BUILT ? { ok: false, state: 'not_built' } : keySet ? { ok: true } : { ok: false, state: 'not_connected' }),
    build(req: GenRequest): GenBuiltRequest {
      const model = descriptor.models.find((m) => m.id === req.model);
      if (!model) throw new GeminiBuildRefused('unknown_model', `Gemini has no model ${req.model} in this version`);
      if (!model.tasks.includes(req.task)) throw new GeminiBuildRefused('task_not_supported', `${req.model} does not do ${req.task}`);
      const size = req.size ?? model.sizes[0]!;
      if (!model.sizes.includes(size)) throw new GeminiBuildRefused('bad_size', `${req.model} does not make pictures of size ${size}`);
      if (req.task === 'image-edit' && !req.input) throw new GeminiBuildRefused('input_missing', 'a change by words needs the picture to change');
      const input = req.task === 'image-edit' ? req.input : null;
      if (input && !(GEMINI_INPUT_TYPES as readonly string[]).includes(input.mimeType.toLowerCase())) throw new GeminiBuildRefused('input_type', `Gemini takes ${GEMINI_INPUT_TYPES.join(', ')}; the picture is ${input.mimeType}`);
      const body = JSON.stringify(geminiRequestBody({ prompt: req.prompt, input }, size));
      if (Buffer.byteLength(body) > GEMINI_MAX_REQUEST_BYTES) throw new GeminiBuildRefused('too_large', 'the request would be above the 20 MB Gemini documents for inline pictures');
      const attachments: GenAttachment[] = [];
      if (input) {
        // C5: the hash of the EXACT bytes put in the body (base64 above encodes these bytes), not the asset's stored hash
        attachments.push({ assetId: input.assetId, what: 'picture', sha256: `sha256:${sha256Hex(input.bytes)}`, bytes: input.bytes.byteLength, w: input.w, h: input.h, mimeType: input.mimeType });
      }
      return {
        method: 'POST',
        url: `${base}/v1beta/models/${encodeURIComponent(model.id)}:generateContent`,
        headers: { 'content-type': 'application/json' }, // the key is added by the transport in descriptor.auth.keyHeader, never here
        body, attachments,
        requests: model.limits.candidates.native ? 1 : Math.max(1, req.candidates),
      };
    },
    parse: (status, body) => parseGeminiAnswer(status, body),
  };
}
