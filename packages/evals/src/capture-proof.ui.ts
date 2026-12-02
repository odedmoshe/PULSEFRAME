/**
 * proof:capture — the browser part (wave 8 capture, builder W3): checks 3, 4, 5, 6, 7, 10, 11, 15, 16, 17 of capture-proof.ts. Imported by the
 * entry point; `runCaptureUiProof()` returns one row per check. NOT run by its builder while W1 (server) and W2 (engines) were still being
 * built (the lead's integration runs it, one browser at a time, after `pnpm build`).
 *
 * REAL: one server of this process (`startServer({ port: 0 })`, data in a temporary folder deleted at the end, `recordingsTest.idleMs` 3 s —
 * labelled proof-only), the BUILT editor, headless Chromium under Playwright with --use-fake-ui-for-media-stream
 * --use-fake-device-for-media-stream --auto-select-desktop-capture-source=Entire screen, every key a keyboard event.
 * STAND-IN (said in the row): a screen that flashes white on a schedule and a microphone that clicks on the same schedule (checks 5, 15; the
 * flags give a fake device that cannot carry a mark), a solid-colour camera (check 15); the REAL recorders, routes, import, conform and
 * place_recording act on them. INSTRUMENT (not a stand-in): a wrapper that lists every track and every recorder's reported mime.
 * Server restart (check 7): `server.close()` then `startServer` on the same data folder and the same port, in this process.
 * Tolerance of check 5: ±67 ms (two frames at 30 fps; ±33 ms at 60). One sample per check. Nobody here can see or hear: every row is a
 * measurement (pixels, samples, counts, times); nothing is called good or in sync.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { startServer, type RunningServer } from '@pulseframe/server';
import type { Asset, ProjectDocument } from '@pulseframe/core';
import { CAPTURE_TESTIDS as TID } from '../../../apps/web/src/editor/capture/capture.testids.ts';

export type CaptureStatus = 'pass' | 'partial' | 'blocked' | 'fail';
export interface CaptureRow { id: string; status: CaptureStatus; sample: string }
const sel = (id: string) => `[data-testid="${id}"]`;
const TOLERANCE_S = 0.067;
const DELAY_MS = 700;

// ------------------------------------------------------------------------------------------------------------ page scripts
/** INSTRUMENT: every track a capture API hands out, every recorder's reported mime, the stream a recorder records. Changes nothing. */
const INSTRUMENT = `(() => {
  const tracks = []; window.__pfTracks = tracks; window.__pfMimes = [];
  window.__pfTrack = (s, via) => { s.getTracks().forEach((t) => tracks.push({ kind: t.kind, via, t })); return s; };
  const md = navigator.mediaDevices;
  for (const k of ['getUserMedia', 'getDisplayMedia']) { const o = md[k].bind(md); md[k] = async (c) => window.__pfTrack(await o(c), k); }
  const MR = window.MediaRecorder;
  window.MediaRecorder = class extends MR { constructor(s, o) { super(s, o); this.__stream = s; window.__pfMimes.push(this.mimeType); this.addEventListener('start', (e) => { (window.__pfStarts ??= []).push({ kind: s.getVideoTracks().length ? 'video' : 'audio', event: e.timeStamp, now: performance.now() }); }); } };
  const AC = window.AudioContext; window.__pfContexts = [];
  window.AudioContext = class extends AC { constructor(o) { super(o); window.__pfContexts.push(this); } };
  // STAGE INSTRUMENT (check 5; reported, never gated): where a loud mark (|sample| > 16000) shows up on its way to the voice file.
  // __pfLoud(list, block, sr): every loud run in a worklet block (frame of its first loud sample, its context ms, arrival on the page clock).
  window.__pfLoud = (list, d, sr, tag) => {
    if (!d || !(d.samples instanceof Int16Array)) return;
    const st = (list.blocks ??= { n: 0, samples: 0, firstFrame: null, firstAt: null, frames: [] }); st.n++; st.samples += d.samples.length;
    if (st.firstFrame === null && typeof d.frame === 'number') { st.firstFrame = d.frame; st.firstAt = Math.round(performance.now()); }
    if (st.frames.length < 400 && typeof d.frame === 'number') st.frames.push(d.frame); // to see a gap or overlap between blocks
    let last = -1e9;
    for (let i = 0; i < d.samples.length; i++) { const v = d.samples[i]; if ((v > 16000 || v < -16000) && i - last > sr * 0.3) { const f = typeof d.frame === 'number' ? d.frame + i : null; list.push({ tag, frame: f, ctxMs: f === null ? null : Math.round(f / sr * 1000), at: Math.round(performance.now()) }); } if (v > 16000 || v < -16000) last = i; }
  };
  // the engine's own worklet node (not the stand-in's taps): its blocks as the engine receives them
  const AWN = window.AudioWorkletNode; window.__pfWorklet = [];
  window.AudioWorkletNode = class extends AWN { constructor(c, n, o) { super(c, n, o); if (n === 'pf-recorder' && !c.__standIn) { this.port.addEventListener('message', (e) => window.__pfLoud(window.__pfWorklet, e.data, c.sampleRate, 'engine')); this.port.start(); } } };
  // the voice parts as the page PUT them (bytes of each sequence number; its loud sample indices within the part)
  const F = window.fetch, voiceIds = new Set(); window.__pfVoiceParts = {};
  window.fetch = async (u, init) => {
    const url = String((u && u.url) || u), r = await F(u, init);
    try {
      if (init && init.method === 'POST' && /\\/recordings$/.test(url) && typeof init.body === 'string' && JSON.parse(init.body).kind === 'voice' && r.ok) voiceIds.add((await r.clone().json()).recordingId);
      const m = /\\/recordings\\/([^/]+)\\/parts\\/(\\d+)/.exec(url);
      if (m && voiceIds.has(decodeURIComponent(m[1])) && init && init.body && r.ok) {
        const b = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : new Uint8Array(init.body.buffer ? init.body.buffer.slice(init.body.byteOffset, init.body.byteOffset + init.body.byteLength) : init.body);
        const s = new Int16Array(b.buffer, 0, b.byteLength >> 1), loud = []; let last = -1e9;
        for (let i = 0; i < s.length; i++) { if (s[i] > 16000 || s[i] < -16000) { if (i - last > 14400) loud.push(i); last = i; } }
        window.__pfVoiceParts[m[2]] = { bytes: b.byteLength, loud };
      }
    } catch (e) { window.__pfVoicePartsError = String(e); }
    return r;
  };
})();`;
/** STAND-IN (labelled in every row that uses it): a screen that flashes white, a microphone that clicks, a solid camera; the schedule is shared. */
const STAND_IN = `(() => {
  const S = window.__standIn = { events: [], delayMs: 0, screenSolid: null, cameraSolid: null, mic: true };
  let white = false;
  const mk = (color) => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360; const g = cv.getContext('2d'); const draw = () => { g.fillStyle = color(); g.fillRect(0, 0, 640, 360); requestAnimationFrame(draw); }; draw(); const s = cv.captureStream(30); s.getVideoTracks()[0].__standIn = true; return s; };
  const md = navigator.mediaDevices, realGum = md.getUserMedia.bind(md);
  md.getDisplayMedia = async () => window.__pfTrack(mk(() => S.screenSolid || (white ? '#ffffff' : '#000000')), 'getDisplayMedia(stand-in)');
  let ac = null, dest = null;
  const click = (to) => { const b = ac.createBuffer(1, Math.round(ac.sampleRate * 0.02), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (i % 2 ? 0.9 : -0.9); const n = ac.createBufferSource(); n.buffer = b; n.connect(to || dest); if (!to && S.tapNode) n.connect(S.tapNode); n.start(); };
  md.getUserMedia = async (c) => {
    if (c && c.video) { if (S.cameraSolid) return window.__pfTrack(mk(() => S.cameraSolid), 'getUserMedia(stand-in camera)'); return window.__pfTrack(await realGum(c), 'getUserMedia'); }
    ac = ac || new AudioContext(); ac.__standIn = true; await ac.resume();
    // A real microphone delivers samples from the moment it is opened. A bare MediaStreamDestination gets no input until the first click is
    // connected, so its track starts delivering exactly at the first click. Unfed, with the engine as the stream's only consumer, the first
    // click was in the stand-in's graph but missing from the engine's worklet blocks (2026-12-02, stage instrument run 1; two of three
    // earlier uninstrumented runs lost it from the file); fed, it reached every stage in 3 of 3 runs. So the stand-in microphone is fed a
    // silent constant from the moment it is opened (PF_CAPTURE_STANDIN_FEED=0 leaves it out, to see the old behaviour); the clicks add to it.
    // A click missing from the voice file still fails check 5 (two marks each are required).
    if (!dest) { dest = ac.createMediaStreamDestination(); if (S.feed !== false) { const z = ac.createConstantSource(); z.offset.value = 0; z.connect(dest); z.start(); } }
    if (S.stages && !S.tapped) {
      // STAGE INSTRUMENT (check 5 only; reported, never gated). Stage A: the stand-in's own graph — every click is also played into a
      // recorder worklet of the stand-in's context (fed a silent constant so it posts whole blocks); this never touches dest.
      // Stage B: the stand-in's stream as a SECOND, independent consumer hears it (a fresh context, MediaStreamSource → worklet).
      S.tapped = true; S.tapA = []; if (S.stages === 'with-second-consumer') S.tapB = [];
      try {
        await ac.audioWorklet.addModule('/pf-recorder.js');
        const opt = { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { blockSamples: 2048 } };
        S.tapNode = new AudioWorkletNode(ac, 'pf-recorder', opt); S.tapNode.port.onmessage = (e) => window.__pfLoud(S.tapA, e.data, ac.sampleRate, 'stand-in graph');
        const k = ac.createConstantSource(); k.offset.value = 0; k.connect(S.tapNode); k.start();
        if (S.stages === 'with-second-consumer') {
          const c3 = new AudioContext(); c3.__standIn = true; await c3.resume(); await c3.audioWorklet.addModule('/pf-recorder.js');
          const nb = new AudioWorkletNode(c3, 'pf-recorder', opt); nb.port.onmessage = (e) => window.__pfLoud(S.tapB, e.data, c3.sampleRate, 'second consumer');
          c3.createMediaStreamSource(dest.stream).connect(nb); S.c3 = c3;
        }
      } catch (e) { S.tapError = String(e); }
    }
    return window.__pfTrack(dest.stream, 'getUserMedia(stand-in microphone)');
  };
  // INSTRUMENT (reported, never gated): how long the stand-in microphone's kind of path takes — a click played into a destination of its context, heard
  // through a fresh AudioContext's MediaStreamSource (the way the engine's microphone context hears it), polled every 2 ms; median of 3
  S.loopbackMs = async () => {
    ac = ac || new AudioContext(); await ac.resume(); const probe = ac.createMediaStreamDestination(); // its own destination: these clicks never reach the take
    const c2 = new AudioContext(); await c2.resume(); const an = c2.createAnalyser(); an.fftSize = 256; c2.createMediaStreamSource(probe.stream).connect(an);
    const buf = new Float32Array(256), got = [];
    for (let k = 0; k < 3; k++) {
      await new Promise((r) => setTimeout(r, 300));
      const t0 = performance.now(); click(probe);
      const t = await new Promise((r) => { const id = setInterval(() => { an.getFloatTimeDomainData(buf); if (buf.some((x) => Math.abs(x) > 0.5)) { clearInterval(id); r(performance.now()); } else if (performance.now() - t0 > 2000) { clearInterval(id); r(NaN); } }, 2); });
      got.push(t - t0);
    }
    await c2.close();
    return got.sort((a, b) => a - b)[1];
  };
  S.arm = (n, gap) => { for (let k = 0; k < n; k++) setTimeout(() => { white = true; if (ac && dest) click(); (S.clickLog = S.clickLog || []).push(ac && dest ? { t: Math.round(ac.currentTime * 1000), state: ac.state } : 'no context'); S.events.push(performance.now()); setTimeout(() => { white = false; }, 250); }, k * gap); };
  const start = MediaRecorder.prototype.start;
  MediaRecorder.prototype.start = function (...a) { const v = this.__stream && this.__stream.getVideoTracks()[0]; if (S.delayMs && v && v.__standIn && !S.cameraSolid) setTimeout(() => { S.realStart = performance.now(); start.apply(this, a); }, S.delayMs); else { S.callStart = performance.now(); start.apply(this, a); } };
})();`;
const DENY = `(() => { const md = navigator.mediaDevices; for (const k of ['getUserMedia', 'getDisplayMedia']) md[k] = async () => { throw new DOMException('denied by the proof', 'NotAllowedError'); }; })();`;

