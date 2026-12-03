/**
 * Export stage bench (audit 2026-12-03, E1): where the time of a server export goes. One 1920x1080 project, one clip of a
 * 1920x1080 barcode fixture, a default export (MP4, quality high) of the clip, RUNS times. Prints per run: the page's stages
 * (draw, readback, upload), wall seconds, bytes, the plan's estimate, the machine load before and after, and the time the
 * same encoder arguments take for the same frames alone (decoded back from the export), so "upload" can be set against the
 * encoder's own speed. One run is one sample.   pnpm build && tsx packages/evals/src/export-stages-bench.ts [runs] [frames]
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import { generateBarcodeFixture } from '@pulseframe/fixtures';
import { startServer } from '@pulseframe/server';
import { singlePassArgs } from '../../../apps/server/src/export.ts';
import { settleImports } from './settle-understand.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const art = path.join(root, '.artifacts/export-stages-bench');
const RUNS = Number(process.argv[2] ?? 2), FRAMES = Number(process.argv[3] ?? 120);
const R = { num: 30, den: 1 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const load = () => os.loadavg().map((x) => x.toFixed(2)).join(' ');

/** The export's own frames, decoded to RGBA and piped into the export's encoder arguments: the encoder's speed alone. */
async function encoderAlone(file: string, wav: string): Promise<number> {
  const out = path.join(art, 'alone.mp4');
  const t0 = Date.now();
  const dec = spawn('ffmpeg', ['-hide_banner', '-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
  const enc = spawn('ffmpeg', singlePassArgs({ format: 'mp4-h264-aac', quality: 'high', width: 1920, height: 1080, frameRate: R, wav, outFile: out }));
  dec.stdout.pipe(enc.stdin);
  await new Promise((res) => enc.on('close', res));
  fs.rmSync(out, { force: true });
  return Date.now() - t0;
}

async function main() {
  fs.rmSync(art, { recursive: true, force: true });
  fs.mkdirSync(art, { recursive: true });
  const fixture = await generateBarcodeFixture({ out: path.join(art, 'fixture.mp4'), width: 1920, height: 1080, frames: FRAMES });
  const wav = path.join(art, 'silence.wav');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`, '-t', String(FRAMES / 30), wav]);
  const s = await startServer({ port: 0, dataDir: path.join(art, 'data') });
  const h = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
  const call = async (p: string, body?: unknown) => {
    const r = await fetch(`${s.url}/api/v1${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() } as { status: number; body: any };
  };
  try {
    const pid = (await call('/projects', { name: 'bench', width: 1920, height: 1080 })).body.project.id;
    const up: any = await (await fetch(`${s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...h, 'x-filename': 'fixture.mp4' }, body: fs.readFileSync(fixture.file) })).json();
    await settleImports({ origin: s.url, headers: h }, pid);
    await call(`/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: up.assetId, start: T.frameTime(0, R) } }] });
    const rows: unknown[] = [];
    for (let k = 0; k < RUNS; k++) {
      const before = load();
      const job = (await call(`/projects/${pid}/exports`, {})).body;
      let j: any;
      for (;;) { j = (await call(`/jobs/${job.jobId}`)).body; if (['succeeded', 'failed', 'canceled'].includes(j.status)) break; await sleep(200); }
      if (j.status !== 'succeeded') throw new Error(`run ${k + 1}: ${j.status} ${JSON.stringify(j.error)}`);
      const after = load();
      const file = path.join(art, 'out.mp4');
      fs.writeFileSync(file, Buffer.from(await (await fetch(`${s.url}/api/v1/jobs/${job.jobId}/output`, { headers: h })).arrayBuffer()));
      const loadAlone = load();
      const aloneMs = await encoderAlone(file, wav);
      const sha = execFileSync('sha256sum', [file], { encoding: 'utf8' }).split(' ')[0];
      fs.rmSync(file, { force: true });
      const row = { run: k + 1, frames: FRAMES, stageMs: j.output.renderStageMs, wallSeconds: j.output.wallSeconds, bytes: j.output.bytes, estimateBytes: j.output.estimate.bytes, estimateBasis: j.output.estimate.basis, encoderAloneMs: aloneMs, sha256: sha, loadBefore: before, loadAfter: after, loadAtEncoderAlone: loadAlone };
      console.log(JSON.stringify(row));
      rows.push(row);
    }
    fs.writeFileSync(path.join(art, 'rows.json'), JSON.stringify(rows, null, 2));
  } finally {
    await s.close();
    fs.rmSync(path.join(art, 'data'), { recursive: true, force: true });
    fs.rmSync(fixture.file, { force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
