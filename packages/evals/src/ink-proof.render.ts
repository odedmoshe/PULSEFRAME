/**
 * proof:ink, the render part (wave 8 ink W2): checks I4, I5, I6, I7 and I11 of INK_CHECKS (ink-proof.ts), on stills, the paused editor
 * preview and an export of the pinned Chromium through a REAL server (`startServer({ port: 0 })`, render cache off so every still is
 * drawn) and the BUILT web app (`pnpm build` first). The integrator imports runInkRender() into ink-proof.ts; it never exits the process.
 *
 * Predictions are made in Node with the SAME pure functions the painter uses (core inkStrokeProgress / inkDrawnMs), so a check compares
 * the pixels Chromium drew with where the shared rule says they go, within a stated tolerance. Fixtures are SYNTHETIC only, made at proof
 * time in a temp directory and deleted: strokes typed as integer arrays, a 320×180 30 fps clip of a white square moving on a linear x
 * (ffmpeg lavfi) and a hand-made motion track of its known centre (no tracker run). Nobody here has looked at any picture: every check
 * is a measurement. Each check returns true or a sentence; a sentence starting "blocked:" means it could not run here.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { INK_UNIT, inkStrokeProgress, type InkStrokeIn, type ProjectDocument } from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { CRAFT_TESTIDS } from '../../../apps/web/src/editor/craft/craft.testids.ts';
import { settleImports } from './settle-understand.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const W = 320, H = 180;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (args: string[], input?: Buffer) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', ...args], { maxBuffer: 1 << 30, ...(input ? { input } : {}) });
const pngToRgb = (png: Buffer, w = W, h = H): Buffer => { const rgb = ff(['-f', 'png_pipe', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], png); if (rgb.length !== w * h * 3) throw new Error(`still is not ${w}x${h}`); return rgb; };
const psnr = (a: Buffer, b: Buffer) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i]! - b[i]!; s += d * d; } const mse = s / a.length; return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse); };
const r2 = (v: number) => Math.round(v * 100) / 100;

interface Ctx { s: RunningServer; browser: Browser; art: string; h: Record<string, string> }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/render.html'))) throw new Error('blocked: the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-ink-render-'));
    const s = await startServer({ port: 0, dataDir: path.join(art, 'data'), renderCacheBytes: 0 });
    const browser = await chromium.launch();
    return { s, browser, art, h: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } };
  })();
  return ctxP;
}
async function teardown() {
  if (!ctxP) return;
  const c = await ctxP.catch(() => null); ctxP = null;
  if (!c) return;
  await c.browser.close().catch(() => undefined);
  await c.s.close().catch(() => undefined);
  fs.rmSync(c.art, { recursive: true, force: true }); // synthetic and deleted
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, body: ct.includes('json') ? ((await r.json()) as any) : Buffer.from(await r.arrayBuffer()) };
};
const tx = async (c: Ctx, pid: string, ops: unknown[]) => { const r = await call(c, 'POST', `/projects/${pid}/transactions`, { ops }); if (r.status !== 200) throw new Error(`transaction failed: ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const docOf = async (c: Ctx, pid: string): Promise<ProjectDocument> => (await call(c, 'GET', `/projects/${pid}`)).body.project;
const newProject = async (c: Ctx, name: string) => (await call(c, 'POST', '/projects', { name, width: W, height: H, frameRate: R })).body.project.id as string;
const stillPng = async (c: Ctx, pid: string, n: number): Promise<Buffer> => {
  const r = await call(c, 'GET', `/projects/${pid}/frame?index=${n}`);
  if (r.status !== 200) throw new Error(`the still of frame ${n} answered ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body as Buffer;
};
const still = async (c: Ctx, pid: string, n: number) => pngToRgb(await stillPng(c, pid, n));
const addInk = async (c: Ctx, pid: string, strokes: InkStrokeIn[], extra: Record<string, unknown> = {}) => (await tx(c, pid, [{ op: 'add_ink', args: { start: f(0), strokes, ...extra } }])).results[0].output.clipId as string;
const sameBytes = (a: Buffer, b: Buffer) => a.length === b.length && a.equals(b);
const diffBytes = (a: Buffer, b: Buffer) => { let n = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++; return n + Math.abs(a.length - b.length); };

/** Three strokes, one per brush, drawn one after the other over about 2.2 s. */
const MIXED: InkStrokeIn[] = [
  { brush: 'marker', color: '#FF3B30', width: 160, at: 0, x: [-6000, -3500, -1000, 500], y: [-2500, 1500, -1500, 1000], t: [0, 250, 500, 700] },
  { brush: 'highlighter', color: '#FFE600', width: 400, at: 800, x: [-6500, 6500], y: [2500, 2500], t: [0, 500] },
  { brush: 'neon', color: '#33CCFF', width: 120, at: 1400, x: [1500, 3500, 5500, 3000, 1500], y: [-3000, -500, -3000, 2000, -3000], t: [0, 200, 400, 650, 800] },
];