// ------------------------------------------------------------------------------------------------------------ the world
interface World { art: string; server: RunningServer; port: number; browser: Browser; dataDir: string }
const bearer = (w: World) => ({ authorization: `Bearer ${w.server.auth.tokens.agent}` });
async function newProject(w: World, name: string): Promise<string> {
  const r = await fetch(`${w.server.url}/api/v1/projects`, { method: 'POST', headers: { ...bearer(w), 'content-type': 'application/json' }, body: JSON.stringify({ name, width: 640, height: 360, frameRate: { num: 30, den: 1 } }) });
  return ((await r.json()) as { project: { id: string } }).project.id;
}
async function getDoc(w: World, pid: string): Promise<ProjectDocument> {
  return ((await (await fetch(`${w.server.url}/api/v1/projects/${pid}`, { headers: bearer(w) })).json()) as { project: ProjectDocument }).project;
}
const recordings = (d: ProjectDocument): Asset[] => Object.values(d.assets).filter((a) => a.provenance.upload?.recording);
const recordingJobs = (w: World): number => ((w.server.store as unknown as { db: { prepare(s: string): { get(): { c: number } } } }).db.prepare("SELECT COUNT(*) AS c FROM jobs WHERE type = 'recording'").get()).c;
/** What the page says while the proof waits (the after-stop line, the bar, a toast, the problem line): put in a timeout's message. */
let pageSays: (() => Promise<string>) | null = null;
async function waitFor<T>(what: string, f: () => Promise<T | null | false | undefined> | T | null | false | undefined, ms = 60000, every = 400): Promise<T> {
  const t0 = Date.now();
  for (;;) { const v = await f(); if (v) return v as T; if (Date.now() - t0 > ms) { const said = pageSays ? await pageSays().catch(() => '') : ''; throw new Error(`timed out after ${Math.round(ms / 1000)} s waiting for ${what}${said ? `; the page says: ${said}` : ''}`); } await new Promise((r) => setTimeout(r, every)); }
}
async function openEditor(w: World, pid: string, scripts: string[]): Promise<{ page: Page; ctx: BrowserContext }> {
  const ctx = await w.browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); localStorage.setItem('pf.theme', 'dark'); } catch { /* storage unavailable */ } });
  for (const s of scripts) await ctx.addInitScript(s);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
  pageSays = () => page.evaluate(() => ['.pf-cap-after', '[data-testid=capture-bar]', '[data-testid=capture-problem]', '[role=status]', '.toast, [data-testid^=toast]'].map((s) => Array.from(document.querySelectorAll(s)).map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean).join(' / ')).filter(Boolean).join(' | ').slice(0, 400));
  await page.goto(`${w.server.ownerUrl.replace(/:\d+/, `:${w.port}`)}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  return { page, ctx };
}
/** The open event, asked again until the dialog shows: the host ignores it until the document has loaded (the timecode shows earlier). */
const openDialog = async (p: Page, kind: 'record' | 'voice-over' = 'record') => {
  for (let i = 0; i < 40 && !(await p.locator(sel(TID.dialog)).count()); i++) { await p.evaluate((k) => globalThis.dispatchEvent(new CustomEvent('pf-capture-open', { detail: k })), kind); await p.waitForTimeout(250); }
  await p.locator(sel(TID.dialog)).waitFor({ timeout: 8000 });
};
const choose = async (p: Page, o: { mode: 'screen' | 'camera' | 'screen-camera'; mic?: boolean; sound?: boolean; countdown?: boolean }) => {
  await p.locator(sel(TID.mode(o.mode))).click();
  const sw = async (id: string, want: boolean) => { const el = p.locator(sel(id)); if ((await el.getAttribute('aria-checked')) !== String(want)) await el.click(); };
  await sw(TID.microphone, !!o.mic); await sw(TID.countdownSwitch, !!o.countdown);
  if (o.mode !== 'camera') await sw(TID.computerSound, !!o.sound);
};
const trackStates = (p: Page) => p.evaluate(() => ((window as unknown as { __pfTracks: { kind: string; via: string; t: MediaStreamTrack }[] }).__pfTracks ?? []).map((x) => `${x.via}:${x.kind}:${x.t.readyState}`));
const allEnded = async (p: Page): Promise<string | null> => { const s = await trackStates(p); const live = s.filter((x) => !x.endsWith(':ended')); return live.length ? `still live: ${live.join(', ')}` : s.length ? null : 'no track was ever opened'; };

// ------------------------------------------------------------------------------------------------------------ media measurement
function run(cmd: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => { const c = spawn(cmd, args); const out: Buffer[] = []; let err = ''; c.stdout.on('data', (d: Buffer) => out.push(d)); c.stderr.on('data', (d: Buffer) => { err += d; }); c.on('error', reject); c.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-200)}`)))); });
}
const content = async (w: World, pid: string, a: Asset): Promise<string> => {
  const r = await fetch(`${w.server.url}/api/v1/projects/${pid}/assets/${a.id}/content`, { headers: bearer(w) });
  const f = path.join(w.art, `${a.id}.${a.container.split(',')[0] === 'wav' ? 'wav' : 'bin'}`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return f;
};
/** Every mark onset (bright run start / loud sample run start) at least 0.5 s after the previous one, in seconds of its file. */
async function brightOnsets(file: string, rate: { num: number; den: number }): Promise<number[]> {
  const raw = await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const out: number[] = [];
  for (let i = 0; i + 256 <= raw.length; i += 256) { let s = 0; for (let k = 0; k < 256; k++) s += raw[i + k]!; const t = (i / 256) * rate.den / rate.num; if (s / 256 > 128 && (!out.length || t - out.at(-1)! > 0.5)) out.push(t); }
  return out;
}
function clickOnsets(file: string): number[] {
  const b = fs.readFileSync(file); let at = 12, rate = 48000, data = -1, len = 0;
  while (at + 8 <= b.length) { const id = b.toString('ascii', at, at + 4), n = b.readUInt32LE(at + 4); if (id === 'fmt ') rate = b.readUInt32LE(at + 12); if (id === 'data') { data = at + 8; len = Math.min(n, b.length - data); break; } at += 8 + n + (n & 1); }
  const out: number[] = [];
  if (data < 0) return out;
  for (let i = 0; i + 2 <= len; i += 2) { const t = i / 2 / rate; if (Math.abs(b.readInt16LE(data + i)) > 16000 && (!out.length || t - out.at(-1)! > 0.5)) out.push(t); }
  return out;
}
/** INSTRUMENT (reported, never gated): the WAV's peak |sample| (of 32767) within ±`half` s of each time, and its loud-run onsets at a lower bar. */
function wavAround(file: string, times: number[], half = 0.15): { seconds: number; peaks: number[]; onsetsAt4000: number[]; rate: number } {
  const b = fs.readFileSync(file); let at = 12, rate = 48000, data = -1, len = 0;
  while (at + 8 <= b.length) { const id = b.toString('ascii', at, at + 4), n = b.readUInt32LE(at + 4); if (id === 'fmt ') rate = b.readUInt32LE(at + 12); if (id === 'data') { data = at + 8; len = Math.min(n, b.length - data); break; } at += 8 + n + (n & 1); }
  if (data < 0) return { seconds: 0, peaks: [], onsetsAt4000: [], rate };
  const count = len >> 1, sample = (i: number) => b.readInt16LE(data + 2 * i);
  const peaks = times.map((t) => { let m = 0; for (let i = Math.max(0, Math.floor((t - half) * rate)); i < Math.min(count, Math.ceil((t + half) * rate)); i++) m = Math.max(m, Math.abs(sample(i))); return m; });
  const onsetsAt4000: number[] = [];
  for (let i = 0; i < count; i++) { const t = i / rate; if (Math.abs(sample(i)) > 4000 && (!onsetsAt4000.length || t - onsetsAt4000.at(-1)! > 0.5)) onsetsAt4000.push(Number(t.toFixed(3))); }
  return { seconds: count / rate, peaks, onsetsAt4000, rate };
}
type MediaClip = { start: { value: string; timescale: number }; sourceIn?: { value: string; timescale: number } };
const clipsOf = (d: ProjectDocument, assetId: string) => Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips.filter((c) => c.type === 'media' && c.assetId === assetId).map((c) => ({ clip: c as unknown as MediaClip, track: t }))));
const secs = (t: { value: string; timescale: number }) => Number(t.value) / t.timescale;

