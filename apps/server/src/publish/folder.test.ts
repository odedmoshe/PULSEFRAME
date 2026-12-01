/**
 * «פרסום» W1: the folder destination (verify C17a, D7) — through the runtime and the job with a real Store, and copyToFolder alone for
 * the failures. Synthetic files written at test time; the temp folders are deleted afterwards.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PUBLISH_JOB_TYPE, type PublishResult } from '@pulseframe/core';
import { loadConfig, type Config } from '../config.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { Governance, type Principal } from '../governance.ts';
import { Store } from '../store.ts';
import { PublishJobError } from './contract.ts';
import { copyToFolder, folderFailure, localDate, makeNewFolder } from './folder.ts';
import { createPublishRuntime, notBuiltYoutubeAdapter, type PublishRuntimeImpl } from './runtime.ts';

const AGENT_OPEN: Principal = { actor: 'agent:a', kind: 'agent', scopes: ['observe', 'edit'], open: true };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
let dir = '', out = '', cfg: Config, store: Store, rt: PublishRuntimeImpl, pid = '';
const NOW = Date.parse('2026-12-01T12:00:00Z');
const DATE = localDate(NOW);

function exportJob(ext: string, mime: string, format: string, bytes: number, fill: number) {
  const j = store.createJob(pid, 'export', 'user:local', {});
  const file = `${j.id}.${ext}`;
  const buf = Buffer.alloc(bytes, fill);
  fs.writeFileSync(path.join(store.outDir, file), buf);
  store.updateJob(j.id, { status: 'succeeded', output: { file, bytes, mimeType: mime, options: { format }, manifest: { output: { width: 1920, height: 1080 } } } });
  return { id: j.id, sha: sha(buf), bytes };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-folder-'));
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-dest-'));
  cfg = { ...loadConfig({}), dataDir: path.join(dir, 'data'), port: 0 };
  store = new Store(cfg.dataDir);
  pid = store.createProject({ name: 'Family day' }).doc.id;
  rt = createPublishRuntime({ cfg, store, gov: new Governance(store), keys: new ConnectorKeyStore(cfg.dataDir), test: { now: () => NOW } }, notBuiltYoutubeAdapter);
});
afterEach(async () => {
  await rt.stop();
  store.close();
  fs.chmodSync(out, 0o700);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
});

describe('P9 / P11 folder publish', () => {
  it('set by an agent in open mode; a new folder "<title> <date>" with the film, the PNG and <title>.description.txt, sizes and sha256 equal; a second publish makes " (2)"; nothing overwritten; no absolute path in the result', async () => {
    rt.setSettings(AGENT_OPEN, out);
    const film = exportJob('mp4', 'video/mp4', 'mp4-h264-aac', 300_000, 3), thumb = exportJob('png', 'image/png', 'png', 5000, 9);
    const meta = { title: 'Family: day/out?', description: 'Grandma\'s garden.\n\nCredits\n\nx' };
    const a = await rt.start(AGENT_OPEN, pid, { destination: 'folder', exportJobId: film.id, thumbnail: { exportJobId: thumb.id }, meta });
    expect(a.warnings.map((w) => w.code)).toEqual(['publish_outward']);
    await rt.idle();
    const job = store.getJob(a.jobId);
    expect([job.status, JSON.parse(job.stage!).stage]).toEqual(['succeeded', 'done']);
    const r = job.output as Extract<PublishResult, { destination: 'folder' }>;
    const name = `Family day out ${DATE}`;
    expect(r.folderName).toBe(name);
    expect(r.files).toEqual([
      { name: 'Family day out.mp4', bytes: film.bytes, sha256: film.sha },
      { name: 'Family day out.thumbnail.png', bytes: thumb.bytes, sha256: thumb.sha },
      { name: 'Family day out.description.txt', bytes: Buffer.byteLength(meta.description), sha256: sha(meta.description) },
    ]);
    for (const f of r.files) expect(sha(fs.readFileSync(path.join(out, name, f.name)))).toBe(f.sha256);
    expect(JSON.stringify(job.output)).not.toContain(out);
    const b = await rt.start(AGENT_OPEN, pid, { destination: 'folder', exportJobId: film.id, meta: { title: meta.title } });
    await rt.idle();
    expect(store.getJob(b.jobId).output.folderName).toBe(`${name} (2)`);
    expect(fs.readFileSync(path.join(out, name, 'Family day out.description.txt'), 'utf8')).toBe(meta.description);
    expect(fs.readdirSync(out).sort()).toEqual([name, `${name} (2)`]);
    expect(store.openJobs(PUBLISH_JOB_TYPE)).toEqual([]);
  });
  it('the folder removed after it was set: the start answers destination_not_connected; removed between start and run: the job fails folder_missing', async () => {
    rt.setSettings(AGENT_OPEN, out);
    const film = exportJob('mp4', 'video/mp4', 'mp4-h264-aac', 1000, 1);
    const gone = path.join(dir, 'gone'); fs.mkdirSync(gone);
    rt.setSettings(AGENT_OPEN, gone);
    fs.rmdirSync(gone);
    await expect(rt.start(AGENT_OPEN, pid, { destination: 'folder', exportJobId: film.id, meta: { title: 'x' } })).rejects.toMatchObject({ code: 'destination_not_connected' });
    const j = store.createJob(pid, PUBLISH_JOB_TYPE, AGENT_OPEN.actor, { destination: 'folder', exportJobId: film.id, meta: { title: 'x', visibility: 'private' }, warnings: [], folder: gone });
    rt.recover();
    await rt.idle();
    expect(store.getJob(j.id).error?.code).toBe('folder_missing');
  });
});

describe('copyToFolder alone', () => {
  const src = () => { const f = path.join(dir, 'src.bin'); fs.writeFileSync(f, Buffer.alloc(1234, 5)); return f; };
  const base = (over: Partial<Parameters<typeof copyToFolder>[0]> = {}) => ({ parent: out, title: 'Clip', date: '2026-12-01', film: { path: src(), bytes: 1234 }, thumbnail: null, description: '', signal: new AbortController().signal, onFolder: () => {}, onProgress: () => {}, ...over });
  it('a copy whose size differs from the export\'s record is copy_mismatch, and the partial folder is removed', async () => {
    await expect(copyToFolder(base({ film: { path: src(), bytes: 999 } }))).rejects.toMatchObject({ code: 'copy_mismatch' });
    expect(fs.readdirSync(out)).toEqual([]);
  });
  it('a folder that cannot be written to is folder_not_writable; a missing one folder_missing; disk full maps to folder_disk_full', async () => {
    if (process.getuid?.() !== 0) {
      fs.chmodSync(out, 0o500);
      await expect(copyToFolder(base())).rejects.toMatchObject({ code: 'folder_not_writable' });
      fs.chmodSync(out, 0o700);
    }
    await expect(copyToFolder(base({ parent: path.join(out, 'none') }))).rejects.toMatchObject({ code: 'folder_missing' });
    const full = folderFailure(Object.assign(new Error('no space'), { code: 'ENOSPC' }));
    expect(full).toBeInstanceOf(PublishJobError);
    expect((full as PublishJobError).code).toBe('folder_disk_full');
  });
  it('never overwrites: a clash adds " (2)", " (3)"; the cleaned name drops path and reserved characters', () => {
    expect(makeNewFolder(out, 'A 2026-12-01')).toBe('A 2026-12-01');
    expect(makeNewFolder(out, 'A 2026-12-01')).toBe('A 2026-12-01 (2)');
    expect(makeNewFolder(out, 'A 2026-12-01')).toBe('A 2026-12-01 (3)');
  });
  it('an abort stops the copy and removes the partial folder', async () => {
    const ac = new AbortController(); ac.abort();
    await expect(copyToFolder(base({ signal: ac.signal }))).rejects.toBeTruthy();
    expect(fs.readdirSync(out)).toEqual([]);
  });
});