// ---------------------------------------------------------------- I4: draw-on along a straight line
async function checkI4(): Promise<true | string> {
  const c = await setup();
  const x = [-8000, -6000, -4000, -2000, 0, 2000, 4000, 6000, 8000], t = [0, 80, 200, 260, 400, 520, 610, 800, 950], width = 100;
  const k = H / INK_UNIT, half = (width * k) / 2;
  const tip = (drawnMs: number) => { const { points, frac } = inkStrokeProgress(0, t, drawnMs); if (points === 0) return null; const u = points >= x.length ? x[x.length - 1]! : x[points - 1]! + frac * (x[points]! - x[points - 1]!); return W / 2 + u * k + half; };
  /** The right edge of the farthest pixel in rows 89–90 (the line's centre is y = 90) whose grey is at least 128 (half covered). */
  const farthest = (rgb: Buffer) => { let m = -1; for (const y of [89, 90]) for (let q = 0; q < W; q++) if (rgb[(y * W + q) * 3]! >= 128) m = Math.max(m, q); return m < 0 ? null : m + 1; };
  const rows: unknown[] = [];
  for (const play of ['drawn', 'all'] as const) {
    const pid = await newProject(c, `ink-I4-${play}`);
    await addInk(c, pid, [{ brush: 'marker', color: '#FFFFFF', width, at: 0, x, y: x.map(() => 0), t }], { play });
    for (let n = 0; n < 30; n++) {
      const drawnMs = play === 'all' ? Infinity : Math.floor(((n + 1) * 1000) / 30); // inkDrawnMs at local frame n, no offset, 1×
      const want = tip(drawnMs), got = farthest(await still(c, pid, n));
      const off = want === null || got === null ? (want === got ? 0 : Infinity) : Math.abs(got - want);
      rows.push({ play, frame: n, want: want === null ? null : r2(want), got, off: r2(off) });
      if (!(off <= 1)) return `${play}, frame ${n}: the farthest lit pixel ends at ${got}, the rule says ${want === null ? 'nothing' : r2(want)} (needs within 1 px); rows so far ${JSON.stringify(rows.slice(-3))}`;
    }
  }
  return true;
}

