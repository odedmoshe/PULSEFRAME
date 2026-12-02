/**
 * Keeps the Hebrew of «הקלטה» (packages/i18n/src/capture.ts HE_CAPTURE) in step with the fixed English of core CAPTURE_REFUSALS (the op)
 * and RECORDING_API (the routes): every sentence is worded in Hebrew with a next step by its own pattern, and every pattern is used. Also:
 * the shared strings exist in both languages with the same keys; Hebrew is plural-addressed and never calls the delay «השהיה» (pause);
 * nothing calls a take good or in sync. W1's row provokes each refusal through the built body and the recordings runtime.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import * as T from '@pulseframe/time';
import { applyTransaction, CAPTURE_OP, CAPTURE_REFUSALS, captureRefusal, createProject, OpError, RECORDING_API, RECORDING_LIMITS } from '@pulseframe/core';
import { loadConfig } from '../../../apps/server/src/config.ts';
import { Governance } from '../../../apps/server/src/governance.ts';
import { assertMayHandleRecording, notBuiltRecordingsRuntime } from '../../../apps/server/src/recordings/contract.ts';
import { createRecordingsRuntime } from '../../../apps/server/src/recordings/runtime.ts';
import { Store } from '../../../apps/server/src/store.ts';
import { CAPTURE_EN, CAPTURE_HE, CAPTURE_REFUSAL_PATTERNS, dictionaries, HE_CAPTURE, translateRefusal } from '../../i18n/src/index.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [
  CAPTURE_REFUSALS.notBuilt.message(), CAPTURE_REFUSALS.duplicateRole.message('camera'), CAPTURE_REFUSALS.roleMismatch.message('ast_a', 'voice'), CAPTURE_REFUSALS.layoutNeedsPair.message(),
];
const apiSentences = [
  RECORDING_API.notBuilt.message(), RECORDING_API.notARecording.message('job_a'), RECORDING_API.notYours.message(), RECORDING_API.closed.message('succeeded'),
  RECORDING_API.outOfOrder.message(3), RECORDING_API.busy.message(), RECORDING_API.resendDiffers.message(2), RECORDING_API.partTooLarge.message(33554432),
  RECORDING_API.capReached.message(2147483648), RECORDING_API.diskFull.message(), RECORDING_API.partsMissing.message(9, 7), RECORDING_API.empty.message(),
];

describe('capture refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = CAPTURE_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_CAPTURE[i]![1](HE_CAPTURE[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(CAPTURE_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(CAPTURE_REFUSALS).length + Object.keys(RECORDING_API).length);
  });
  it('every route refusal has its error.code wording in both languages (disk_full is the import queue\'s)', () => {
    for (const r of Object.values(RECORDING_API)) for (const lang of ['he', 'en'] as const) expect((dictionaries[lang] as Record<string, string>)[`error.code.${r.code}`], `${lang} ${r.code}`).toBeTruthy();
  });
  it('W1: each op refusal provoked through place_recording and each route refusal provoked through the recordings runtime and its checks is worded by the same pattern', async () => {
    const patternOf = (en: string) => CAPTURE_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
    const worded = (en: string) => { const he = translateRefusal('he', en) ?? ''; expect(HEBREW.test(he), `${en} → ${he}`).toBe(true); return patternOf(en); };
    // the op
    let doc = createProject({ id: 'prj_w', name: 'W', width: 640, height: 360 });
    const prov = { origin: 'fixture', importedAt: '2026-12-02T10:00:00Z', importedBy: 't' };
    doc = applyTransaction(doc, [
      { op: 'import_asset', args: { asset: { kind: 'video', name: 'v.mkv', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'matroska', mimeType: 'video/x-matroska', duration: T.rt(4, 1), video: { width: 640, height: 360, frameRate: { num: 30, den: 1 }, frameCount: 120, codec: 'h264', rotation: 0 }, provenance: prov } } },
      { op: 'import_asset', args: { asset: { kind: 'audio', name: 'a.wav', contentHash: `sha256:${'b'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(4, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov } } },
    ], { idSeed: 'w_', actor: 't', allowInternal: true }).doc;
    const [v, a] = Object.keys(doc.assets) as [string, string];
    const opProvoked = new Map<string, number>();
    for (const [key, args] of [
      ['duplicateRole', { takes: [{ assetId: v, role: 'screen', start: T.ZERO }, { assetId: v, role: 'screen', start: T.ZERO }] }],
      ['roleMismatch', { takes: [{ assetId: a, role: 'camera', start: T.ZERO }] }],
      ['layoutNeedsPair', { takes: [{ assetId: v, role: 'screen', start: T.ZERO }], layoutId: 'layout.pip-bottom-left' }],
    ] as const) {
      try { applyTransaction(doc, [{ op: CAPTURE_OP, args }], { idSeed: 'x_', actor: 'user:local' }); expect.unreachable(); } catch (e) {
        expect((e as OpError).details.reason).toBe(CAPTURE_REFUSALS[key].reason);
        opProvoked.set(key, worded((e as OpError).message));
      }
    }
    opProvoked.set('notBuilt', worded(captureRefusal('notBuilt', {}).message)); // the built body never says it; its row stays for a build without it
    const opCanon: Record<string, string> = { notBuilt: opSentences[0]!, duplicateRole: opSentences[1]!, roleMismatch: opSentences[2]!, layoutNeedsPair: opSentences[3]! };
    expect([...opProvoked.keys()].sort()).toEqual(Object.keys(CAPTURE_REFUSALS).sort());
    for (const [key, i] of opProvoked) expect(i, key).toBe(patternOf(opCanon[key]!));
    // the routes: the runtime and the per-take check, on a real store (port-free)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-capword-'));
    const store = new Store(dir);
    const gov = new Governance(store);
    const rt = createRecordingsRuntime({ cfg: { ...loadConfig({}), dataDir: dir, maxUploadBytes: 100, maxUploadBytesSet: true, importReserveBytes: 0 }, store, gov, imports: null, test: { freeBytes: () => free } });
    let free: number | null = 1e12;
    const user = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] } as never;
    const pid = store.createProject({ name: 'w' }).doc.id;
    const body = { kind: 'screen', session: 'rec_wording0001', mime: 'video/webm', name: 's.webm' } as const;
    const open = () => store.getJob(rt.create(user, pid, body).recordingId);
    const part = (job: ReturnType<typeof open>, seq: number, b: Buffer | Readable) => rt.putPart(user, store.getJob(job.id), { seq, body: Buffer.isBuffer(b) ? Readable.from([b]) : b, declaredBytes: null });
    const got = new Map<string, number>();
    const catchIt = async (key: keyof typeof RECORDING_API, f: () => unknown) => {
      try { await f(); expect.unreachable(key); } catch (e) { expect((e as { code: string }).code, key).toBe(RECORDING_API[key].code); got.set(key, worded((e as Error).message)); }
    };
    try {
      await catchIt('notBuilt', () => notBuiltRecordingsRuntime.create(user, pid, body));
      await catchIt('notARecording', () => assertMayHandleRecording(gov, user, store.createJob(pid, 'import', 'user:local', {})));
      await catchIt('notYours', () => assertMayHandleRecording(gov, { actor: 'agent:other', kind: 'agent', scopes: ['observe', 'edit'] } as never, open()));
      const j = open();
      await part(j, 0, Buffer.alloc(10, 1));
      await catchIt('outOfOrder', () => part(j, 3, Buffer.alloc(10)));
      await catchIt('resendDiffers', () => part(j, 0, Buffer.alloc(10, 2)));
      const slow = new PassThrough(); const first = part(j, 1, slow);
      await catchIt('busy', () => part(j, 1, Buffer.alloc(1)));
      slow.end(Buffer.alloc(5)); await first;
      await catchIt('partTooLarge', () => part(j, 2, Readable.from([Buffer.alloc(RECORDING_LIMITS.partMaxBytes + 1)])));
      rt.discard(user, store.getJob(j.id));
      await catchIt('closed', () => part(j, 2, Buffer.alloc(1)));
      await catchIt('capReached', () => part(open(), 0, Buffer.alloc(101)));
      free = 10;
      await catchIt('diskFull', () => part(open(), 0, Buffer.alloc(10)));
      await catchIt('partsMissing', () => rt.finish(user, open(), { parts: 2, bytes: 20, activeMs: 1, startOffsetUs: 0 }));
      await catchIt('empty', () => rt.finish(user, store.getJob(rt.create(user, pid, { kind: 'voice', session: 'rec_wording0001', mime: 'audio/wav', name: 'v.wav', pcm: { sampleRate: 48000, channels: 1 } }).recordingId), { parts: 0, bytes: 0, activeMs: 1, startOffsetUs: 0 }));
    } finally { rt.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
    expect([...got.keys()].sort()).toEqual(Object.keys(RECORDING_API).sort());
    const canon: Record<string, string> = { notBuilt: RECORDING_API.notBuilt.message(), notARecording: RECORDING_API.notARecording.message('job_a'), notYours: RECORDING_API.notYours.message(), closed: RECORDING_API.closed.message('canceled'), outOfOrder: RECORDING_API.outOfOrder.message(1), busy: RECORDING_API.busy.message(), resendDiffers: RECORDING_API.resendDiffers.message(0), partTooLarge: RECORDING_API.partTooLarge.message(1), capReached: RECORDING_API.capReached.message(100), diskFull: RECORDING_API.diskFull.message(), empty: RECORDING_API.empty.message(), partsMissing: RECORDING_API.partsMissing.message(2, 0) };
    for (const [k, i] of got) expect(i, k).toBe(patternOf(canon[k]!));
  });
});

describe('capture strings', () => {
  it('he and en have the same keys, all in the dictionaries; no «השהיה» for the delay; nothing says good or in sync', () => {
    expect(Object.keys(CAPTURE_EN).sort()).toEqual(Object.keys(CAPTURE_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(CAPTURE_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    for (const v of Object.values(CAPTURE_HE)) { expect(v).not.toMatch(/השהיה|מסונכרן|מושלם/); expect(v).not.toMatch(/\bבחר\b|\bלחץ\b/); }
    for (const v of Object.values(CAPTURE_EN)) expect(v).not.toMatch(/\bin sync\b|\bperfect\b|\bpause\b/i);
    expect(CAPTURE_HE['capture.latencyStated']).toContain('לא נמדד');
  });
});