/** A camera take of `seconds` through the dialog; returns the asset it left. */
async function cameraTake(w: World, pid: string, scripts: string[], seconds: number, finish: 'stop' | 'close' | 'keep'): Promise<{ page: Page; ctx: BrowserContext; wallMs: number }> {
  const { page, ctx } = await openEditor(w, pid, scripts);
  await openDialog(page);
  await choose(page, { mode: 'camera', mic: false, countdown: false });
  await page.locator(sel(TID.start)).click();
  await page.locator(sel(TID.bar)).waitFor({ timeout: 20000 });
  const t0 = Date.now();
  await page.waitForTimeout(seconds * 1000);
  const wallMs = Date.now() - t0;
  if (finish === 'stop') await page.locator(sel(TID.stop)).click();
  return { page, ctx, wallMs };
}

// ------------------------------------------------------------------------------------------------------------ checks
async function check3(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-3');
  const { page, ctx, wallMs } = await cameraTake(w, pid, [INSTRUMENT], 4, 'stop');
  try {
    const a = await waitFor('the camera asset', async () => recordings(await getDoc(w, pid))[0], 90000);
    const rec = a.provenance.upload!.recording!;
    // the server's standard rates (ingest.ts STANDARD_RATES): the camera keeps the one nearest its measured rate (C2c)
    const fr = a.video?.frameRate, std = fr ? ([[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [50, 1], [60000, 1001], [60, 1]] as const).find(([n, d]) => fr.num === n && fr.den === d) : undefined;
    const dur = secs(a.duration);
    const why: string[] = [];
    if (!a.conform?.reasons.includes('variable-frame-rate')) why.push(`conform.reasons has ${JSON.stringify(a.conform?.reasons)}, not variable-frame-rate`);
    if (!a.conform?.method?.includes('conform-rec-1')) why.push(`conform.method is ${a.conform?.method}, not conform-rec-1`);
    if (!std) why.push(`the rate ${fr?.num}/${fr?.den} is not a standard constant rate`);
    if (Math.abs(dur - wallMs / 1000) > 0.5) why.push(`duration ${dur.toFixed(2)} s vs wall ${(wallMs / 1000).toFixed(2)} s differ by more than 0.5 s`);
    // the import job from the job table (a ready card leaves the list after a few seconds)
    const jobId = ((w.server.store as unknown as { db: { prepare(s: string): { all(): { id: string; output: string | null }[] } } }).db.prepare("SELECT id, output FROM jobs WHERE type = 'import'").all()).find((j) => { try { return JSON.parse(j.output ?? 'null')?.assetId === a.id; } catch { return false; } })?.id;
    const out = jobId ? ((await (await fetch(`${w.server.url}/api/v1/jobs/${jobId}`, { headers: bearer(w) })).json()) as { output?: { recordingConform?: { gridFit?: unknown } } }).output : undefined;
    const grid = out?.recordingConform?.gridFit;
    if (!jobId) why.push('no import job names this asset');
    else if (!out?.recordingConform) why.push('the import job output carries no gridFit reading');
    return { id: '3', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `camera ${rec.mime}, rate ${fr!.num}/${fr!.den}, duration ${dur.toFixed(2)} s for wall ${(wallMs / 1000).toFixed(2)} s, ${a.conform!.method}, gridFit ${String(grid)} (one sample; the fake camera is not a Windows camera)` };
  } finally { await ctx.close(); void page; }
}

async function check4(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-4');
  const { page, ctx } = await openEditor(w, pid, [INSTRUMENT]);
  try {
    await openDialog(page);
    await choose(page, { mode: 'screen', mic: false, countdown: false });
    await page.locator(sel(TID.start)).click();
    const up = await Promise.race([page.locator(sel(TID.bar)).waitFor({ timeout: 20000 }).then(() => 'bar'), page.locator(sel(TID.problem)).filter({ hasText: /./ }).waitFor({ timeout: 20000 }).then(() => 'problem')]);
    if (up === 'problem') return { id: '4', status: 'blocked', sample: `Chromium refused getDisplayMedia here: ${(await page.locator(sel(TID.problem)).innerText()).slice(0, 160)}; checks 5 and 15 run on the labelled stand-in` };
    await page.waitForTimeout(3000);
    await page.locator(sel(TID.stop)).click();
    const a = await waitFor('the screen asset', async () => recordings(await getDoc(w, pid))[0], 90000);
    const rec = a.provenance.upload!.recording!;
    const mimes = await page.evaluate(() => (window as unknown as { __pfMimes: string[] }).__pfMimes);
    const why: string[] = [];
    if (rec.kind !== 'screen') why.push(`kind ${rec.kind}`);
    if (!rec.surface) why.push('no surface recorded');
    if (!mimes.includes(rec.mime)) why.push(`the record's mime ${rec.mime} is not one a recorder reported (${mimes.join(' | ')})`);
    return { id: '4', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `screen take: surface ${rec.surface}, mime ${rec.mime} (recorders reported ${mimes.join(' | ')}), duration ${secs(a.duration).toFixed(2)} s, computerSound ${String(rec.computerSound)}` };
  } finally { await ctx.close(); }
}

/** Screen + microphone on the stand-ins, the screen recorder started DELAY_MS late on purpose. */
async function syncTake(w: World, delayMs: number): Promise<{ loopbackMs: number; pid: string; page: Page; ctx: BrowserContext; doc: ProjectDocument; screen: Asset; voice: Asset }> {
  const pid = await newProject(w, `cap-5-${delayMs}`);
  const { page, ctx } = await openEditor(w, pid, [INSTRUMENT, STAND_IN]);
  // the stage instrument (stand-in graph tap; with PF_CAPTURE_STAGES=2 also a second consumer of the stand-in's stream); PF_CAPTURE_STAGES=0 leaves it out
  const stages = process.env.PF_CAPTURE_STAGES === '0' ? null : process.env.PF_CAPTURE_STAGES === '2' ? 'with-second-consumer' : 'tap';
  const feed = process.env.PF_CAPTURE_STANDIN_FEED !== '0';
  await page.evaluate(([d, st, fd]) => { const S = (window as unknown as { __standIn: { delayMs: number; stages: unknown; feed: boolean } }).__standIn; S.delayMs = d as number; S.stages = st; S.feed = fd as boolean; }, [delayMs, stages, feed] as const);
  await openDialog(page);
  await choose(page, { mode: 'screen', mic: true, countdown: false });
  await page.locator(sel(TID.start)).click();
  await page.locator(sel(TID.bar)).waitFor({ timeout: 20000 });
  await page.waitForTimeout(delayMs + 1500); // both recorders running before the first mark
  const loopbackMs = await page.evaluate(() => (window as unknown as { __standIn: { loopbackMs(): Promise<number> } }).__standIn.loopbackMs()).catch(() => NaN);
  await page.waitForTimeout(300);
  await page.evaluate(() => (window as unknown as { __standIn: { arm(n: number, g: number): void } }).__standIn.arm(2, 1200));
  await page.waitForTimeout(3600);
  await page.locator(sel(TID.stop)).click();
  const doc = await waitFor('place_recording\'s clips', async () => { const d = await getDoc(w, pid); const r = recordings(d); return r.length >= 2 && r.every((a) => clipsOf(d, a.id).length) ? d : null; }, 120000);
  const rs = recordings(doc);
  return { loopbackMs, pid, page, ctx, doc, screen: rs.find((a) => a.provenance.upload!.recording!.kind === 'screen')!, voice: rs.find((a) => a.provenance.upload!.recording!.kind === 'voice')! };
}
/**
 * STAGE INSTRUMENT (check 5; reported, never gated): for each mark the proof made, whether a loud run (|sample| > 16000) is present at each
 * stage on the way to the voice file — A the stand-in's own graph (a tap in its context), B a second consumer of the stand-in's stream (only
 * with PF_CAPTURE_STAGES=2), W the engine's worklet blocks as the engine receives them (arrival on the page clock 0–400 ms after the mark),
 * U the voice parts as the page PUT them and F the served voice file (both within ±0.15 s of where the page clock puts the click).
 */
type Loud = { tag: string; frame: number | null; ctxMs: number | null; at: number };
type Blocks = { n: number; samples: number; firstFrame: number | null; firstAt: number | null; frames: number[] };
async function stageReport(page: Page, marks: number[], wantClick: number[], file: { peaks: number[]; rate: number }): Promise<string> {
  const g = await page.evaluate(() => {
    const w = window as unknown as { __standIn: { tapA?: Loud[] & { blocks?: Blocks }; tapB?: Loud[] & { blocks?: Blocks }; tapError?: string; stages?: unknown; clickLog?: { t: number }[] }; __pfWorklet?: Loud[] & { blocks?: Blocks }; __pfVoiceParts?: Record<string, { bytes: number; loud: number[] }>; __pfVoicePartsError?: string };
    const pack = (l?: Loud[] & { blocks?: Blocks }) => (l ? { loud: [...l], blocks: l.blocks ?? null } : null);
    return { feed: (w.__standIn as { feed?: boolean }).feed !== false, stages: w.__standIn.stages ?? null, tapError: w.__standIn.tapError ?? null, clickLog: w.__standIn.clickLog ?? [], A: pack(w.__standIn.tapA), B: pack(w.__standIn.tapB), W: pack(w.__pfWorklet), parts: w.__pfVoiceParts ?? {}, partsError: w.__pfVoicePartsError ?? null };
  }).catch((e) => ({ error: String(e) }));
  if ('error' in g) return `stages: not read (${g.error})`;
  // U: the parts in sequence order, each loud index made global
  const seqs = Object.keys(g.parts).map(Number).sort((a, b) => a - b);
  let base = 0; const upLoud: number[] = [];
  for (const q of seqs) { const p = g.parts[String(q)]!; for (const i of p.loud) upLoud.push((base + i) / file.rate); base += p.bytes >> 1; }
  const near = (xs: number[], x: number, lo: number, hi: number) => xs.some((y) => y - x >= lo && y - x <= hi);
  const rows = marks.map((m, k) => {
    const cl = g.clickLog[k] && typeof g.clickLog[k] === 'object' ? g.clickLog[k]!.t : null;
    const a = !g.A ? 'n/a' : cl === null ? '?' : near(g.A.loud.map((x) => x.ctxMs ?? -1e9), cl, -5, 100) ? 'yes' : 'NO';
    const b = !g.B ? 'n/a' : near(g.B.loud.map((x) => x.at), m, 0, 400) ? 'yes' : 'NO';
    const wk = !g.W ? 'n/a' : near(g.W.loud.map((x) => x.at), m, 0, 400) ? 'yes' : 'NO';
    const u = wantClick[k] === undefined ? '?' : near(upLoud, wantClick[k]!, -0.15, 0.15) ? 'yes' : 'NO';
    const f = file.peaks[k] === undefined ? '?' : file.peaks[k]! > 16000 ? 'yes' : 'NO';
    return `mark ${k + 1}: A ${a}, B ${b}, W ${wk}, U ${u}, F ${f}`;
  });
  const fmt = (x: { loud: Loud[]; blocks: Blocks | null } | null) => (x ? JSON.stringify({ loud: x.loud.map((l) => ({ ctxMs: l.ctxMs, at: l.at })), blocks: x.blocks ? { n: x.blocks.n, samples: x.blocks.samples, firstFrame: x.blocks.firstFrame, firstAt: x.blocks.firstAt, gaps: x.blocks.frames.slice(1).map((f, i) => ({ afterFrame: x.blocks!.frames[i]!, missing: f - x.blocks!.frames[i]! - 2048 })).filter((d) => d.missing !== 0).slice(0, 8) } : null }) : 'n/a');
  return `STAGES (instrument, mode ${String(g.stages)}, stand-in microphone ${g.feed ? 'fed a silent constant from the start' : 'NOT fed before the first click'}${g.tapError ? `, tap error ${g.tapError}` : ''}${g.partsError ? `, parts error ${g.partsError}` : ''}): ${rows.join('; ')}; marks on the page clock ${marks.map((m) => Math.round(m)).join(', ')} ms; A ${fmt(g.A)}; B ${fmt(g.B)}; W ${fmt(g.W)}; U ${seqs.length} parts, ${base} samples, loud at ${upLoud.map((x) => x.toFixed(3)).join(', ') || 'none'} s`;
}
async function check5(w: World): Promise<CaptureRow> {
  const t = await syncTake(w, DELAY_MS);
  try {
    const sc = clipsOf(t.doc, t.screen.id)[0]!.clip, vc = clipsOf(t.doc, t.voice.id)[0]!.clip;
    // the marks are paired by their order (the proof made 2, 1.2 s apart): a file where a mark is missing or extra is a failure, never
    // paired with the wrong mark
    const voiceFile = await content(w, t.pid, t.voice);
    const flashes = await brightOnsets(await content(w, t.pid, t.screen), t.screen.video!.frameRate), clicks = clickOnsets(voiceFile);
    // INSTRUMENT (reported, never gated): where each mark should sit in each file from the page's own clock — the mark's performance time
    // less the screen recorder's start event, and less the voice start the engine stated (start event − the screen's offset + the voice's)
    const pre = await t.page.evaluate(() => { const w = window as unknown as { __standIn: { events?: number[]; clickLog?: unknown[] }; __pfStarts?: { kind: string; event: number }[] }; return { marks: w.__standIn.events ?? [], clickLog: w.__standIn.clickLog ?? [], video: (w.__pfStarts ?? []).find((x) => x.kind === 'video')?.event ?? null }; }).catch(() => ({ marks: [] as number[], clickLog: [] as unknown[], video: null as number | null }));
    const offOf = (a: Asset) => a.provenance.upload!.recording!.startOffsetUs / 1e6;
    const voiceStartMs = pre.video === null ? null : pre.video - offOf(t.screen) * 1000 + offOf(t.voice) * 1000;
    const wantFlash = pre.video === null ? [] : pre.marks.map((m) => (m - pre.video!) / 1000), wantClick = voiceStartMs === null ? [] : pre.marks.map((m) => (m - voiceStartMs) / 1000);
    const around = wavAround(voiceFile, wantClick);
    const where = `page clock: marks expected at ${wantFlash.map((x) => x.toFixed(3)).join(', ')} s of the screen file and ${wantClick.map((x) => x.toFixed(3)).join(', ')} s of the voice file; voice file ${around.seconds.toFixed(3)} s, peak |sample| within ±0.15 s of each expected click ${around.peaks.join(', ')} (detector bar 16000), onsets over 4000 at ${around.onsetsAt4000.join(', ')} s; the stand-in's context at each click ${JSON.stringify(pre.clickLog)}`;
    const stagesLine = await stageReport(t.page, pre.marks, wantClick, around);
    if (flashes.length !== 2 || clicks.length !== 2) return { id: '5', status: 'fail', sample: `the marks were not found as made (2 each): flashes at ${flashes.map((x) => x.toFixed(3)).join(', ') || 'none'} s, clicks at ${clicks.map((x) => x.toFixed(3)).join(', ') || 'none'} s; ${stagesLine}; ${where}` };
    const flash = flashes[0]!, click = clicks[0]!;
    const at = (c: typeof sc, src: number) => secs(c.start) - secs(c.sourceIn ?? { value: '0', timescale: 1 }) + src;
    const placed = Math.abs(at(sc, flash) - at(vc, click));
    // the control: the same files placed with every startOffsetUs zeroed (both at the same timeline start, sourceIn 0)
    const zeroed = Math.abs((secs(sc.start) + flash) - (secs(sc.start) + click));
    const off = (a: Asset) => a.provenance.upload!.recording!.startOffsetUs / 1e6;
    // INSTRUMENT readings (not gated): when the delayed start() really ran, its start event, and each audio context's stated latencies
    const inst = await t.page.evaluate(() => { const w = window as unknown as { __standIn: { realStart?: number; callStart?: number; events?: number[] }; __pfStarts?: { kind: string; event: number }[]; __pfContexts?: AudioContext[] }; return { realStart: w.__standIn.realStart, callStart: w.__standIn.callStart, marks: w.__standIn.events, starts: w.__pfStarts, ctx: (w.__pfContexts ?? []).map((c) => ({ sr: c.sampleRate, out: c.outputLatency, base: c.baseLatency, state: c.state })) }; }).catch(() => null);
    const detail = `${stagesLine}; ${where}; instrument: the stand-in microphone's own path ≈ ${t.loopbackMs.toFixed(0)} ms (a click into its destination heard through a second context, median of 3; not corrected for, not gated); ${JSON.stringify(inst)}; flash at ${flash.toFixed(3)} s of the screen file, click at ${click.toFixed(3)} s of the voice file; recorded offsets screen ${off(t.screen).toFixed(3)} s, voice ${off(t.voice).toFixed(3)} s (the screen recorder was started ${DELAY_MS} ms late)`;
    if (zeroed < DELAY_MS / 1000 * 0.6) return { id: '5', status: 'fail', sample: `the control cannot fail: with offsets zeroed the error is only ${(zeroed * 1000).toFixed(0)} ms (the delay was ${DELAY_MS} ms); ${detail}` };
    return { id: '5', status: placed <= TOLERANCE_S ? 'pass' : 'fail', sample: `placed error ${(placed * 1000).toFixed(0)} ms (limit ±${TOLERANCE_S * 1000} ms); control with startOffsetUs zeroed: ${(zeroed * 1000).toFixed(0)} ms; ${detail}. STAND-IN screen and microphone; one sample` };
  } finally { await t.ctx.close(); }
}

async function check6(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-6');
  const { page, ctx } = await cameraTake(w, pid, [INSTRUMENT], 6, 'keep');
  await page.close({ runBeforeUnload: false }); // the tab dies without stop
  try {
    const a = await waitFor('the interrupted take (idle limit 3 s, proof-only)', async () => recordings(await getDoc(w, pid))[0], 90000);
    const rec = a.provenance.upload!.recording!, dur = secs(a.duration);
    const why: string[] = [];
    if (rec.interrupted !== true) why.push('the take is not marked interrupted');
    if (dur < 3) why.push(`duration ${dur.toFixed(2)} s is under 6 − 2 − 1 s`);
    return { id: '6', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `interrupted: ${String(rec.interrupted)}, kept ${dur.toFixed(2)} s of a 6 s take (limit ≥ 3 s); one sample` };
  } finally { await ctx.close(); }
}

async function check7(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-7');
  const { page, ctx } = await cameraTake(w, pid, [INSTRUMENT], 4, 'keep');
  try {
    await w.server.close();
    await page.waitForTimeout(2000);
    w.server = await startServer({ port: w.port, host: '127.0.0.1', dataDir: w.dataDir, backupDir: null, libraryDir: null }, { recordingsTest: { idleMs: 3000 } });
    // the owner's page session lives in the server's memory: after a restart the owner signs in again through the new launch link (a
    // second tab of the same browser, as the owner would); the recording tab's queue has held its parts meanwhile
    const again = await ctx.newPage();
    await again.goto(w.server.ownerUrl.replace(/:\d+/, `:${w.port}`));
    await again.getByTestId('timecode').waitFor({ timeout: 30000 });
    await again.close();
    await page.waitForTimeout(5000); // the page keeps recording; its queue retries and the later parts are accepted
    if (!(await page.locator(sel(TID.stop)).count())) return { id: '7', status: 'fail', sample: `the bar is gone after the restart; the page says: ${pageSays ? await pageSays().catch(() => '') : ''}; recording jobs: ${JSON.stringify((w.server.store as unknown as { db: { prepare(s: string): { all(): unknown[] } } }).db.prepare("SELECT status, stage, json_extract(input, '$.parts') AS parts, json_extract(input, '$.finish') AS fin FROM jobs WHERE type = 'recording'").all().slice(-2))}` };
    await page.locator(sel(TID.stop)).click();
    const a = await waitFor('the take after the restart', async () => recordings(await getDoc(w, pid))[0], 90000);
    await page.waitForTimeout(1500);
    const all = recordings(await getDoc(w, pid)), rec = a.provenance.upload!.recording!, dur = secs(a.duration);
    const why: string[] = [];
    if (rec.interrupted === true) why.push('the take is marked interrupted: the restart ended it');
    if (all.length !== 1) why.push(`${all.length} recording assets exist (imported ${all.length} times)`);
    if (dur < 4 + 2 + 5 - 3) why.push(`duration ${dur.toFixed(2)} s: parts after the restart are missing (the take ran about 11 s)`);
    return { id: '7', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `complete: not interrupted, ${dur.toFixed(2)} s of about 11 s, one asset; the server was closed and started again in this process on the same data folder and port (not a separate OS process); the owner signed in again through the new launch link in a second tab while the take ran (sessions are in memory)` };
  } finally { await ctx.close(); }
}

async function check10(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-10');
  const before = recordingJobs(w);
  const { page, ctx } = await openEditor(w, pid, [INSTRUMENT, DENY]);
  try {
    await openDialog(page);
    await choose(page, { mode: 'camera', mic: false, countdown: false });
    await page.locator(sel(TID.start)).click();
    const text = await waitFor('the denied sentence', async () => { const t = (await page.locator(sel(TID.problem)).innerText()).trim(); return t || null; }, 15000);
    const why: string[] = [];
    if (!text.includes('למצלמה')) why.push(`the sentence does not name the camera: «${text}»`);
    if (recordingJobs(w) !== before) why.push('a recording job row exists');
    const live = await allEnded(page);
    if (live && !live.startsWith('no track')) why.push(live);
    return { id: '10', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `denied (getUserMedia overridden to throw NotAllowedError): «${text}»; recording jobs ${recordingJobs(w)}; ${(await trackStates(page)).length} tracks opened` };
  } finally { await ctx.close(); }
}

async function check11(w: World): Promise<CaptureRow> {
  const rows: string[] = [], why: string[] = [];
  // a: stop (screen + camera + microphone, real flags); b: discard; c: the dialog closed with Esc while asking is covered by 17
  for (const way of ['stop', 'discard'] as const) {
    const pid = await newProject(w, `cap-11-${way}`);
    const { page, ctx } = await openEditor(w, pid, [INSTRUMENT]);
    try {
      await openDialog(page);
      await choose(page, { mode: 'screen-camera', mic: true, countdown: false });
      await page.locator(sel(TID.start)).click();
      await page.locator(sel(TID.bar)).waitFor({ timeout: 20000 });
      const n = (await trackStates(page)).length;
      await page.waitForTimeout(1500);
      await page.locator(sel(way === 'stop' ? TID.stop : TID.discard)).click();
      const left = await waitFor(`${way}: every track ended`, async () => ((await allEnded(page)) === null ? true : null), 20000, 300).then(() => null, async () => allEnded(page));
      rows.push(`${way}: ${n} tracks`);
      if (left) why.push(`${way}: ${left}`);
    } finally { await ctx.close(); }
  }
  // d: closing the dialog while it still asks
  { const pid = await newProject(w, 'cap-11-close'); const { page, ctx } = await openEditor(w, pid, [INSTRUMENT]);
    try { await openDialog(page); await choose(page, { mode: 'camera', mic: false, countdown: true }); await page.locator(sel(TID.start)).click(); await page.locator(sel(TID.countdown)).waitFor({ timeout: 20000 }); await page.keyboard.press('Escape');
      await page.locator(sel(TID.countdown)).waitFor({ state: 'detached', timeout: 8000 }); const left = await allEnded(page); rows.push('countdown cancelled'); if (left) why.push(`countdown cancel: ${left}`); } finally { await ctx.close(); } }
  // e: the voice-over (needs a film to play; reported partial when the page cannot start it here)
  let partial = '';
  { const pid = await newProject(w, 'cap-11-vo');
    // the voice-over plays the film: an empty project has nothing to play and the button is disabled with its reason (integrator), so the
    // project gets a 6 s title to play against
    await fetch(`${w.server.url}/api/v1/projects/${pid}/transactions`, { method: 'POST', headers: { ...bearer(w), 'content-type': 'application/json' }, body: JSON.stringify({ ops: [{ op: 'add_text', args: { text: 'קריינות', start: { value: '0', timescale: 1 }, duration: { value: '6', timescale: 1 } } }] }) });
    const { page, ctx } = await openEditor(w, pid, [INSTRUMENT]);
    try {
      const btn = page.locator(sel(TID.voiceOverButton));
      if (!(await btn.count())) partial = 'voice-over: no button'; else {
        await btn.click(); await page.locator(sel(TID.dialog)).waitFor({ timeout: 8000 });
        await page.locator(sel(TID.start)).click();
        const up = await Promise.race([page.locator(sel(TID.bar)).waitFor({ timeout: 15000 }).then(() => 'bar'), page.locator(sel(TID.problem)).filter({ hasText: /./ }).waitFor({ timeout: 15000 }).then(() => 'problem')]).catch(() => 'nothing');
        if (up === 'bar') { await page.waitForTimeout(1200); await page.locator(sel(TID.stop)).click(); const left = await waitFor('voice-over tracks ended', async () => ((await allEnded(page)) === null ? true : null), 20000, 300).then(() => null, async () => allEnded(page)); rows.push('voice-over stop'); if (left) why.push(`voice-over: ${left}`); }
        else partial = `voice-over did not start here (${up}): ${(await page.locator(sel(TID.problem)).innerText().catch(() => '')).slice(0, 120)}`;
      }
    } finally { await ctx.close(); } }
  if (why.length) return { id: '11', status: 'fail', sample: why.join('; ') };
  return { id: '11', status: partial ? 'partial' : 'pass', sample: `every track readyState ended after: ${rows.join(', ')}${partial ? `; NOT RUN: ${partial}` : ''}; one sample` };
}

async function check15and16(w: World): Promise<[CaptureRow, CaptureRow]> {
  const pid = await newProject(w, 'cap-15');
  const { page, ctx } = await openEditor(w, pid, [INSTRUMENT, STAND_IN]);
  try {
    await page.evaluate(() => { const S = (window as unknown as { __standIn: { screenSolid: string; cameraSolid: string } }).__standIn; S.screenSolid = '#ff0000'; S.cameraSolid = '#0000ff'; });
    const before = await getDoc(w, pid), tracksBefore = Object.values(before.sequences).flatMap((s) => s.tracks).length;
    await openDialog(page);
    await choose(page, { mode: 'screen-camera', mic: false, countdown: false });
    await page.locator(sel(TID.start)).click();
    await page.locator(sel(TID.bar)).waitFor({ timeout: 20000 });
    await page.waitForTimeout(3000);
    await page.locator(sel(TID.stop)).click();
    const doc = await waitFor('place_recording\'s clips', async () => { const d = await getDoc(w, pid); const r = recordings(d); return r.length >= 2 && r.every((a) => clipsOf(d, a.id).length) ? d : null; }, 120000);
    const seq = doc.sequences[doc.mainSequenceId]!;
    const screen = recordings(doc).find((a) => a.provenance.upload!.recording!.kind === 'screen')!, cam = recordings(doc).find((a) => a.provenance.upload!.recording!.kind === 'camera')!;
    const idx = (a: Asset) => seq.tracks.findIndex((t) => t.clips.some((c) => c.type === 'media' && c.assetId === a.id));
    const why: string[] = [];
    if (idx(cam) !== idx(screen) + 1) why.push(`the camera lane is at ${idx(cam)} and the screen lane at ${idx(screen)}: not directly above`);
    // pixels: the still at the middle of the placed take, inside and outside the layout's window (pip-bottom-left, he)
    const frame = Math.round(secs(clipsOf(doc, screen.id)[0]!.clip.start) * 30) + 20;
    await page.keyboard.press('KeyG'); await page.keyboard.type(String(frame)); await page.keyboard.press('Enter');
    await page.waitForFunction((n) => { const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement | null; return cv?.dataset.frame === String(n) && cv.dataset.quality === 'full'; }, frame, { timeout: 30000 }).catch(() => why.push(`the paused preview did not paint frame ${frame} at full quality`));
    const px = await page.evaluate(async ({ id, n }) => {
      const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
      const bmp = await createImageBitmap(await (await fetch(`/api/v1/projects/${id}/frame?index=${n}`)).blob());
      const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!; o.drawImage(bmp, 0, 0);
      const at = (u: number, v: number) => Array.from(o.getImageData(Math.round(u * (bmp.width - 1)), Math.round(v * (bmp.height - 1)), 1, 1).data.slice(0, 3));
      const a = o.getImageData(0, 0, bmp.width, bmp.height).data, b = cv.width === bmp.width && cv.height === bmp.height ? cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data : null;
      let diff = -1; if (b) { diff = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++; }
      return { inside: at(0.1, 0.88), outside: at(0.6, 0.3), diff };
    }, { id: pid, n: frame });
    const near = (c: number[], want: number[]) => c.every((v, i) => Math.abs(v - want[i]!) < 40);
    if (!near(px.inside, [0, 0, 255])) why.push(`inside the window the colour is ${px.inside}, not the camera's blue`);
    if (!near(px.outside, [255, 0, 0])) why.push(`outside the window the colour is ${px.outside}, not the screen's red`);
    if (px.diff !== 0) why.push(`the paused preview differs from the still by ${px.diff < 0 ? 'size' : `${px.diff} bytes`}`);
    const row15: CaptureRow = { id: '15', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `inside the window ${px.inside}, outside ${px.outside} (STAND-IN solid screen and camera, layout.pip-bottom-left); camera lane ${idx(cam)} directly above screen lane ${idx(screen)}; preview equals the still at frame ${frame}` };
    // 16: one Ctrl+Z
    const placedClips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).length;
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    await page.keyboard.press('Control+KeyZ');
    const after = await waitFor('the undo', async () => { const d = await getDoc(w, pid); return Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).length === 0 ? d : null; }, 15000).catch(() => null);
    const why16: string[] = [];
    if (!after) why16.push('one Ctrl+Z did not remove every placed clip');
    else {
      const tr = Object.values(after.sequences).flatMap((s) => s.tracks).length;
      if (tr !== tracksBefore) why16.push(`${tr} tracks after the undo, ${tracksBefore} before the placement`);
      if (recordings(after).length < 2) why16.push('the assets did not remain');
    }
    return [row15, { id: '16', status: why16.length ? 'fail' : 'pass', sample: why16.length ? why16.join('; ') : `${placedClips} placed clips and the new lanes removed by ONE Ctrl+Z (${tracksBefore} tracks again); ${recordings(after!).length} recording assets remain` }];
  } finally { await ctx.close(); }
}

