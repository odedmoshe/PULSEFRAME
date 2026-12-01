/**
 * LABELLED TEST DOUBLE — "TEST-DOUBLE-describer/1" (wave 8 understand, W2). It is NOT a model and says so in its id, its family
 * ('mock-scripted', which makes the producer's describer 'TEST-DOUBLE-describer') and the first words of every caption
 * («כפיל בדיקה» / "TEST DOUBLE"). It is never chosen from configuration: tests and the proof place it in an agent provider's family
 * slot through `startServer({ agent: { adapters } })` or `createAgentProviders(dir, adapters)`. It never opens a socket.
 *
 * What it does: it decodes every JPEG it is sent (one local ffmpeg per frame, raw RGB), reads the chroma barcode of the fixture
 * (packages/fixtures film.ts: clip << 12 | frame on the blue channel, readBarcodeChannel) and the mean colour below the strip, and
 * answers ONE JSON object from a truth table: captionHe «כפיל בדיקה: תמונה כחולה», captionEn "TEST DOUBLE: a blue picture",
 * onScreenText `F<clip>-<frame>` per frame, in order. It proves plumbing and frame alignment (the exact frames reached the describer),
 * never quality. `failure` switches answer the C12 failure rows (an extra key, no caption, an English captionHe, a cut reply, a
 * refusal, a provider error); `gate` holds a call open (export and cancel rows). Usage is a fixed, labelled count.
 */
import { spawn } from 'node:child_process';
import { DESCRIBE_TEST_DOUBLE } from '@pulseframe/core';
import { AgentProviderError, type AgentModelAdapter, type AgentProbeResult, type AgentProviderErrorCode, type AgentTurnRequest, type AgentTurnResponse } from '@pulseframe/providers';
import { readBarcodeChannel } from '../../../../packages/fixtures/src/index.ts';

export const TEST_DESCRIBER_USAGE = { inputTokens: 1000, outputTokens: 100 } as const;
/** Strings the failure rows plant in a reply: none of them may ever reach a stored notes file. */
export const PLANTED = { extra: 'PLANTED-EXTRA-KEY', english: 'PLANTED english caption', tag: 'PLANTED-TAG', cut: 'PLANTED-CUT-REPLY' } as const;
export type TestDescriberFailure = 'extra_key' | 'no_caption' | 'english_he' | 'length' | 'refusal' | { provider: AgentProviderErrorCode };

const COLOURS = [
  { name: 'blue', he: 'כחולה', test: (r: number, g: number, b: number) => b > 120 && b > r + 50 && b > g + 50 },
  { name: 'red', he: 'אדומה', test: (r: number, g: number, b: number) => r > 120 && r > g + 50 && r > b + 50 },
  { name: 'green', he: 'ירוקה', test: (r: number, g: number, b: number) => g > 100 && g > r + 40 && g > b + 40 },
  { name: 'yellow', he: 'צהובה', test: (r: number, g: number, b: number) => r > 150 && g > 150 && b < 100 },
] as const;
/** The truth table: a colour word from the mean colour below the barcode strip (grey when no row matches). */
export function colourOf(mean: [number, number, number]): { en: string; he: string } {
  const c = COLOURS.find((x) => x.test(...mean));
  return c ? { en: c.name, he: c.he } : { en: 'grey', he: 'אפורה' };
}

/** Width and height from a baseline/progressive JPEG's SOF segment. */
export function jpegSize(jpeg: Uint8Array): { w: number; h: number } {
  let o = 2;
  while (o + 9 < jpeg.length) {
    if (jpeg[o] !== 0xff) { o++; continue; }
    const m = jpeg[o + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (jpeg[o + 5]! << 8) | jpeg[o + 6]!, w: (jpeg[o + 7]! << 8) | jpeg[o + 8]! };
    o += 2 + ((jpeg[o + 2]! << 8) | jpeg[o + 3]!);
  }
  throw new Error('TEST-DOUBLE-describer: no SOF in the JPEG');
}
/** One JPEG decoded to packed RGB by a local ffmpeg (no network: -protocol_whitelist pipe). */
export function decodeJpeg(jpeg: Uint8Array): Promise<{ rgb: Uint8Array; w: number; h: number }> {
  const { w, h } = jpegSize(jpeg);
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (d: Buffer) => out.push(d));
    p.stderr.on('data', (d) => { err = (err + d).slice(-500); });
    p.on('error', reject);
    p.on('close', (code) => {
      const rgb = Buffer.concat(out);
      if (code !== 0 || rgb.length !== w * h * 3) return reject(new Error(`TEST-DOUBLE-describer: the JPEG could not be decoded (${code}) ${err}`));
      resolve({ rgb: new Uint8Array(rgb), w, h });
    });
    p.stdin.end(Buffer.from(jpeg));
  });
}
/** The barcode value and the mean colour below the strip (rows from 1/5 of the height down) of one decoded frame. */
export function readFrame(f: { rgb: Uint8Array; w: number; h: number }): { value: number; mean: [number, number, number] } {
  const value = readBarcodeChannel(f.rgb, f.w, 3, { x: 0, y: 0, w: f.w, h: f.h }, 2);
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.ceil(f.h / 5); y < f.h; y += 4)
    for (let x = 0; x < f.w; x += 4) { const o = (y * f.w + x) * 3; r += f.rgb[o]!; g += f.rgb[o + 1]!; b += f.rgb[o + 2]!; n++; }
  return { value, mean: [r / n, g / n, b / n] };
}

