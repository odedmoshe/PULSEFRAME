/**
 * LABELLED TEST STAND-IN of «יצירה» (wave 8 generate, W1's tests only; never chosen from the environment, never in index.ts's own path).
 * It is NOT the Gemini adapter and NOT W2's transport: W2 builds both (providers generate/gemini.ts, generate/transport.ts) at the same
 * time, from Gemini's documentation. This stand-in proves the runtime's plumbing (job, money, checks, pins) against the frozen contract
 * (adapter.ts GeneratorAdapter, contract.ts GenerateTransport). Its wire is invented for the test and says so in every answer:
 * - the adapter builds `{"standin":"W1 test stand-in, not a real wire","prompt":…,"image"?: base64}` and reads `{"pictures":[base64…]}`,
 *   `{"refuse":{"code","text"}}`, a 401 / 429 / 402, anything else answer_unreadable;
 * - the transport answers from a script per send and records every send (the built request, the key used) — no socket is opened.
 */
import { createHash } from 'node:crypto';
import { GEMINI_GENERATOR, type GenBuiltRequest, type GeneratorAdapter, type GeneratorDescriptor, type GenParsed } from '@pulseframe/providers';
import type { GenerateSendResult, GenerateTransport } from './contract.ts';

export const STANDIN_LABEL = 'W1 test stand-in, not a real wire';

/** The stand-in adapter over the real catalog row (prices, sizes, terms) — the wire is invented for the test. */
export function standinAdapter(descriptor: GeneratorDescriptor = GEMINI_GENERATOR): GeneratorAdapter & { builds: GenBuiltRequest[] } {
  const builds: GenBuiltRequest[] = [];
  return {
    descriptor, builds,
    ready: (keySet) => (keySet ? { ok: true } : { ok: false, state: 'not_connected' }),
    build(req) {
      const native = descriptor.models.find((m) => m.id === req.model)?.limits.candidates.native ?? false;
      const image = req.input ? Buffer.from(req.input.bytes) : null;
      const body = JSON.stringify({ standin: STANDIN_LABEL, prompt: req.prompt, size: req.size, ...(native ? { count: req.candidates } : {}), ...(image ? { image: image.toString('base64') } : {}) });
      const attachments = req.input && image ? [{ assetId: req.input.assetId, what: 'picture' as const, sha256: `sha256:${createHash('sha256').update(image).digest('hex')}`, bytes: image.length, w: req.input.w, h: req.input.h, mimeType: req.input.mimeType }] : [];
      const b: GenBuiltRequest = { method: 'POST', url: `https://${descriptor.apiHosts[0]}/standin/${req.model}`, headers: { 'content-type': 'application/json' }, body, attachments, requests: native ? 1 : req.candidates };
      builds.push(b);
      return b;
    },
    parse(status, body): GenParsed {
      if (status === 401 || status === 403) return { state: 'failed', code: 'provider_unauthorized', providerText: Buffer.from(body).toString('utf8') };
      if (status === 429) return { state: 'failed', code: 'provider_rate_limited' };
      if (status === 402) return { state: 'failed', code: 'provider_no_credit' };
      if (status === 400) return { state: 'failed', code: 'bad_request', providerText: Buffer.from(body).toString('utf8') };
      if (status === 503) return { state: 'failed', code: 'provider_unavailable', providerText: Buffer.from(body).toString('utf8') };
      let j: any;
      try { j = JSON.parse(Buffer.from(body).toString('utf8')); } catch { return { state: 'failed', code: 'answer_unreadable' }; }
      if (status === 200 && j?.refuse) return { state: 'refused', providerCode: String(j.refuse.code), providerText: String(j.refuse.text) };
      if (status === 200 && Array.isArray(j?.pictures)) return { state: 'done', outputs: j.pictures.map((p: { b64?: string; url?: string; mime?: string }) => (p.url ? { kind: 'url' as const, url: p.url, mimeType: p.mime ?? null } : { kind: 'inline' as const, base64: p.b64 ?? '', mimeType: p.mime ?? 'image/png' })), usage: { units: typeof j.units === 'number' ? j.units : null, providerRequestId: j.id ?? null } };
      return { state: 'failed', code: 'answer_unreadable' };
    },
  };
}

export type StandinStep =
  | { pictures: { b64?: string; url?: string; mime?: string }[]; units?: number; id?: string }
  | { refuse: { code: string; text: string } }
  | { status: number; text?: string }
  | { notSent: string }
  | { lost: string }
  /** waits until the request is aborted, then answers as a transport does after writing (lost) or before (not sent) */
  | { hang: 'after-write' | 'before-write' };
export interface SendRecord { url: string; body: string; key: string; attachments: GenBuiltRequest['attachments'] }

/** The stand-in transport: one script step per send (the last repeats); records each send and each fetch. */
export function standinTransport(script: StandinStep[] = [{ pictures: [] }], files: Record<string, { bytes: Uint8Array; contentType: string | null }> = {}): GenerateTransport & { sends: SendRecord[]; fetches: string[]; fetchHosts: string[][]; script: StandinStep[]; files: typeof files } {
  const t = {
    sends: [] as SendRecord[], fetches: [] as string[], fetchHosts: [] as string[][], script, files,
    async send(_d: GeneratorDescriptor, built: GenBuiltRequest, key: string, opts: { signal: AbortSignal }): Promise<GenerateSendResult> {
      const step = t.script.length > 1 ? t.script.shift()! : t.script[0]!;
      if ('notSent' in step) return { sent: false, reason: step.notSent };
      if ('hang' in step && step.hang === 'before-write') {
        await new Promise<void>((r) => { if (opts.signal.aborted) r(); else opts.signal.addEventListener('abort', () => r(), { once: true }); });
        return { sent: false, reason: 'canceled before the request was written' };
      }
      t.sends.push({ url: built.url, body: typeof built.body === 'string' ? built.body : Buffer.from(built.body).toString('utf8'), key, attachments: built.attachments });
      if ('lost' in step) return { sent: true, lost: true, reason: step.lost };
      if ('hang' in step) {
        await new Promise<void>((r) => { if (opts.signal.aborted) r(); else opts.signal.addEventListener('abort', () => r(), { once: true }); });
        return { sent: true, lost: true, reason: 'canceled after the request was written' };
      }
      const json = (status: number, v: unknown): GenerateSendResult => ({ sent: true, lost: false, status, headers: { 'content-type': 'application/json', 'x-standin': STANDIN_LABEL }, body: new Uint8Array(Buffer.from(typeof v === 'string' ? v : JSON.stringify(v))) });
      if ('status' in step) return json(step.status, step.text ?? '');
      if ('refuse' in step) return json(200, { refuse: step.refuse });
      return json(200, { pictures: step.pictures, ...(step.units !== undefined ? { units: step.units } : {}), ...(step.id ? { id: step.id } : {}) });
    },
    async fetchOutput(url: string, maxBytes: number, opts: { hosts: readonly string[] }) {
      t.fetches.push(url);
      t.fetchHosts.push([...opts.hosts]);
      const f = t.files[url];
      if (!f) throw new Error(`the stand-in has no file at ${url}`);
      if (f.bytes.length > maxBytes) throw new Error(`the file is larger than ${maxBytes} bytes`);
      return f;
    },
  };
  return t;
}