// ---------------------------------------------------------------- I5: preview = still per brush; export within 36 dB
async function openEditor(c: Ctx, pid: string): Promise<{ page: Page; close(): Promise<void> }> {
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 300)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  return { page, close: () => ctx.close() };
}
async function checkI5(): Promise<true | string> {
  const c = await setup();
  const rows: unknown[] = [];
  for (const brush of ['marker', 'highlighter', 'neon'] as const) {
    const pid = await newProject(c, `ink-I5-${brush}`);
    const s = MIXED.find((m) => m.brush === brush)!;
    await addInk(c, pid, [{ ...s, at: 0 }]);
    const frames = [3, 12, 40]; // part drawn, more drawn, held
    const { page, close } = await openEditor(c, pid);
    try {
      // «G» (transport.gotoTime) is enabled once the player knows its frames: wait for its first painted frame
      await page.waitForFunction(() => (document.querySelector('[data-testid=preview]') as HTMLCanvasElement | null)?.dataset.frame !== undefined, undefined, { timeout: 30000 });
      for (const n of frames) {
        await page.keyboard.press('KeyG');
        await page.getByTestId(CRAFT_TESTIDS.timeInput).fill(String(n));
        await page.keyboard.press('Enter');
        const painted = await page.waitForFunction((fr) => { const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement | null; return cv?.dataset.frame === String(fr) && cv.dataset.quality === 'full'; }, n, { timeout: 20000 }).then(() => true, () => false);
        if (!painted) return `${brush}: the paused preview did not paint frame ${n} at full quality`;
        const same = await page.evaluate(async ({ pid: p, n: fr }) => {
          const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
          const bmp = await createImageBitmap(await (await fetch(`/api/v1/projects/${p}/frame?index=${fr}`)).blob());
          if (bmp.width !== cv.width || bmp.height !== cv.height) return { size: `${bmp.width}x${bmp.height} vs ${cv.width}x${cv.height}`, diff: -1, lit: 0 };
          const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
          o.drawImage(bmp, 0, 0);
          const a = o.getImageData(0, 0, bmp.width, bmp.height).data, b = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
          let diff = 0, lit = 0;
          for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) diff++; if ((i & 3) === 0 && a[i]! + a[i + 1]! + a[i + 2]! > 60) lit++; }
          return { size: '', diff, lit };
        }, { pid, n });
        rows.push({ brush, frame: n, ...same });
        if (same.diff !== 0) return `${brush}: preview and still differ at frame ${n}: ${same.diff < 0 ? same.size : `${same.diff} bytes`}`;
        if (same.lit === 0) return `${brush}: frame ${n} shows no ink at all, so equality says nothing`;
      }
    } finally { await close(); }
    // one exported frame against the still (H.264, the parity tolerance)
    const at = 40;
    const ex = await call(c, 'POST', `/projects/${pid}/exports`, { range: { startFrame: at, endFrame: at + 1 } });
    if (ex.status !== 202 && ex.status !== 200) return `${brush}: the export was refused: ${JSON.stringify(ex.body).slice(0, 300)}`;
    let job: any;
    for (;;) { job = (await call(c, 'GET', `/jobs/${ex.body.jobId}`)).body; if (['succeeded', 'failed', 'canceled'].includes(job.status)) break; await sleep(200); }
    if (job.status !== 'succeeded') return `${brush}: the export ${job.status}: ${JSON.stringify(job.error).slice(0, 300)}`;
    const file = path.join(c.art, `I5-${brush}.mp4`);
    fs.writeFileSync(file, (await call(c, 'GET', `/jobs/${job.id}/output`)).body as Buffer);
    const raw = ff(['-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const ref = await still(c, pid, at);
    if (raw.length !== ref.length) return `${brush}: the exported frame has ${raw.length} bytes, the still ${ref.length}`;
    const p = psnr(raw, ref);
    rows.push({ brush, exportFrame: at, psnrDb: r2(p) });
    if (!(p >= 36)) return `${brush}: the exported frame is ${r2(p)} dB from the still (needs 36)`;
    fs.rmSync(file, { force: true });
  }
  console.log(`  I5 rows ${JSON.stringify(rows)}`);
  return true;
}