async function check17(w: World): Promise<CaptureRow> {
  const pid = await newProject(w, 'cap-17');
  const before = recordingJobs(w);
  const { page, ctx } = await openEditor(w, pid, [INSTRUMENT]);
  try {
    const log: string[] = [];
    await page.getByTestId('welcome').waitFor({ timeout: 20000 }); // the (empty) document has loaded: the palette's command is enabled
    await page.keyboard.press('Control+KeyK'); // the palette
    await page.keyboard.type('הקלטה');
    await page.keyboard.press('Enter');
    await page.locator(sel(TID.dialog)).waitFor({ timeout: 8000 });
    const focus = () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return `${a?.getAttribute('role') ?? a?.tagName}|${a?.dataset.testid ?? ''}|${a?.closest('[data-testid="capture-dialog"]') ? 'in' : 'out'}`; });
    log.push(`palette opens the dialog with the focus on ${await focus()}`);
    if (!(await focus()).endsWith('|in')) return { id: '17', status: 'fail', sample: `the focus is outside the dialog: ${await focus()}` };
    // arrows to the camera card (either direction: the order follows the page direction)
    let got = false;
    // the cards wrap around: one direction pressed up to twice reaches the middle card whatever the page direction
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowRight']) { await page.keyboard.press(key); if ((await page.locator(sel(TID.mode('camera'))).getAttribute('aria-checked')) === 'true') { got = true; break; } }
    if (!got) return { id: '17', status: 'fail', sample: 'the arrow keys did not reach the camera card' };
    await page.keyboard.press('Enter'); // starts (countdown is on by default)
    await page.locator(sel(TID.countdown)).waitFor({ timeout: 20000 });
    log.push('Enter started: the countdown shows');
    await page.keyboard.press('Escape');
    await page.locator(sel(TID.countdown)).waitFor({ state: 'detached', timeout: 8000 });
    const left = await waitFor('tracks ended', async () => ((await allEnded(page)) === null ? true : null), 15000, 300).then(() => null, async () => allEnded(page));
    const why: string[] = [];
    if (left) why.push(left);
    if (recordingJobs(w) !== before) why.push('a recording job row exists after the cancelled countdown');
    return { id: '17', status: why.length ? 'fail' : 'pass', sample: why.length ? why.join('; ') : `${log.join('; ')}; Esc cancelled with every track ended and no job row; no pointer used` };
  } finally { await ctx.close(); }
}