export interface TestDescriber extends AgentModelAdapter {
  /** calls answered or failed, in order */
  readonly calls: number;
  /** the barcode values of every call's frames, in the order they were sent */
  readonly seen: number[][];
  /** the requests (images replaced by their byte counts) */
  readonly requests: (Omit<AgentTurnRequest, 'messages'> & { text: string; images: number; labels: string[] })[];
  /** answer a call with a failure row (by call number and the frames' barcode values); null = the normal answer */
  failure: ((call: number, values: number[]) => TestDescriberFailure | null) | null;
  /** awaited before each answer (a call held open) */
  gate: ((call: number) => Promise<void>) | null;
}

export function createTestDescriber(): TestDescriber {
  let calls = 0;
  const seen: number[][] = [], requests: TestDescriber['requests'] = [];
  const d: TestDescriber = {
    id: DESCRIBE_TEST_DOUBLE.id,
    family: 'mock-scripted',
    get calls() { return calls; },
    seen, requests,
    failure: null,
    gate: null,
    async turn(req, _ep, _key, signal): Promise<AgentTurnResponse> {
      if (signal.aborted) throw new AgentProviderError('unreachable', true, 'TEST-DOUBLE-describer: aborted before send');
      const m = req.messages[0];
      const images = m && m.role === 'user' ? m.images ?? [] : [];
      const { messages: _m, ...rest } = req;
      requests.push({ ...rest, text: m && m.role === 'user' ? m.text : '', images: images.length, labels: images.map((i) => i.label) });
      const n = calls++;
      const frames = await Promise.all(images.map((i) => decodeJpeg(Buffer.from(i.base64, 'base64')).then(readFrame)));
      const values = frames.map((f) => f.value);
      seen.push(values);
      if (d.gate) await d.gate(n);
      if (signal.aborted) throw new AgentProviderError('unknown_after_send', false, 'TEST-DOUBLE-describer: aborted after the request was taken');
      const colour = colourOf(frames[0]?.mean ?? [128, 128, 128]);
      const text = values.map((v) => `F${v >> 12}-${v & 0xfff}`);
      const body: Record<string, unknown> = {
        captionHe: `${DESCRIBE_TEST_DOUBLE.he}: תמונה ${colour.he}`, captionEn: `${DESCRIBE_TEST_DOUBLE.en}: a ${colour.en} picture`,
        tagsHe: [DESCRIBE_TEST_DOUBLE.he, colour.he], tagsEn: [DESCRIBE_TEST_DOUBLE.en, colour.en], onScreenText: text, shotSize: 'wide',
      };
      const f = d.failure?.(n, values) ?? null;
      let finish: AgentTurnResponse['finish'] = 'stop';
      if (f && typeof f === 'object') throw new AgentProviderError(f.provider, f.provider === 'rate_limited' || f.provider === 'overloaded', `TEST-DOUBLE-describer: scripted provider error ${f.provider}`);
      if (f === 'extra_key') body.planted = PLANTED.extra;
      if (f === 'no_caption') { delete body.captionHe; delete body.captionEn; body.tagsEn = [PLANTED.tag]; }
      if (f === 'english_he') body.captionHe = PLANTED.english;
      if (f === 'refusal') finish = 'refusal';
      if (f === 'length') finish = 'length';
      const out = f === 'length' ? `{"captionEn": "${PLANTED.cut}` : JSON.stringify(body);
      return { text: out, toolCalls: [], finish, usage: { ...TEST_DESCRIBER_USAGE }, providerRequestId: `test_describer_${n}` };
    },
    async probe(ep): Promise<AgentProbeResult> { return { ok: true, model: ep.model }; },
  };
  return d;
}