// ---------------------------------------------------------------- I6: shuffled order = in order
async function checkI6(): Promise<true | string> {
  const c = await setup();
  const pid = await newProject(c, 'ink-I6');
  await addInk(c, pid, MIXED);
  const inOrder: Buffer[] = [];
  for (let n = 0; n < 60; n++) inOrder.push(await still(c, pid, n));
  const order = Array.from({ length: 60 }, (_, i) => i);
  let s = 20261126;
  for (let i = order.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) % 2 ** 31; const j = s % (i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
  for (const n of order) { const b = await still(c, pid, n); if (!sameBytes(b, inOrder[n]!)) return `frame ${n} rendered out of order differs from in order in ${diffBytes(b, inOrder[n]!)} bytes`; }
  const distinct = new Set(inOrder.map((b) => b.toString('base64'))).size;
  if (distinct < 30) return `only ${distinct} of 60 frames differ from each other, so the order check says little`;
  return true;
}

// ---------------------------------------------------------------- I7: follow a hand-made motion track
async function checkI7(): Promise<true | string> {
  const c = await setup();
  const pid = await newProject(c, 'ink-I7');
  // a white 24×24 square on black whose centre is at (60 + 2n, 90) on frame n (overlay x = 48 + 2n, y = 78)
  const clip = path.join(c.art, 'square.mp4');
  ff(['-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=3`, '-f', 'lavfi', '-i', 'color=c=white:s=24x24:r=30:d=3', '-filter_complex', '[0][1]overlay=x=48+2*n:y=78:shortest=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '30', clip]);
  const up = await (await fetch(`${c.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...c.h, 'x-filename': 'square.mp4' }, body: fs.readFileSync(clip) })).json() as any; await settleImports({ origin: c.s.url, headers: c.h }, pid);
  const assetId = up.assetId as string;
  if (!assetId) return `the fixture upload answered ${JSON.stringify(up).slice(0, 200)}`;
  const v = (await tx(c, pid, [{ op: 'add_clip', args: { assetId, start: f(0), withLinkedAudio: false } }])).results[0];
  const d0 = await docOf(c, pid);
  const videoTrack = d0.sequences[d0.mainSequenceId]!.tracks.find((t) => t.clips.some((k) => k.id === v.output.clipId))!.id;
  const centre = (n: number) => ({ x: 60 + 2 * n, y: 90 });
  const mt = (await tx(c, pid, [{ op: 'create_motion_track', args: { assetId, name: 'Square', kind: 'point', frame: 0, x: Math.round((centre(0).x / W) * 1e4), y: Math.round((centre(0).y / H) * 1e4) } }])).results[0].output.motionTrackId as string;
  await tx(c, pid, [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: 70 }, (_, k) => ({ frame: k + 1, x: Math.round((centre(k + 1).x / W) * 1e4), y: Math.round((centre(k + 1).y / H) * 1e4) })) } }]);
  // a magenta crown drawn above the square at frame 0 (ink well clear of the white square: only black around it)
  const crown: InkStrokeIn = { brush: 'marker', color: '#FF00FF', width: 150, at: 0, x: [-5500, -5000, -4000, -3000, -2500, -2500, -5500], y: [-2500, -4000, -3000, -4000, -2500, -2000, -2000], t: [0, 50, 100, 150, 200, 250, 300] };
  const clipId = await addInk(c, pid, [crown], { play: 'all', duration: f(80) });
  /** Centre of the box of the pixels that are clearly magenta (R, B ≥ 128, G < 64). */
  const inkCentre = (rgb: Buffer) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (rgb[i]! >= 128 && rgb[i + 2]! >= 128 && rgb[i + 1]! < 64) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return Number.isFinite(x0) ? { x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2 } : null;
  };
  const before = inkCentre(await still(c, pid, 0));
  if (!before) return 'no magenta ink found on frame 0 before the follow';
  // attach: the offset keeps the drawing where it was drawn (the clip's position minus the tracked point at frame 0, in frame fractions)
  const doc = await docOf(c, pid);
  const tr = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((k) => k.id === clipId)!.transform;
  const offset = { x: tr.x - (centre(0).x / W - 0.5), y: tr.y - (centre(0).y / H - 0.5) };
  await tx(c, pid, [{ op: 'set_clip_follow', args: { clipId, follow: { motionTrackId: mt, targetTrackId: videoTrack, scale: false, smooth: 0 }, offset } }]);
  const rows: unknown[] = [];
  const at0 = inkCentre(await still(c, pid, 0));
  const moved0 = at0 ? Math.hypot(at0.x - before.x, at0.y - before.y) : Infinity;
  rows.push({ frame: 0, before, after: at0, movedPx: r2(moved0) });
  if (!(moved0 <= 1)) return `at the frame it was attached the drawing moved ${r2(moved0)} px (needs within 1): ${JSON.stringify(rows)}`;
  for (const n of [5, 10, 15, 20, 25, 30, 40, 50, 60, 69]) {
    const got = inkCentre(await still(c, pid, n));
    const want = { x: before.x + (centre(n).x - centre(0).x), y: before.y + (centre(n).y - centre(0).y) };
    const off = got ? Math.hypot(got.x - want.x, got.y - want.y) : Infinity;
    rows.push({ frame: n, want, got, offPx: r2(off) });
    if (!(off <= 1)) return `frame ${n}: the ink box centre is ${got ? `${r2(got.x)}, ${r2(got.y)}` : 'missing'}, the track plus the offset says ${want.x}, ${want.y} (needs within 1 px): ${JSON.stringify(rows.slice(-3))}`;
  }
  fs.rmSync(clip, { force: true });
  return true;
}

// ---------------------------------------------------------------- I11: split and trim-start keep the pictures
async function checkI11(): Promise<true | string> {
  const c = await setup();
  const pid = await newProject(c, 'ink-I11');
  const clipId = await addInk(c, pid, MIXED);
  const frames = [7, 8, 19, 20, 21, 30, 45, 60];
  const base = new Map<number, Buffer>();
  for (const n of frames) base.set(n, await stillPng(c, pid, n));
  if (sameBytes(base.get(20)!, base.get(45)!)) return 'frames 20 and 45 are equal before any edit, so equality after the edits says little';
  for (const [name, op] of [['split at frame 20', { op: 'split_clip', args: { clipId, at: f(20) } }], ['trim-start by 7 frames', { op: 'trim_clip', args: { clipId, edge: 'start', to: f(7) } }]] as const) {
    await tx(c, pid, [op]);
    for (const n of frames) { const b = await stillPng(c, pid, n); if (!sameBytes(b, base.get(n)!)) return `${name}: frame ${n} differs from the unsplit clip in ${diffBytes(pngToRgb(b), pngToRgb(base.get(n)!))} picture bytes`; }
    const u = await call(c, 'POST', `/projects/${pid}/undo`, {});
    if (u.status !== 200) return `undo of ${name} answered ${u.status}`;
  }
  return true;
}

const wrap = (fn: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await fn(); } catch (e) { const m = String((e as Error)?.message ?? e); return m.startsWith('blocked:') ? m : `threw: ${String((e as Error)?.stack ?? e).slice(0, 500)}`; } };
export const INK_PROOF_RENDER = { built: true as const, checks: { I4: wrap(checkI4), I5: wrap(checkI5), I6: wrap(checkI6), I7: wrap(checkI7), I11: wrap(checkI11) } };
/** Runs I4, I5, I6, I7 and I11 one at a time, then closes the server and the browser; each result is true or a sentence. */
export async function runInkRender(): Promise<Record<keyof typeof INK_PROOF_RENDER.checks, true | string>> {
  const out = {} as Record<keyof typeof INK_PROOF_RENDER.checks, true | string>;
  try {
    for (const [k, fn] of Object.entries(INK_PROOF_RENDER.checks) as [keyof typeof INK_PROOF_RENDER.checks, () => Promise<true | string>][]) {
      out[k] = await fn();
      console.log(`${out[k] === true ? '  ok  ' : out[k].toString().startsWith('blocked:') ? ' BLOCKED ' : ' FAIL '} ${k}${out[k] === true ? '' : `  ${out[k]}`}`);
    }
  } finally { await teardown(); }
  return out;
}
