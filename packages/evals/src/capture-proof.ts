/**
 * proof:capture — «הקלטה» end to end (wave 8 capture; builder W3). The twelve checks the lead kept (decisions 2026-12-02; plan §5 as corrected
 * by verify C7 and C9; checks 8, 9, 12, 13 and 14 cut or moved to unit tests). Runs against the REAL server (startServer({ port: 0, … }),
 * recordingsTest.idleMs 3000 — labelled proof-only) and the BUILT editor in headless Chromium launched with --use-fake-ui-for-media-stream
 * --use-fake-device-for-media-stream --auto-select-desktop-capture-source=Entire\ screen. Fixtures are made at proof time and deleted after
 * (a VFR testsrc2 WebM with flash frames at known source times; in the page a STAND-IN screen — a canvas captureStream flashing white — and a
 * STAND-IN microphone clicking on the same schedule, a solid-colour camera: all labelled in the rows that use them). Check 1 runs the unit
 * suites; 2 posts the fixture through the real recording routes (server only); 3, 4, 5, 6, 7, 10, 11, 15, 16, 17 are in
 * capture-proof.ui.ts. One sample per check; nothing is called good or in sync; stated latency is never gated (no voice-over latency check
 * exists: the measurement is cut). Needs `pnpm build`. States: pass; partial (a part could not run here: never a pass); blocked (could not
 * run here, with the reason; exit 2); fail. Until the runtime, the op body, the engines and the interface are built it prints every check as
 * todo and exits 2. Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/capture-proof.json.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { CAPTURE_OPS_BUILT, CAPTURE_PLACE_BUILT } from '@pulseframe/core';
import { RECORDINGS_RUNTIME_BUILT } from '../../../apps/server/src/recordings/runtime.ts';
import { CAPTURE_ENGINE_BUILT } from '../../../apps/web/src/editor/capture/capture.contract.ts';
import { CAPTURE_UI_BUILT } from '../../../apps/web/src/editor/capture/capture.built.ts';

export const CAPTURE_PROOF_CHECKS = [
  '1 the unit suites pass: capturePlace properties, place_recording (exact undo, every refusal and its wording), the recording routes (order, idempotent resend by sha256, part_busy, cap finishes and keeps, 507 keeps, discard deletes, idle limit, restart continues, adopt without a copy), the import recording branch (conform-rec-1, camera rate, need estimate, gridFit), the uploader with fakes (backlog warn/stop, retry order), the story engine endOnHidden/onBlock',
  '2 the ffmpeg VFR fixture imported with recording.rate 30/1 gives exactly round(4·30) frames and each flash on the frame the fps rule predicts; the control without the branch is NOT forced (the branch is what does it)',
  '3 fake camera 4 s take: the asset exists, conform.reasons has variable-frame-rate, the recipe is conform-rec-1, the rate is the nearest standard to the camera\'s measured rate (not the panel\'s), duration within ±0.5 s of the proof\'s wall time (reported), gridFit recorded in the import job output',
  '4 real getDisplayMedia under the flags: a screen take arrives with surface recorded; the record\'s mime is what the recorder reported (x-matroska accepted)',
  '5 sync (C9): stand-in screen + stand-in mic with the SCREEN recorder (the one carrying the flash) started 700 ms late on purpose; after place_recording the flash frame vs the click sample within ±67 ms (±2 frames at 30 fps); the control with startOffsetUs zeroed fails by ≈700 ms',
  '6 chunks survive a crash: the page closed without stop 6 s into a take; after the proof idle limit the asset exists with interrupted: true and duration ≥ 6 − 2 − 1 s',
  '7 a server restart mid-take (C7): the server process stopped and started while the page keeps recording; later parts are accepted and the take finishes COMPLETE (not interrupted), imported once',
  '10 refusal: getUserMedia overridden to throw NotAllowedError → the denied text is shown, no recording job row exists, no track is open',
  '11 release: after stop, discard and dialog close, every screen, camera and mic track has readyState ended (screen, camera, mic, voice-over)',
  '15 picture-in-picture: the render_frame still has the camera colour inside the layout window and the screen colour outside; the camera lane is directly above the screen lane; the paused preview equals render_frame (ADR-0005 parity helper)',
  '16 one Ctrl+Z removes every placed clip and the new lanes; the assets remain',
  '17 keyboard path: palette → «הקלטה…» → arrows → Enter starts → Esc during the countdown cancels with every track released; no pointer',
] as const;

export type CaptureProofStatus = 'pass' | 'partial' | 'blocked' | 'fail';
interface Row { id: string; status: CaptureProofStatus; sample: string }
const ROOT = path.resolve(import.meta.dirname, '../../..');

/** Check 1: the unit suites of the track pass (their own count is the sample). */
function check1(): Row {
  const dirs = ['packages/core/src/capture', 'apps/server/src/recordings', 'apps/server/src/importQueue', 'apps/web/src/editor/capture', 'apps/web/src/editor/story', 'packages/evals/src/capture-'];
  const r = spawnSync('pnpm', ['vitest', 'run', ...dirs], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' } });
  const out = `${r.stdout}\n${r.stderr}`;
  const tests = /Tests\s+(.*)/.exec(out)?.[1]?.trim() ?? 'no count', files = /Test Files\s+(.*)/.exec(out)?.[1]?.trim() ?? 'no count';
  const todo = /(\d+) todo/.exec(out)?.[1];
  return { id: '1', status: r.status === 0 && !todo ? 'pass' : 'fail', sample: r.status === 0 ? `files: ${files}; tests: ${tests}${todo ? ` — ${todo} are still todo` : ''}` : `vitest exited ${r.status}: ${out.split('\n').filter((l) => /FAIL|Error|✗|×/.test(l)).slice(0, 4).join(' | ').slice(0, 400)}` };
}

// ---------------------------------------------------------------------------------------------------------- check 2 (server only)
function ffmpeg(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => { const c = spawn('ffmpeg', ['-v', 'error', '-y', ...args]); const out: Buffer[] = []; let err = ''; c.stdout.on('data', (d: Buffer) => out.push(d)); c.stderr.on('data', (d: Buffer) => { err += d; }); c.on('error', reject); c.on('close', (k) => (k === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${k}: ${err.slice(-200)}`)))); });
}
/** A 4 s, 30 fps (nominal) VP8 WebM with irregular timestamps (±8 ms around the 30 fps grid: less than half a frame) and white frames at 1.0 s and 2.5 s. */
async function vfrFixture(file: string, bitrate: string): Promise<void> {
  await ffmpeg(['-f', 'lavfi', '-i', 'color=black:size=320x180:rate=30:duration=4', '-vf', "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,1.0,1.1)+between(t,2.5,2.6)',setpts='(N/30+0.008*sin(N*1.7))/TB'", '-c:v', 'libvpx', '-b:v', bitrate, '-an', '-fps_mode', 'passthrough', file]);
}
async function brightRuns(file: string): Promise<{ frames: number; starts: number[] }> {
  const raw = await ffmpeg(['-i', file, '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const starts: number[] = [];
  let prev = false; const frames = Math.floor(raw.length / 256);
  for (let i = 0; i < frames; i++) { let s = 0; for (let k = 0; k < 256; k++) s += raw[i * 256 + k]!; const b = s / 256 > 128; if (b && !prev) starts.push(i); prev = b; }
  return { frames, starts };
}
async function check2(): Promise<Row> {
  const { startServer } = await import('@pulseframe/server');
  const art = fs.mkdtempSync(path.join(os.tmpdir(), `pf-capture-srv-${process.pid}-`));
  const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(art, 'data'), backupDir: null, libraryDir: null }, { recordingsTest: { idleMs: 3000 } });
  const H = { authorization: `Bearer ${server.auth.tokens.agent}` };
  try {
    const pid = ((await (await fetch(`${server.url}/api/v1/projects`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'cap-2', width: 640, height: 360, frameRate: { num: 30, den: 1 } }) })).json()) as { project: { id: string } }).project.id;
    const forced = path.join(art, 'vfr-recorded.webm'), control = path.join(art, 'vfr-control.webm');
    await vfrFixture(forced, '300k'); await vfrFixture(control, '330k'); // other bytes: the control must not be deduplicated onto the first
    // through the recording routes: kind screen, rate 30/1
    const bytes = fs.readFileSync(forced), session = `rec_${crypto.randomBytes(8).toString('hex')}`;
    const post = async (u: string, init: RequestInit) => { const r = await fetch(`${server.url}/api/v1${u}`, init); const j = (await r.json().catch(() => ({}))) as Record<string, any>; if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${u} → ${r.status} ${j.error?.code ?? ''} ${j.error?.message ?? ''}`); return j; };
    const made = await post(`/projects/${pid}/recordings`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'screen', session, mime: 'video/webm', rate: { num: 30, den: 1 }, name: 'vfr-recorded.webm' }) });
    const parts = Math.ceil(bytes.length / 65536);
    for (let i = 0; i < parts; i++) await post(`/recordings/${made.recordingId}/parts/${i}`, { method: 'PUT', headers: { ...H, 'content-type': 'application/octet-stream' }, body: bytes.subarray(i * 65536, (i + 1) * 65536) });
    const fin = await post(`/recordings/${made.recordingId}/finish`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ parts, bytes: bytes.length, activeMs: 4000, startOffsetUs: 0, surface: 'monitor' }) });
    // the control: the same kind of file through the plain import route (no recording record, no force)
    const ctl = await post(`/projects/${pid}/imports`, { method: 'POST', headers: { ...H, 'content-type': 'application/octet-stream', 'x-filename': 'vfr-control.webm', 'x-pf-via': 'browser', 'x-pf-batch': 'proof' }, body: fs.readFileSync(control) });
    // the job row, not the card list: a ready card leaves the list after a few seconds, and the two imports are waited for one after the other
    const done = async (jobId: string) => { let last: Record<string, any> = {}; for (let i = 0; i < 300; i++) { last = (await post(`/jobs/${jobId}`, { headers: H })) as Record<string, any>; if (last.status === 'succeeded' && last.output?.assetId) return last.output.assetId as string; if (last.status === 'failed' || last.status === 'canceled') throw new Error(`import ${jobId} ${last.status}: ${JSON.stringify(last.error)}`); await new Promise((r) => setTimeout(r, 500)); } throw new Error(`import ${jobId} did not finish in 150 s: ${JSON.stringify(last).slice(0, 300)}`); };
    const [aForced, aControl] = [await done(fin.importJob.jobId), await done(ctl.job.jobId)];
    const doc = ((await post(`/projects/${pid}`, { headers: H })) as { project: { assets: Record<string, any> } }).project;
    const fetchAsset = async (id: string, name: string) => { const f = path.join(art, name); fs.writeFileSync(f, Buffer.from(await (await fetch(`${server.url}/api/v1/projects/${pid}/assets/${id}/content`, { headers: H })).arrayBuffer())); return f; };
    const got = await brightRuns(await fetchAsset(aForced, 'forced-out.mkv')), ctlGot = await brightRuns(await fetchAsset(aControl, 'control-out.mkv'));
    const why: string[] = [];
    const want = Math.round(4 * 30), flashes = [30, 75];
    if (got.frames !== want) why.push(`the recorded file has ${got.frames} frames, not ${want}`);
    if (JSON.stringify(got.starts) !== JSON.stringify(flashes)) why.push(`flashes start on frames ${got.starts}, the fps rule predicts ${flashes}`);
    const a = doc.assets[aForced], c = doc.assets[aControl];
    if (!a?.conform?.reasons?.includes('variable-frame-rate') || a.video.frameRate.num !== 30 || a.video.frameRate.den !== 1) why.push(`the recorded file's conform is ${JSON.stringify(a?.conform?.reasons)} at ${a?.video?.frameRate?.num}/${a?.video?.frameRate?.den}`);
    const controlForced = !!c?.conform?.reasons?.includes('variable-frame-rate') && c.video.frameRate.num === 30 && c.video.frameRate.den === 1;
    if (controlForced) why.push('the control (same kind of file, no recording branch) was ALSO forced to 30/1: the branch is not what does it');
    return { id: '2', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `recorded file: ${got.frames} frames at 30/1, flashes on frames ${got.starts.join(' and ')} as predicted; control (plain import): conform ${JSON.stringify(c?.conform?.reasons ?? null)}, rate ${c?.video?.frameRate?.num}/${c?.video?.frameRate?.den}, ${ctlGot.frames} frames (not forced to 30/1); one sample` };
  } finally { await server.close().catch(() => undefined); try { fs.rmSync(art, { recursive: true, force: true }); } catch { /* best effort */ } }
}

