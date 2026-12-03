/**
 * «הקלטה» — the recording routes end to end on a real server (wave 8 capture; proof checks 1, 6 and 7 as server behaviour): an agent
 * token opens a take, sends its parts over HTTP, heartbeats and finishes it; the take is adopted and imported; a server restart in the
 * middle of a take continues it (C7); the owner may cancel anyone's take through the generic cancel (C5g). Port 0; the fixture is made
 * here with ffmpeg and deleted.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RECORDING_API, RECORDING_LIMITS } from '@pulseframe/core';
import { startServer, type RunningServer } from './index.ts';

const dirs: string[] = [];
let fixture = '';
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };
beforeAll(() => {
  const d = tmp('pf-recr-fx-');
  fixture = path.join(d, 'cam.webm');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-t', '2', '-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '200k', fixture]);
}, 60_000);
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const client = (s: RunningServer, token: string | { cookie: string }) => {
  const h: Record<string, string> = typeof token === 'string' ? { authorization: `Bearer ${token}`, connection: 'close' } : { cookie: token.cookie, origin: s.url, connection: 'close' };
  return async (method: string, p: string, body?: unknown) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(`${s.url}/api/v1${p}`, { method, headers: { ...h, ...(raw ? { 'content-type': 'application/octet-stream' } : body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: raw ? new Uint8Array(body as Buffer) : JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as any };
  };
};
const CAMERA = { kind: 'camera', session: 'rec_routes00001', mime: 'video/webm;codecs=vp8', rate: { num: 30, den: 1 }, name: 'מצלמה.webm' };

describe('the recording routes on a real server', () => {
  it('create → parts → alive → finish over HTTP; the take is imported with its record; the owner cancels an agent\'s take; a declared part past 32 MiB is 413 before it is read', async () => {
    const s = await startServer({ port: 0, dataDir: tmp('pf-recr-a-') }, { recordingsTest: { idleMs: 60_000 } });
    try {
      const agent = client(s, s.auth.tokens.agent);
      const pid = (await agent('POST', '/projects', { name: 'rec routes' })).body.project.id;
      const c = await agent('POST', `/projects/${pid}/recordings`, CAMERA);
      expect([c.status, c.body.parts, c.body.partBytes]).toEqual([201, 0, 0]);
      const rid = c.body.recordingId as string;
      const bytes = fs.readFileSync(fixture);
      const half = Math.ceil(bytes.length / 2);
      expect((await agent('PUT', `/recordings/${rid}/parts/0`, bytes.subarray(0, half))).body).toMatchObject({ recordingId: rid, seq: 0, parts: 1, partBytes: half });
      expect((await agent('PUT', `/recordings/${rid}/parts/0`, bytes.subarray(0, half))).body.resent).toBe(true);
      expect((await agent('PUT', `/recordings/${rid}/parts/5`, bytes.subarray(half))).body.error).toMatchObject({ code: RECORDING_API.outOfOrder.code, details: { expected: 1 } });
      expect((await agent('POST', `/recordings/${rid}/alive`)).body).toEqual({ recordingId: rid, idleMs: 60_000 });
      // the heartbeat may carry the page's measured startOffsetUs (lead, after W1); anything else in the body is refused
      expect((await agent('POST', `/recordings/${rid}/alive`, { startOffsetUs: 12_500 })).body).toEqual({ recordingId: rid, idleMs: 60_000 });
      expect((s.store.getJob(rid).input as { lastStartOffsetUs?: number }).lastStartOffsetUs).toBe(12_500);
      expect((await agent('POST', `/recordings/${rid}/alive`, { startOffsetUs: -1 })).status).toBe(400);
      expect((await agent('POST', `/recordings/${rid}/alive`, { other: 1 })).status).toBe(400);
      await agent('PUT', `/recordings/${rid}/parts/1`, bytes.subarray(half));
      const fin = await agent('POST', `/recordings/${rid}/finish`, { parts: 2, bytes: bytes.length, activeMs: 2000, startOffsetUs: 33_000 });
      expect(fin.status).toBe(200);
      const imp = await s.imports.wait(fin.body.importJob.jobId);
      expect(imp.status, JSON.stringify(imp.error)).toBe('succeeded');
      expect(imp.actor).toBe('agent:local');
      const doc = (await agent('GET', `/projects/${pid}`)).body.project;
      const a = doc.assets[(imp.output as { assetId: string }).assetId];
      expect(a.provenance.upload.recording).toEqual({ kind: 'camera', session: CAMERA.session, mime: CAMERA.mime, rate: { num: 25, den: 1 }, startOffsetUs: 33_000 });
      expect(a.provenance.importedBy).toBe('agent:local');
      // the owner may cancel an agent's take (generic cancel, C5g); the part file goes
      const c2 = await agent('POST', `/projects/${pid}/recordings`, CAMERA);
      const owner = client(s, { cookie: s.auth.issueSession(new Request(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner } })).split(';')[0]! });
      const cancel = await owner('POST', `/jobs/${c2.body.recordingId}/cancel`);
      expect(cancel.body).toMatchObject({ jobId: c2.body.recordingId, status: 'canceled', outcome: 'canceled' });
      expect(fs.existsSync(path.join(s.store.tmpDir, `rec_${c2.body.recordingId}.part`))).toBe(false);
      // a declared length past partMaxBytes is refused by the route before the body is read
      const c3 = await agent('POST', `/projects/${pid}/recordings`, CAMERA);
      const big = await agent('PUT', `/recordings/${c3.body.recordingId}/parts/0`, Buffer.alloc(RECORDING_LIMITS.partMaxBytes + 1));
      expect([big.status, big.body.error.code]).toEqual([413, RECORDING_API.partTooLarge.code]);
    } finally { await s.close(); }
  }, 120_000);

  it('a server restart in the middle of a take continues it (C7): the later parts are accepted and the take is complete', async () => {
    const dataDir = tmp('pf-recr-b-');
    const bytes = fs.readFileSync(fixture);
    const half = Math.ceil(bytes.length / 2);
    let s = await startServer({ port: 0, dataDir }, { recordingsTest: { idleMs: 60_000 } });
    let rid = '', pid = '';
    try {
      const agent = client(s, s.auth.tokens.agent);
      pid = (await agent('POST', '/projects', { name: 'restart' })).body.project.id;
      rid = (await agent('POST', `/projects/${pid}/recordings`, CAMERA)).body.recordingId;
      await agent('PUT', `/recordings/${rid}/parts/0`, bytes.subarray(0, half));
    } finally { await s.close(); }
    s = await startServer({ port: 0, dataDir }, { recordingsTest: { idleMs: 60_000 } });
    try {
      const agent = client(s, s.auth.tokens.agent);
      expect(s.store.getJob(rid).status).toBe('running');
      expect((await agent('PUT', `/recordings/${rid}/parts/1`, bytes.subarray(half))).body.parts).toBe(2);
      const fin = await agent('POST', `/recordings/${rid}/finish`, { parts: 2, bytes: bytes.length, activeMs: 2000, startOffsetUs: 0 });
      expect([fin.status, fin.body.interrupted, fin.body.missing]).toEqual([200, undefined, undefined]);
      const imp = await s.imports.wait(fin.body.importJob.jobId);
      expect(imp.status, JSON.stringify(imp.error)).toBe('succeeded');
      expect(imp.projectId).toBe(pid);
    } finally { await s.close(); }
  }, 120_000);
});
