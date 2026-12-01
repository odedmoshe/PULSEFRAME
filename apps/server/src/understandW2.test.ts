/**
 * «מה יש בקליפ», W2 units (wave 8 understand): the reply validator (C12 rows; nothing repaired), the key-frame command and the JPEG
 * splitter (C4), the describe request on both agent families (no tools, no temperature, 800 tokens, no cache marks), the labelled
 * estimate of tokens per span (owner, 2026-12-01: measured and reported), the settings file and the describer's states, and footage
 * notes carried by an archive (D8). The job end to end is packages/evals/src/understand-proof.server.ts (labelled test double).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { DESCRIBE_SYSTEM, UNDERSTAND_SETTINGS_FILE, validateDescribeReply, type FootageNotesData } from '@pulseframe/core';
import { AGENT_PROVIDER_PRESETS, toAnthropicRequest, toOpenAIChatRequest } from '@pulseframe/providers';
import { importArchive, planArchive, writeArchive } from './archive.ts';
import { AgentKeyStore } from './agent/keys.ts';
import { createAgentProviders } from './agent/providers.ts';
import { Store } from './store.ts';
import { describeRequest, estimateRequestTokens, producerOf, spanBoundCents } from './understand/describer.ts';
import { jpegSize, keyframeArgs, splitJpegs } from './understand/keyframes.ts';
import { getNotes, putNotes } from './understand/notesDb.ts';
import { applySettings, cheapestVisionModel, describeEstimate, resolveDescriber, UnderstandSettingsFile } from './understand/settings.ts';
import { createTestDescriber } from './understand/testDescriber.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-und-w2-')); dirs.push(d); return d; };
const reply = (o: Record<string, unknown>) => JSON.stringify(o);

describe('validateDescribeReply (C12: nothing repaired, nothing translated)', () => {
  const good = { captionHe: 'כפיל בדיקה: תמונה כחולה', captionEn: 'TEST DOUBLE: a blue picture', tagsHe: ['כחול', 'blue'], tagsEn: ['blue'], onScreenText: ['F1-75'], shotSize: 'wide' };
  it('keeps a valid reply; one fenced block is unwrapped; the Hebrew fields keep only Hebrew', () => {
    const r = validateDescribeReply('```json\n' + reply(good) + '\n```', 'stop');
    expect(r).toEqual({ ok: true, fields: { caption: { he: good.captionHe, en: good.captionEn }, tags: { he: ['כחול'], en: ['blue'] }, text: ['F1-75'], size: 'wide' } });
  });
  it('unknown keys, no caption, not one object, text around the JSON: invalid_reply', () => {
    for (const raw of [reply({ ...good, extra: 1 }), reply({ tagsEn: ['x'] }), '[]', 'null', `Here: ${reply(good)}`, '```\n' + reply(good) + '\n```\n```\n{}\n```', 'x'.repeat(16_001)]) expect(validateDescribeReply(raw, 'stop')).toEqual({ ok: false, why: 'invalid_reply' });
    expect(validateDescribeReply(null, 'stop')).toEqual({ ok: false, why: 'invalid_reply' });
  });
  it('an English captionHe is dropped (never translated); with no English caption either the reply is invalid', () => {
    expect(validateDescribeReply(reply({ ...good, captionHe: 'a blue picture' }), 'stop')).toMatchObject({ ok: true, fields: { caption: { en: good.captionEn } } });
    expect(validateDescribeReply(reply({ captionHe: 'a blue picture' }), 'stop')).toEqual({ ok: false, why: 'invalid_reply' });
  });
  it('finish length → reply_cut and refusal → refused, whatever the text', () => {
    expect(validateDescribeReply(reply(good), 'length')).toEqual({ ok: false, why: 'reply_cut' });
    expect(validateDescribeReply(reply(good), 'refusal')).toEqual({ ok: false, why: 'refused' });
  });
  it('limits: captions cut at a word boundary to 200, tags to 12 of ≤ 40, text to 8 of ≤ 120, empty strings dropped, null size left out', () => {
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const r = validateDescribeReply(reply({ captionEn: long, tagsEn: [...Array.from({ length: 20 }, (_, i) => `t${i}`), ' '], onScreenText: ['', ...Array.from({ length: 10 }, () => 'y'.repeat(130))], shotSize: null }), 'stop');
    if (!r.ok) throw new Error('expected ok');
    expect(r.fields.caption!.en!.length).toBeLessThanOrEqual(200);
    expect(long.startsWith(r.fields.caption!.en!)).toBe(true);
    expect(r.fields.caption!.en!.endsWith(' ')).toBe(false);
    expect(r.fields.tags!.en).toHaveLength(12);
    expect(r.fields.text).toHaveLength(8);
    expect(r.fields.text!.every((t) => t.length === 120)).toBe(true);
    expect('size' in r.fields).toBe(false);
  });
});

describe('key frames (C4)', () => {
  it('the decided command line: select by decode index, long side 768 at most, full-range JPEG on a pipe, no network', () => {
    const a = keyframeArgs('/x.mp4', [3, 9]);
    expect(a).toContain('image2pipe');
    expect(a[a.indexOf('-protocol_whitelist') + 1]).toBe('file');
    expect(a.join(' ')).toContain("select='eq(n\\,3)+eq(n\\,9)',scale='if(gte(iw,ih),768,-2)':'if(gte(iw,ih),-2,768)':flags=bilinear,format=yuvj420p");
    expect(a.slice(a.indexOf('-c:v'), a.indexOf('-c:v') + 4)).toEqual(['-c:v', 'mjpeg', '-q:v', '3']);
  });
  it('two JPEGs on one pipe are split on SOI … EOI, a partial one is kept for later, garbage is refused; sizes read from the header', () => {
    const d = tmp();
    const f = path.join(d, 'k.mjpeg');
    execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=5:d=1', '-frames:v', '2', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', f]);
    const buf = fs.readFileSync(f);
    const s = splitJpegs(buf);
    expect(s.images).toHaveLength(2);
    expect(s.rest.length).toBe(0);
    expect(Buffer.concat(s.images).equals(buf)).toBe(true);
    expect(jpegSize(s.images[0]!)).toEqual({ w: 320, h: 180 });
    const part = splitJpegs(buf.subarray(0, s.images[0]!.length + 50));
    expect(part.images).toHaveLength(1);
    expect(part.rest.length).toBe(50);
    expect(() => splitJpegs(Buffer.from('not a jpeg'))).toThrow();
  });
});

describe('the describe request on the agent adapters (decision 1, C1)', () => {
  const jpeg = (w: number, h: number) => { const b = Buffer.alloc(32); b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255], 0); return new Uint8Array(b); };
  const frames = [1, 2, 3].map((k) => ({ jpeg: jpeg(512, 288), label: `00:0${k}.0` }));
  it('one user message with the frames in order; no tools, no temperature, 800 tokens, no cache marks, on both families', () => {
    const req = describeRequest(frames);
    expect(req).toMatchObject({ system: DESCRIBE_SYSTEM, tools: [], maxOutputTokens: 800, cache: false, parallelToolCalls: false });
    expect(req.messages).toHaveLength(1);
    expect((req.messages[0] as { text: string }).text).toContain('Frame 3 of 3: 00:03.0');
    const a = toAnthropicRequest(req, 'claude-haiku-5-5') as unknown as Record<string, unknown>;
    const o = toOpenAIChatRequest(req, 'gpt-6-luna', AGENT_PROVIDER_PRESETS.find((p) => p.id === 'openai')!) as unknown as Record<string, unknown>;
    for (const body of [a, o]) { expect('tools' in body).toBe(false); expect('tool_choice' in body).toBe(false); expect('temperature' in body).toBe(false); }
    expect(JSON.stringify(a)).not.toContain('cache_control');
    expect(a.max_tokens).toBe(800);
    expect(o.max_tokens).toBe(800);
  });
  it('tokens per span (an ESTIMATE, reported): 3 cloud frames at 512×288 and 1 local frame at 768×432', () => {
    const cloud = estimateRequestTokens(frames);
    const local = estimateRequestTokens([{ jpeg: jpeg(768, 432), label: '00:01.0' }]);
    // 512×288 → 19×11 = 209 patches a frame; 768×432 → 28×16 = 448
    expect(cloud.images).toBe(3 * 209);
    expect(local.images).toBe(448);
    expect(cloud.text).toBe(Math.ceil((DESCRIBE_SYSTEM.length + (describeRequest(frames).messages[0] as { text: string }).text.length) / 4));
    console.log(`[estimate] tokens per span: cloud 3×512px ${cloud.total} in (${cloud.images} picture, ${cloud.text} text), local 1×768px ${local.total} in; reply limit 800`);
    // the system text is below Anthropic's minimum cacheable prefix (512 tokens; agentCost.ts): caching it across spans would only add write cost
    expect(Math.ceil(DESCRIBE_SYSTEM.length / 4)).toBeLessThan(512);
  });
});

describe('settings and the describer states', () => {
  it('round-trips 0600; a missing or broken file reads as the defaults (auto on, density 10, no describer)', () => {
    const d = tmp();
    const f = new UnderstandSettingsFile(d);
    expect(f.read()).toEqual({ version: 1, auto: true, density: 10, describer: null });
    f.write({ version: 1, auto: false, density: 30, describer: null });
    expect(f.read()).toMatchObject({ auto: false, density: 30 });
    expect(fs.statSync(path.join(d, UNDERSTAND_SETTINGS_FILE)).mode & 0o777).toBe(0o600);
    fs.writeFileSync(path.join(d, UNDERSTAND_SETTINGS_FILE), '{');
    expect(f.read().auto).toBe(true);
  });
  it('not connected → 409 describer_not_connected; a text-only model → 409 describer_no_vision; a local model marked seeing → ready, 1 frame, nothing sent out; the cheapest vision model is suggested', () => {
    const d = tmp();
    const keys = new AgentKeyStore(d);
    const dbl = createTestDescriber();
    const providers = createAgentProviders(d, new Map([['openai-chat', dbl], ['anthropic-messages', dbl]]));
    const f = new UnderstandSettingsFile(d);
    const code = (fn: () => unknown) => { try { fn(); return 'accepted'; } catch (e) { return (e as { code: string }).code; } };
    expect(code(() => applySettings(f, providers, { describer: { providerId: 'openai', model: 'gpt-6-luna' } }))).toBe('describer_not_connected');
    keys.writeSettings({ providerId: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'text-only' });
    expect(code(() => applySettings(f, providers, { describer: { providerId: 'ollama', model: 'text-only' } }))).toBe('describer_no_vision');
    const ok = applySettings(f, providers, { describer: { providerId: 'ollama', model: 'text-only', seeing: true } });
    expect(ok.describer).toMatchObject({ state: 'ready', local: true, framesPerSpan: 1, sends: 'nothing', spendLimitCents: 25 });
    expect(ok.describer.estimate).toMatchObject({ heuristic: true, longSide: 768, perSpan: { cents: null } });
    keys.writeKey('anthropic', 'TEST-NOT-A-REAL-KEY');
    keys.writeSettings({ providerId: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' });
    expect(cheapestVisionModel(providers, 'anthropic')).toEqual({ providerId: 'anthropic', model: 'claude-haiku-5-5' });
    const cloud = resolveDescriber(providers, { providerId: 'anthropic', model: 'claude-haiku-5-5' });
    if (cloud.state !== 'ready') throw new Error(cloud.state);
    expect(cloud.framesPerSpan).toBe(3);
    const est = describeEstimate(cloud.resolved.row, false, 3, 10);
    expect(est.longSide).toBe(512);
    expect(est.perSpan.cents).toBeGreaterThan(0);
    console.log(`[estimate] Haiku 5.5, 3 frames: ${est.perSpan.inputTokens} in + ≤800 out ≈ ${est.perSpan.cents} cents a span, ${est.perMinute.cents} cents a minute of footage at density 10 (table prices; an estimate)`);
    expect(spanBoundCents(cloud.resolved.row, [{ jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 32, 2, 0, ...new Array(24).fill(0)]), label: 'x' }])).toBeGreaterThan(0);
    expect(producerOf(cloud.resolved, 3, 10, 512)).toMatchObject({ describer: 'TEST-DOUBLE-describer', providerId: 'anthropic', longSide: 512, framesPerSpan: 3, id: expect.stringMatching(/^[0-9a-f]{16}$/) });
  });
});

describe('footage notes travel in an archive (D8)', () => {
  it('exported from the table with the pointer\'s digest, validated and put back on import; an existing row is never replaced', async () => {
    const d = tmp();
    const store = new Store(d);
    try {
      const bytes = Buffer.from('not really a video');
      const hash = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
      const t = path.join(store.tmpDir, 'b'); fs.writeFileSync(t, bytes); store.putBlob(hash, t, bytes.length, 'video/mp4');
      const R = { num: 30, den: 1 };
      const pid = store.createProject({ name: 'arc' }).doc.id;
      const asset = { kind: 'video' as const, name: 'v.mp4', contentHash: hash, byteSize: bytes.length, container: 'mp4', mimeType: 'video/mp4', duration: T.frameTime(60, R), video: { width: 64, height: 36, frameRate: R, codec: 'h264', rotation: 0, frameCount: 60 }, provenance: { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' } };
      const id = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset } }] }).results[0]!.output!.assetId as string;
      const data: FootageNotesData = { format: 1, contentHash: hash, producer: { id: '0123456789abcdef', describer: 'TEST-DOUBLE-describer', providerId: 'llamacpp', model: 'TEST-DOUBLE-describer/1', modelFile: null, prompt: 'pf-describe/1', longSide: 768, density: 10, framesPerSpan: 1, minSpanSeconds: 2 }, rate: R, frameCount: 60, cuts: `sha256:${'b'.repeat(64)}`, spans: [{ i: 0, shots: [0, 0], start: 0, end: 60, keys: [30], state: 'described', caption: { en: 'TEST DOUBLE: a blue picture' } }] };
      const { digest } = putNotes(store.db, data);
      store.commit({ projectId: pid, actor: 'server:understand', allowInternal: true, ops: [{ op: 'attach_footage_notes', args: { method: 'm', createdAt: 'x', items: [{ assetId: id, producer: data.producer.id, model: data.producer.model, data: digest, spans: 1, described: 1, failed: 0 }] } }] });
      const plan = planArchive(store, pid);
      expect(plan.notes.map((n) => n.name)).toEqual([`notes/${hash.slice(7)}-0123456789abcdef.json`]);
      const chunks: Buffer[] = [];
      for await (const c of writeArchive(plan)) chunks.push(c);
      expect(Buffer.concat(chunks).length).toBe(plan.bytes);
      const file = path.join(d, 'a.tar'); fs.writeFileSync(file, Buffer.concat(chunks));
      // another data directory: the notes come back with the same digest, so the pointer finds them
      const d2 = tmp(), other = new Store(d2);
      try {
        importArchive(other, file);
        expect(getNotes(other.db, hash, data.producer.id)).toEqual({ data, digest });
      } finally { other.close(); }
      // the same data directory: its own row is kept, the archive's is not written over it
      const mine = { ...data, spans: [{ ...data.spans[0]!, caption: { en: 'TEST DOUBLE: mine' } }] };
      putNotes(store.db, mine);
      importArchive(store, file);
      expect(getNotes(store.db, hash, data.producer.id)!.data.spans[0]!.caption).toEqual({ en: 'TEST DOUBLE: mine' });
    } finally { store.close(); }
  });
});
