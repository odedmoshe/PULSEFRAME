/**
 * The engine.run job end to end in the server (wave 8 engines W1): a real store, the compute lane, this machine's FFmpeg and the
 * LABELLED stand-in «מנוע בדיקה — לא אמיתי» (packages/evals/fixtures/engines/standin.py) for script mode. Tiny synthetic media made at
 * test time in a temp folder (deleted after). The yt-dlp of the link import is a LABELLED stand-in script written into the temp folder;
 * the link importer is a labelled stand-in (W2 writes the real one in engines/link.ts).
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssetSchema, ENGINE_JOB_TYPE, EngineRecordSchema, type EngineRunRequest } from '@pulseframe/core';
import type { Principal } from '../governance.ts';
import { ingestUpload } from '../ingest.ts';
import { FifoComputeLane } from '../lane.ts';
import { jobPins } from '../storage.ts';
import { Store } from '../store.ts';
import type { EngineLinkImporter } from './contract.ts';
import { procStartTimeSync } from './kill.ts';
import { createEngineRunner, type EngineRuntime } from './runner.ts';

let dir: string; let store: Store; let projectId: string; let runner: EngineRuntime;
let clipId: string; let clipHash: string; let songId: string;
const owner: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { stdio: 'ignore' });
const linkCalls: Parameters<EngineLinkImporter>[0][] = [];
/** LABELLED STAND-IN for W2's importLinkResult: records what it was handed (the file must still be in the run folder). */
const lane = new FifoComputeLane();
/** when set, the stand-in importer takes the compute lane as the real import queue does for a file it converts (within 5 s or it fails) */
let importerTakesLane = false;
const importLink: EngineLinkImporter = async (a) => {
  linkCalls.push({ ...a, info: a.info }); expect(fs.existsSync(a.file)).toBe(true);
  if (importerTakesLane) {
    let timer: NodeJS.Timeout | undefined;
    const release = await Promise.race([lane.acquire('import (test)'), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('the import waited for the compute lane the run still holds')), 5_000); })]);
    clearTimeout(timer); release();
  }
  return { assetId: 'asset_from_link', warnings: [] };
};
let linkMax: number | null = null;
const fakeYtDlp = () => path.join(dir, 'tools', 'yt-dlp');

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-job-'));
  store = new Store(path.join(dir, 'data'), 0);
  projectId = store.createProject({ name: 'engines', width: 64, height: 48, frameRate: { num: 10, den: 1 } }).doc.id;
  const media = path.join(dir, 'media'); fs.mkdirSync(media);
  ff('-f', 'lavfi', '-i', 'testsrc=s=64x48:r=10:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(media, 'clip.mp4'));
  ff('-f', 'lavfi', '-i', 'sine=f=330:d=1', '-c:a', 'pcm_s16le', path.join(media, 'song.wav'));
  const add = async (f: string) => {
    const asset = await ingestUpload(store, Readable.toWeb(fs.createReadStream(f)) as never, path.basename(f), 'test', 1 << 30);
    return { id: store.commit({ projectId, actor: 'test', allowInternal: true, ops: [{ op: 'import_asset', args: { asset } }] }).results[0]!.output!.assetId as string, hash: asset.contentHash };
  };
  const c = await add(path.join(media, 'clip.mp4')); clipId = c.id; clipHash = c.hash;
  songId = (await add(path.join(media, 'song.wav'))).id;
  // LABELLED STAND-IN for yt-dlp (never downloads): prints a version, copies a local fixture to out/media.mp4 (or grows a file forever)
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.writeFileSync(fakeYtDlp(), `#!${process.env.PYTHON ?? '/usr/bin/env python3'}
# LABELLED STAND-IN for yt-dlp (engines W1 job.test.ts): no network
import json, shutil, sys, time
a = sys.argv[1:]
if a == ['--version']:
    print('2026.11.23'); sys.exit(0)
url = a[-1]
print('[stand-in] argv ' + json.dumps(a), flush=True)
if 'grow' in url:
    with open('out/media.mp4.part', 'wb') as f:
        for i in range(400):
            f.write(b'x' * 10000); f.flush(); time.sleep(0.05)
    sys.exit(0)
shutil.copyfile(${JSON.stringify(path.join(media, 'clip.mp4'))}, 'out/media.mp4')
json.dump({'extractor': 'stand-in', 'webpage_url': url, 'license': 'Creative Commons Attribution license (reuse allowed)'}, open('out/media.info.json', 'w'))
`);
  fs.chmodSync(fakeYtDlp(), 0o755);
  if (!process.env.PYTHON) { try { execFileSync('/usr/bin/env', ['python3', '--version']); } catch { /* the link tests then fail honestly */ } }
  runner = createEngineRunner({
    store, lane,
    cfg: { dataDir: store.dataDir, enginesTest: true, ytDlpPath: fakeYtDlp(), toolsPython: null, enginesExtraEnv: [] },
    importLink, linkMaxBytes: () => linkMax,
    serverEnv: { ...process.env, PF_OWNER_TOKEN: 'owner-token-must-not-leak' },
  });
});
afterAll(async () => { await runner.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const runDir = (jobId: string) => path.join(store.dataDir, 'engines', 'runs', jobId);
async function finish(jobId: string) { await runner.jobs.idle(); return { row: store.getJob(jobId), report: runner.report(projectId, jobId) }; }
const logOf = (jobId: string) => fs.readFileSync(runner.log(projectId, jobId).path, 'utf8');
const standIn = (actions: unknown[], outputs: EngineRunRequest['outputs'], extra: Partial<EngineRunRequest> = {}): EngineRunRequest =>
  ({ engine: 'test.stand-in', mode: 'script', script: JSON.stringify(actions), outputs, name: 'stand-in run', ...extra });

describe('engine.run with the labelled stand-in (script mode)', () => {
  it('writes declared outputs; inputs are copies; the env has no PF_ name or token; the log is a blob; the run folder is gone', async () => {
    const { jobId } = await runner.start(owner, projectId, standIn([
      { print: 'hello from the stand-in' }, { progress: [1, 2] }, { env: true },
      { overwrite: 'in/src.mp4' },
      { png: 'out/still.png', w: 16, h: 16, rgba: [200, 40, 40, 255] }, { wav: 'out/tone.wav', seconds: 0.5, freq: 440 },
      { json: 'out/facts.json', value: { ok: 1 } }, { junk: 'out/stray.bin', bytes: 20 },
    ], [{ name: 'still', kind: 'image', ext: 'png' }, { name: 'tone', kind: 'audio', ext: 'wav' }, { name: 'facts', kind: 'json', ext: 'json' }],
    { inputs: { src: { assetId: clipId }, notes: { text: 'שלום\n', ext: 'txt' } } }), { warnings: [] });
    const { row, report } = await finish(jobId);
    expect(report.failure).toBeUndefined();
    expect(report.status).toBe('succeeded');
    expect(report.outputs!.map((o) => o.name)).toEqual(['still', 'tone', 'facts']);
    expect(report.outputs![0]!.stills).toHaveLength(3);
    expect(report.warnings.map((w) => w.why)).toEqual(['engine_extra_files']);
    expect(report.warnings[0]!.message).toContain('out/stray.bin');
    expect(typeof report.seconds).toBe('number'); expect(typeof report.checkSeconds).toBe('number'); expect(typeof report.waitedSeconds).toBe('number');
    // the text input went in as a blob at submit (C7): the row's input holds its hash, not the text
    expect(row.input.inputs.notes).toMatchObject({ textSha256: expect.stringMatching(/^sha256:/), ext: 'txt', bytes: Buffer.byteLength('שלום\n') });
    expect(JSON.stringify(row.input)).not.toContain('שלום');
    // the stand-in overwrote its copy; the project's blob is untouched (copied, never linked)
    expect(execFileSync('sha256sum', [store.blobPath(clipHash)]).toString().split(' ')[0]).toBe(clipHash.slice(7));
    // pid + start time recorded on the row before output
    expect(row.output.pid).toMatchObject({ pid: expect.any(Number), platform: process.platform });
    if (process.platform === 'linux') expect(row.output.pid.startTime).toMatch(/^\d+$/);
    // the log: header, [out] lines, the environment the engine saw
    const log = logOf(jobId);
    expect(log).toContain('[log] engine test.stand-in');
    expect(log).toContain('[log] env names');
    expect(log).toContain('[out] hello from the stand-in');
    expect(log).toContain('[out] PF-PROGRESS 1 2');
    const envLines = log.split('\n').filter((l) => /^\[out\] [A-Za-z_][A-Za-z0-9_]*=/.test(l)).map((l) => l.slice(6));
    expect(envLines.some((l) => l.startsWith('PF_'))).toBe(false);
    expect(log).not.toContain('owner-token-must-not-leak');
    expect(envLines).toContain(`HOME=${path.join(runDir(jobId), 'home')}`);
    expect(envLines).toContain(`XDG_CACHE_HOME=${path.join(store.dataDir, 'engines', 'cache', 'test.stand-in')}`);
    expect(row.output.logSha256).toMatch(/^sha256:/);
    expect(fs.existsSync(runDir(jobId))).toBe(false);
    // outputs and stills are served from blobs
    expect(runner.output(projectId, jobId, 'still')).toMatchObject({ kind: 'image', ext: 'png' });
    expect(runner.still(projectId, jobId, 'still', 2).png.subarray(1, 4).toString()).toBe('PNG');
    expect(() => runner.output(projectId, jobId, 'nope')).toThrow(/no output/);
    // the result waits pinned (storage.ts jobPins) until applied or dismissed
    const raw = store.db.prepare('SELECT type, status, output, error, updated_at FROM jobs WHERE id = ?').get(jobId) as Parameters<typeof jobPins>[0];
    expect(jobPins(raw, Date.now())).toBe(true);
    // apply builds each media output's asset with its engine record (the op body is W2's): both schemas take them
    const args = runner.jobs.applyArgs(row, owner.actor, { then: { library: true } });
    expect(args.primary).toBe('still');
    expect(args.assets).toHaveLength(2);
    for (const a of args.assets) {
      expect(AssetSchema.omit({ id: true }).safeParse(a).success).toBe(true);
      const rec = EngineRecordSchema.parse((a as { provenance: { engine: unknown } }).provenance.engine);
      expect(rec).toMatchObject({ engine: 'test.stand-in', mode: 'script', engineSha256: null, jobId, logSha256: row.output.logSha256, warnings: ['engine_extra_files'] });
      expect(rec.inputs.notes).toMatchObject({ textSha256: row.input.inputs.notes.textSha256 });
      expect(rec.scriptSha256).toBe(row.input.scriptSha256);
    }
    runner.dismiss(projectId, jobId, owner.actor);
    const after = store.db.prepare('SELECT type, status, output, error, updated_at FROM jobs WHERE id = ?').get(jobId) as Parameters<typeof jobPins>[0];
    expect(jobPins(after, Date.now())).toBe(false);
  }, 60_000);

  it('a non-zero exit fails engine_exit with the last lines of the log; a missing output fails engine_output_missing', async () => {
    const a = await runner.start(owner, projectId, standIn([{ print: 'about to fail', stream: 'err' }, { exit: 3 }], [{ name: 'x', kind: 'image', ext: 'png' }]), { warnings: [] });
    const r = (await finish(a.jobId)).report;
    expect(r.status).toBe('failed');
    expect(r.failure).toMatchObject({ why: 'engine_exit', message: 'the engine stopped with exit code 3' });
    expect(r.failure!.logTail!.some((l) => l === '[err] about to fail')).toBe(true);
    expect(r.logSha256).toMatch(/^sha256:/);
    expect(store.getJob(a.jobId).error.code).toBe('engine_exit');
    const b = await runner.start(owner, projectId, standIn([{ print: 'wrote nothing' }], [{ name: 'x', kind: 'image', ext: 'png' }]), { warnings: [] });
    expect((await finish(b.jobId)).report.failure).toMatchObject({ why: 'engine_output_missing' });
    // a failed row names only its log (storage.ts keeps it 7 days)
    expect(Object.keys(store.getJob(b.jobId).output).sort()).toEqual(['logSha256', 'pid', 'seconds', 'waitedSeconds', 'warnings']);
    expect(fs.existsSync(runDir(b.jobId))).toBe(false);
  }, 60_000);

  it('the time limit kills the whole tree (a grandchild included) and fails engine_timeout', async () => {
    const { jobId } = await runner.start(owner, projectId, standIn([{ grandchild: 60 }, { sleep: 60 }], [{ name: 'x', kind: 'image', ext: 'png' }], { seconds: 5 }), { warnings: [] });
    const r = (await finish(jobId)).report;
    expect(r.failure).toMatchObject({ why: 'engine_timeout', message: 'the engine ran longer than 5 seconds and was stopped' });
    const grand = Number(/GRANDCHILD (\d+)/.exec(logOf(jobId))![1]);
    let alive = true;
    for (let i = 0; i < 50 && alive; i++) { try { process.kill(grand, 0); await new Promise((res) => setTimeout(res, 50)); } catch { alive = false; } }
    expect(alive).toBe(false);
    expect(fs.existsSync(runDir(jobId))).toBe(false);
  }, 60_000);

  it('cancel kills the tree, removes the folder, keeps the log, and ends canceled', async () => {
    const { jobId } = await runner.start(owner, projectId, standIn([{ print: 'started' }, { sleep: 60 }], [{ name: 'x', kind: 'image', ext: 'png' }]), { warnings: [] });
    for (let i = 0; i < 200 && store.getJob(jobId).stage !== 'running'; i++) await new Promise((res) => setTimeout(res, 25));
    await new Promise((res) => setTimeout(res, 300));
    expect(runner.cancel(jobId, owner.actor)).toMatchObject({ status: 'cancel-requested', outcome: 'interrupt-requested' });
    const { row, report } = await finish(jobId);
    expect(row.status).toBe('canceled');
    expect(report.failure).toMatchObject({ why: 'engine_canceled' });
    expect(report.logSha256).toMatch(/^sha256:/);
    expect(logOf(jobId)).toContain('[out] started');
    expect(fs.existsSync(runDir(jobId))).toBe(false);
    expect(runner.cancel(jobId, owner.actor).outcome).toBe('already-finished');
  }, 60_000);
});

describe('engine.run with this machine\'s FFmpeg', () => {
  it('argv mode: placeholders substituted, -progress added, the output checked; sameLengthAs an input', async () => {
    const { jobId } = await runner.start(owner, projectId, { engine: 'ffmpeg', mode: 'argv', name: 'denoise',
      args: ['-i', '{in:src}', '-vf', 'hqdn3d,scale={w}:{h}', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '{out:clean}'],
      inputs: { src: { assetId: clipId } }, outputs: [{ name: 'clean', kind: 'video', ext: 'mp4', expect: { frames: 10, sameLengthAs: 'src' } }] }, { warnings: [] });
    const { row, report } = await finish(jobId);
    expect(report.failure).toBeUndefined();
    expect(report.outputs![0]).toMatchObject({ name: 'clean', kind: 'video' });
    expect(report.outputs![0]!.meta).toMatchObject({ ext: 'mp4', checks: { decodedFrames: 10 } });
    const log = logOf(jobId);
    expect(log).toContain('"-hide_banner","-nostdin","-progress","progress.txt","-i","in/src.mp4","-vf","hqdn3d,scale=64:48"');
    expect(log).toMatch(/\[log\] digest sha256:[0-9a-f]{64}/);
    const args = runner.jobs.applyArgs(row, owner.actor, { then: { replaceAssetId: clipId } });
    expect(args.replaceAssetId).toBe(clipId);
    const rec = EngineRecordSchema.parse((args.assets[0] as { provenance: { engine: unknown } }).provenance.engine);
    expect(rec).toMatchObject({ engine: 'ffmpeg', mode: 'argv', argsSha256: row.input.argsSha256, argCount: 10, inputs: { src: { assetId: clipId } } });
    expect(rec.engineSha256).toMatch(/^sha256:/);
    expect(JSON.parse(fs.readFileSync(store.blobPath(rec.argsSha256!), 'utf8'))[1]).toBe('{in:src}'); // the template BEFORE substitution (C8)
  }, 60_000);

  it('graph mode: media input k is [k:a], the pad [wave] mapped to a transparent VP9 output, graphInputs recorded', async () => {
    const { jobId } = await runner.start(owner, projectId, { engine: 'ffmpeg', mode: 'graph', name: 'waveform',
      script: '[0:a]showwaves=s=64x48:r=10:mode=line:colors=white,format=yuva420p[wave]',
      inputs: { song: { assetId: songId }, face: { font: 'Heebo' } }, outputs: [{ name: 'wave', kind: 'video', ext: 'webm', expect: { alpha: true } }] }, { warnings: [] });
    const { row, report } = await finish(jobId);
    expect(report.failure).toBeUndefined();
    expect(row.output.graphInputs).toEqual(['song']);
    expect(row.output.recordInputs.face.files.map((f: { file: string }) => f.file)).toContain('heebo-hebrew-400-normal.woff2');
    expect(logOf(jobId)).toContain('"-filter_complex_script","script.txt","-map","[wave]","-c:v","libvpx-vp9","-pix_fmt","yuva420p"');
    expect(report.outputs![0]!.meta).toMatchObject({ checks: { alpha: true } });
  }, 60_000);

  it('a run folder whose rename into the store fails with EXDEV still stores every output (copy while hashing)', async () => {
    let exdev = 0;
    const r2 = createEngineRunner({ store, lane: new FifoComputeLane(), cfg: { dataDir: store.dataDir, enginesTest: true, ytDlpPath: null, toolsPython: null, enginesExtraEnv: [] },
      rename: () => { exdev++; throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' }); } });
    const { jobId } = await r2.start(owner, projectId, standIn([{ png: 'out/p.png' }], [{ name: 'p', kind: 'image', ext: 'png' }]), { warnings: [] });
    await r2.jobs.idle();
    const rep = r2.report(projectId, jobId);
    expect(rep.failure).toBeUndefined();
    expect(exdev).toBe(1);
    expect(fs.existsSync(store.blobPath(rep.outputs![0]!.sha256))).toBe(true);
    await r2.stop();
  }, 60_000);
});

describe('restart recovery (C5)', () => {
  it.runIf(process.platform === 'linux')('a run cut off by a restart fails engine_restarted, never runs again; its group is killed only when the start time matches', async () => {
    const live = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
    const other = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
    const mk = (pid: number, startTime: string) => {
      const j = store.createJob(projectId, ENGINE_JOB_TYPE, owner.actor, { engine: 'test.stand-in', mode: 'script', name: 'cut off', seconds: 60, inputs: {}, outputs: [{ name: 'x', kind: 'image', ext: 'png' }], submittedKind: 'user', warnings: [] });
      store.updateJob(j.id, { status: 'running', stage: 'running', output: { pid: { pid, startTime, platform: 'linux' } } });
      fs.mkdirSync(path.join(runDir(j.id), 'out'), { recursive: true });
      fs.writeFileSync(path.join(runDir(j.id), 'log.txt'), '[out] before the crash\n');
      return j.id;
    };
    const a = mk(live.pid!, procStartTimeSync(live.pid!)!);
    const b = mk(other.pid!, String(Number(procStartTimeSync(other.pid!)!) + 7)); // the pid was "reused": another start time
    expect(await runner.recover()).toBe(2);
    for (const id of [a, b]) {
      const r = runner.report(projectId, id);
      expect(r.status).toBe('failed');
      expect(r.failure!.why).toBe('engine_restarted');
      expect(fs.existsSync(runDir(id))).toBe(false);
      expect(logOf(id)).toContain('[out] before the crash');
    }
    expect(store.getJob(a).output.recovery).toBe('killed');
    expect(store.getJob(b).output.recovery).toBe('other-process');
    await new Promise((res) => setTimeout(res, 200));
    expect(live.exitCode !== null || live.signalCode !== null).toBe(true);
    expect(() => process.kill(other.pid!, 0)).not.toThrow();
    process.kill(other.pid!, 'SIGKILL');
    await runner.jobs.idle();
    expect(store.getJob(a).status).toBe('failed'); // never run again
  }, 30_000);
});

describe('link import (yt-dlp with the fixed command; LABELLED stand-ins for yt-dlp and the importer)', () => {
  it('runs YTDLP_ARGV with the limit and the absolute ffmpeg, then hands the file and its info JSON to the importer inside the job', async () => {
    linkMax = 50_000_000;
    const { jobId } = await runner.startLink(owner, projectId, { url: 'https://video.example/watch?v=1', name: 'a clip' });
    const { row, report } = await finish(jobId);
    expect(report.failure).toBeUndefined();
    expect(row.output.appliedAssetIds).toEqual({ media: 'asset_from_link' });
    const call = linkCalls.at(-1)!;
    expect(call).toMatchObject({ projectId, actor: owner.actor, jobId, url: 'https://video.example/watch?v=1', toolVersion: '2026.11.23', name: 'a clip' });
    expect(call.file.endsWith(path.join('out', 'media.mp4'))).toBe(true);
    expect(call.info).toMatchObject({ extractor: 'stand-in' });
    const argv = JSON.parse(/\[out\] \[stand-in\] argv (.*)/.exec(logOf(jobId))![1]!) as string[];
    expect(argv.slice(argv.indexOf('--max-filesize'), argv.indexOf('--max-filesize') + 2)).toEqual(['--max-filesize', '50000000']);
    expect(path.isAbsolute(argv[argv.indexOf('--ffmpeg-location') + 1]!)).toBe(true);
    expect(argv.slice(-2)).toEqual(['--', 'https://video.example/watch?v=1']);
    expect(argv).toContain('--no-exec');
    expect(fs.existsSync(runDir(jobId))).toBe(false);
  }, 60_000);
  it('lets go of the compute lane before the import: an imported file that needs converting takes the lane itself (no deadlock)', async () => {
    linkMax = 50_000_000; importerTakesLane = true;
    try {
      const { jobId } = await runner.startLink(owner, projectId, { url: 'https://video.example/watch?v=2' });
      const { report } = await finish(jobId);
      expect(report.failure).toBeUndefined();
      expect(report.status).toBe('succeeded');
    } finally { importerTakesLane = false; }
  }, 60_000);
  it('kills the tree when out/ passes the download limit: engine_link_too_large', async () => {
    linkMax = 200_000;
    const { jobId } = await runner.startLink(owner, projectId, { url: 'https://video.example/grow' });
    const r = (await finish(jobId)).report;
    expect(r.failure).toMatchObject({ why: 'engine_link_too_large' });
    expect(fs.existsSync(runDir(jobId))).toBe(false);
  }, 60_000);
});