export async function runCaptureUiProof(): Promise<CaptureRow[]> {
  const art = fs.mkdtempSync(path.join(os.tmpdir(), `pf-capture-ui-${process.pid}-`));
  const dataDir = path.join(art, 'data');
  let server: RunningServer | null = null, browser: Browser | null = null;
  const rows: CaptureRow[] = [];
  try {
    const first = await startServer({ port: 0, host: '127.0.0.1', dataDir, backupDir: null, libraryDir: null }, { recordingsTest: { idleMs: 3000 } });
    server = first;
    const world: World = { art, server: first, port: Number(new URL(first.url).port), browser: null as unknown as Browser, dataDir };
    browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--autoplay-policy=no-user-gesture-required'] });
    world.browser = browser;
    const guarded = async (id: string, f: () => Promise<CaptureRow | CaptureRow[]>) => {
      try { const r = await f(); rows.push(...(Array.isArray(r) ? r : [r])); }
      catch (e) { const at = (String((e as Error)?.stack ?? '').split('\n').find((l) => l.includes('capture-proof.ui.ts')) ?? '').trim().replace(/^.*capture-proof\.ui\.ts/, 'capture-proof.ui.ts'); rows.push({ id, status: 'fail', sample: `${(e as Error)?.message ?? e} (${at})` }); }
    };
    // one browser context at a time; check 7 last among the takes (it restarts the server). PF_CAPTURE_ONLY=5,15 runs only those (a
    // debugging aid; the evidence run runs all)
    const only = (process.env.PF_CAPTURE_ONLY ?? '').split(',').filter(Boolean);
    const want = (id: string) => !only.length || only.includes(id);
    const g0 = guarded;
    const guardedOnly = async (id: string, f: () => Promise<CaptureRow | CaptureRow[]>) => { if (want(id)) await g0(id, f); };
    await guardedOnly('3', () => check3(world));
    await guardedOnly('4', () => check4(world));
    await guardedOnly('5', () => check5(world));
    await guardedOnly('6', () => check6(world));
    await guardedOnly('10', () => check10(world));
    await guardedOnly('11', () => check11(world));
    await guardedOnly('15', () => check15and16(world));
    await guardedOnly('17', () => check17(world));
    await guardedOnly('7', () => check7(world));
    server = world.server;
    return rows;
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    try { fs.rmSync(art, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  void runCaptureUiProof().then((rows) => { for (const r of rows) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.id.padEnd(3)} ${r.sample}`); process.exitCode = rows.every((r) => r.status === 'pass') ? 0 : 1; setTimeout(() => process.exit(process.exitCode), 1000).unref(); });
}