async function main(): Promise<void> {
  const built = CAPTURE_PLACE_BUILT && CAPTURE_OPS_BUILT && RECORDINGS_RUNTIME_BUILT && CAPTURE_ENGINE_BUILT && CAPTURE_UI_BUILT;
  if (!built) {
    for (const c of CAPTURE_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:capture — blocked: recording into the editor is not built in this build (place ${CAPTURE_PLACE_BUILT}, op ${CAPTURE_OPS_BUILT}, server ${RECORDINGS_RUNTIME_BUILT}, engines ${CAPTURE_ENGINE_BUILT}, interface ${CAPTURE_UI_BUILT}); ${CAPTURE_PROOF_CHECKS.length} checks named`);
    process.exit(2);
  }
  const t0 = Date.now(), rows: Row[] = [];
  const only = process.argv.includes('--ui') ? 'ui' : process.argv.includes('--server') ? 'server' : null;
  if (only !== 'ui') { rows.push(check1()); try { rows.push(await check2()); } catch (e) { rows.push({ id: '2', status: 'fail', sample: String((e as Error).message ?? e).slice(0, 500) }); } }
  if (only !== 'server') { const { runCaptureUiProof } = await import('./capture-proof.ui.ts'); rows.push(...(await runCaptureUiProof())); }
  const order = CAPTURE_PROOF_CHECKS.map((c) => c.split(' ')[0]!);
  for (const id of order) if (!rows.some((r) => r.id === id)) rows.push({ id, status: 'blocked', sample: only ? `not run (--${only})` : 'not run' });
  rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const r of rows) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.id.padEnd(3)} ${r.sample}`);
  const n = (st: CaptureProofStatus) => rows.filter((r) => r.status === st).length;
  const summary = `${n('pass')} pass, ${n('partial')} partial, ${n('blocked')} blocked, ${n('fail')} fail (of ${rows.length}); one sample each`;
  console.log(`\n${summary}`);
  if (!only) {
    const out = path.join(ROOT, 'docs/evidence/capture-proof.json');
    fs.writeFileSync(out, `${JSON.stringify({ proof: 'proof:capture', date: new Date().toISOString().slice(0, 10), seconds: Math.round((Date.now() - t0) / 1000), summary, machine: 'the build container: 4 shared CPUs, headless Chromium with the fake media device flags; STAND-IN screen/microphone/camera where a row says so; nobody here sees or hears anything; not Windows', rows }, null, 2)}\n`);
    console.log(`evidence: ${path.relative(process.cwd(), out)}`);
  }
  process.exitCode = n('fail') ? 1 : n('pass') === rows.length ? 0 : 2;
  setTimeout(() => process.exit(process.exitCode), 1000).unref();
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
