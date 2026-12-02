/**
 * proof:behind, the render part (wave 8 behind W3; behind-plan.md §6 as corrected by behind-verify.md C18, shapes only): B1–B18, C2,
 * C5, C7, C12 of behind-proof.ts. Node, the REAL server (startServer({ port: 0 })) and its stills and export (the built render page:
 * `pnpm build` first), headless Chromium for the coverage digest. Fixtures are SYNTHETIC, made here and deleted at exit:
 *   F1 a 640×360 PNG, #204060 with a disc #E0C040 at (400, 170), r = 90 (raw RGBA written, encoded with ffmpeg);
 *   F2 a 2 s, 30 fps, 320×180 H.264 clip of the same scene, the disc (r = 45) moving +2 px a frame.
 * The overlay is a TITLE with a solid #FF00FF box. Nothing here looks or listens: it measures bytes, counts and ranges, and every
 * check that needs W1's graph or W2's coverage fails (never passes) while they are not built. Written against the contracts BEFORE
 * W1 and W2 were in this worktree: NOT RUN by its author (the engine and compositor bodies were not there). One sample each.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  canonical, lossFlags, placed, polygonBox, subjectPlacement, subjectPolygon, trackSampleAt, SUBJECT_RULE,
  type MotionTrack, type ProjectDocument, type ResolvedSubject,
} from '@pulseframe/core';
import { evaluate, frameKey, subjectCoverage, type CoverageInput } from '@pulseframe/engine';
import { ctxFor } from '../../engine/src/frameKey.testDocs.ts';
import type { BehindProofPart } from './behind-proof.ts';
import { settleImports } from './settle-understand.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (args: string[], input?: Buffer) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', ...args], { maxBuffer: 1 << 30, ...(input ? { input } : {}) });
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const MAGENTA = [255, 0, 255] as const;

// ---------------------------------------------------------------- the one fixture setup (lazy; deleted at exit)
interface Rgb { w: number; h: number; rgb: Buffer }
interface Ctx { art: string; origin: string; token: string; ownerUrl: string; f1: string; f2: string; close(): Promise<void> }
let ctxP: Promise<Ctx> | null = null;
function disc(w: number, h: number, cx: number, cy: number, r: number, k = 0): Buffer {
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = Math.hypot(x + 0.5 - (cx + k), y + 0.5 - cy) <= r;
    const o = (y * w + x) * 3;
    out[o] = inside ? 0xe0 : 0x20; out[o + 1] = inside ? 0xc0 : 0x40; out[o + 2] = inside ? 0x40 : 0x60;
  }
  return out;
}
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/render.html'))) throw new Error('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-behind-'));
    const f1 = path.join(art, 'f1.png'), f2 = path.join(art, 'f2.mp4');
    ff(['-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '640x360', '-i', 'pipe:0', '-frames:v', '1', f1], disc(640, 360, 400, 170, 90));
    const frames = Buffer.concat(Array.from({ length: 60 }, (_, k) => disc(320, 180, 100, 90, 45, 2 * k)));
    ff(['-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '320x180', '-r', '30', '-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', f2], frames);
    const { startServer } = await import('@pulseframe/server');
    const s = await startServer({ port: 0, dataDir: path.join(art, 'data'), webDist: path.join(ROOT, 'apps/web/dist') });
    let closed = false;
    const close = async () => { if (closed) return; closed = true; await s.close().catch(() => undefined); fs.rmSync(art, { recursive: true, force: true }); };
    process.on('exit', () => { try { fs.rmSync(art, { recursive: true, force: true }); } catch { /* gone */ } });
    return { art, origin: s.url, token: s.auth.tokens.agent, ownerUrl: s.ownerUrl, f1, f2, close };
  })();
  return ctxP;
}

// ---------------------------------------------------------------- REST helpers
const call = async (c: Ctx, method: 'GET' | 'POST', p: string, body?: unknown) => {
  const r = await fetch(`${c.origin}/api/v1${p}`, { method, headers: { authorization: `Bearer ${c.token}`, connection: 'close', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const type = r.headers.get('content-type') ?? '';
  return { status: r.status, body: type.includes('json') ? ((await r.json()) as any) : Buffer.from(await r.arrayBuffer()) };
};
const must = async (c: Ctx, method: 'GET' | 'POST', p: string, body?: unknown) => { const r = await call(c, method, p, body); if (r.status >= 300) throw new Error(`${p} → ${r.status} ${JSON.stringify(r.body?.error ?? r.body).slice(0, 400)}`); return r.body; };
const tx = (c: Ctx, pid: string, ops: unknown[]) => must(c, 'POST', `/projects/${pid}/transactions`, { ops });
const getDoc = async (c: Ctx, pid: string) => (await must(c, 'GET', `/projects/${pid}`)).project as ProjectDocument;
const upload = async (c: Ctx, pid: string, file: string) => { const out = ((await (await fetch(`${c.origin}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'x-filename': path.basename(file), connection: 'close' }, body: fs.readFileSync(file) })).json()) as any).assetId as string; await settleImports({ origin: c.origin, headers: { authorization: `Bearer ${c.token}` } }, pid); return out; };
const decodePng = (png: Buffer): Rgb => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20), rgb: ff(['-f', 'png_pipe', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], png) });
const still = async (c: Ctx, pid: string, index: number): Promise<Rgb> => { const r = await call(c, 'GET', `/projects/${pid}/frame?index=${index}`); if (r.status !== 200) throw new Error(`still ${index} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return decodePng(r.body as Buffer); };
const same = (a: Rgb, b: Rgb) => a.w === b.w && a.h === b.h && a.rgb.equals(b.rgb);
const issues = async (c: Ctx, pid: string, code: string) => ((await must(c, 'GET', `/projects/${pid}/preflight`)).issues as any[]).filter((i) => i.code === code);
const framesOf = (is: any[]) => [...new Set(is.flatMap((x) => (x.range ? Array.from({ length: x.range.endFrame - x.range.startFrame }, (_, k) => x.range.startFrame + k) : [])))].sort((a, b) => a - b);

// ---------------------------------------------------------------- scenes
type Shape = { shape: 'ellipse'; x: number; y: number; width: number; height: number } | { shape: 'rect'; x: number; y: number; width: number; height: number } | { shape: 'polygon'; points: [number, number][] };
const subjectOf = (s: Shape, extra: { motionTrackId?: string | null; feather?: number } = {}) => ({ source: 'shape', ...s, motionTrackId: extra.motionTrackId ?? null, feather: extra.feather ?? 0 });
/** The F1 disc as an ellipse in layer units (centre (400,170) of 640×360, r = 90). */
const F1_DISC: Shape = { shape: 'ellipse', x: 0.125, y: -0.027778, width: 0.28125, height: 0.5 };
const TITLE_STYLE = { color: '#FF00FF', background: '#FF00FF', stroke: null, strokeFrac: 0, sizeFrac: 0.6, fontWeight: 900, align: 'center' };

interface Scene { pid: string; pic: string; title: string; asset: string }
/** A 640×360 project: F1 as a picture (frames 0–59), a magenta title over it (frames 0–59), the title behind or not. */
async function sceneF1(c: Ctx, name: string, o: { subject?: Shape | null; behind?: boolean; title?: boolean; titleAt?: { x: number; y: number }; titleSize?: number; feather?: number } = {}): Promise<Scene> {
  const pid = (await must(c, 'POST', '/projects', { name, width: 640, height: 360, frameRate: R })).project.id as string;
  const asset = await upload(c, pid, c.f1);
  const pic = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(60) } }])).results[0].output.clipId as string;
  let title = '';
  if (o.title !== false) {
    const at = o.titleAt ?? { x: 0.125, y: -0.028 };
    title = (await tx(c, pid, [{ op: 'add_text', args: { text: 'MM', start: f(0), duration: f(60), style: { ...TITLE_STYLE, sizeFrac: o.titleSize ?? 0.6 }, transform: at } }])).results[0].output.clipId as string;
  }
  const ops: unknown[] = [];
  if (o.subject !== null) ops.push({ op: 'set_clip_subject', args: { clipId: pic, subject: subjectOf(o.subject ?? F1_DISC, { feather: o.feather }) } });
  if (title && o.behind !== false) ops.push({ op: 'set_clip_behind', args: { clipIds: [title], behind: true } });
  if (ops.length) await tx(c, pid, ops);
  return { pid, pic, title, asset };
}
/** The F2 clip (320×180, 60 frames) with a title and a point track set exactly on the disc centre (100 + 2k, 90). */
async function sceneF2(c: Ctx, name: string, o: { title?: boolean; follow?: boolean; markLost?: { from: number; to: number } } = {}) {
  const pid = (await must(c, 'POST', '/projects', { name, width: 320, height: 180, frameRate: R })).project.id as string;
  const asset = await upload(c, pid, c.f2);
  const pic = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(60), withLinkedAudio: false } }])).results[0].output.clipId as string;
  const mt = (await tx(c, pid, [{ op: 'create_motion_track', args: { assetId: asset, kind: 'point', frame: 0, x: 3125, y: 5000 } }])).results[0].output.motionTrackId as string;
  await tx(c, pid, [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: 60 }, (_, k) => ({ frame: k, x: Math.round(((100 + 2 * k) / 320) * 10_000), y: 5000 })), ...(o.markLost ? { markLost: o.markLost } : {}) } }]);
  let title = '';
  if (o.title !== false) title = (await tx(c, pid, [{ op: 'add_text', args: { text: 'MM', start: f(0), duration: f(60), style: { ...TITLE_STYLE, sizeFrac: 0.7 }, transform: { x: 0, y: 0 } } }])).results[0].output.clipId as string;
  if (o.follow !== false) {
    await tx(c, pid, [{ op: 'set_clip_subject', args: { clipId: pic, subject: subjectOf({ shape: 'ellipse', x: 0, y: 0, width: 0.28125, height: 0.5 }, { motionTrackId: mt }) } }]);
    if (title) await tx(c, pid, [{ op: 'set_clip_behind', args: { clipIds: [title], behind: true } }]);
  }
  return { pid, pic, title, asset, mt };
}

// ---------------------------------------------------------------- pixel helpers
const px = (r: Rgb, x: number, y: number): [number, number, number] => { const o = (y * r.w + x) * 3; return [r.rgb[o]!, r.rgb[o + 1]!, r.rgb[o + 2]!]; };
const eq3 = (a: readonly number[], b: readonly number[], tol = 0) => Math.abs(a[0]! - b[0]!) <= tol && Math.abs(a[1]! - b[1]!) <= tol && Math.abs(a[2]! - b[2]!) <= tol;
/** Pixels where `a` and `b` differ: the area a title covers (the picture without it against the picture with it in front). */
const diffMask = (a: Rgb, b: Rgb): boolean[] => { const m: boolean[] = []; for (let i = 0; i < a.w * a.h; i++) m.push(a.rgb[i * 3] !== b.rgb[i * 3] || a.rgb[i * 3 + 1] !== b.rgb[i * 3 + 1] || a.rgb[i * 3 + 2] !== b.rgb[i * 3 + 2]); return m; };

// ---------------------------------------------------------------- the Node coverage module
function resolved(shape: Shape, feather = 0, active = true): ResolvedSubject {
  const plc = subjectPlacement({ source: 'shape', ...(shape as object), ...(shape.shape === 'polygon' ? { ...polygonBox(shape.points) } : {}), motionTrackId: null, feather } as never, null, null);
  return { v: SUBJECT_RULE, shape: shape.shape, polygon: subjectPolygon(shape.shape, plc), feather, state: 'fixed', active, sourceFrame: 0 };
}
const covInput = (subjects: { s: ResolvedSubject; opacity?: number; between?: { opacity: number }[] }[], w = 640, h = 360): CoverageInput => {
  const box = { cx: w / 2, cy: h / 2, w, h, rotation: 0, scale: 1 };
  return { width: w, height: h, pictures: subjects.map((p) => ({ subject: p.s, content: box, rect: box, opacity: p.opacity ?? 1, between: (p.between ?? []).map((b) => ({ rect: box, opacity: b.opacity })) })) };
};
const covAt = (c: ReturnType<typeof subjectCoverage>, x: number, y: number) => (x < c.x || y < c.y || x >= c.x + c.w || y >= c.y + c.h ? 0 : c.data[(y - c.y) * c.w + (x - c.x)]!);
const covSum = (c: ReturnType<typeof subjectCoverage>) => { let n = 0; for (const v of c.data) n += v; return n / 255; };

/** A pass or the failure sentence; on a pass the same numbers are printed once as the run's sample (integration: one sample each). */
const verdict = (id: string, ok: boolean, msg: string): true | string => { if (ok) console.log(`  ${id} sample: ${msg}`); return ok ? true : msg; };
async function guard(fn: () => Promise<true | string>): Promise<true | string> {
  try { return await fn(); } catch (e) { return `did not run: ${e instanceof Error ? e.message : String(e)}`.slice(0, 600); }
}

// ---------------------------------------------------------------- the checks
const checks: Record<string, () => Promise<true | string>> = {
  B1: () => guard(async () => {
    const c = subjectCoverage(covInput([{ s: resolved({ shape: 'rect', x: 0, y: 0, width: 0.5, height: 0.5 }) }]));
    let full = 0, zero = 0, other = 0;
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) { const v = covAt(c, x, y); if (v === 255) full++; else if (v === 0) zero++; else other++; }
    const inside = (x: number, y: number) => x >= 160 && x < 480 && y >= 90 && y < 270;
    let wrong = 0;
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) if ((covAt(c, x, y) === 255) !== inside(x, y)) wrong++;
    return verdict('B1', full === 320 * 180 && other === 0 && wrong === 0, `a rect on integer bounds: ${full} pixels at 255 (want ${320 * 180}), ${other} neither 0 nor 255, ${wrong} on the wrong side`);
  }),
  B2: () => guard(async () => {
    const e = subjectCoverage(covInput([{ s: resolved({ shape: 'ellipse', x: 0, y: 0, width: 200 / 640, height: 120 / 360 }) }]));
    const exact = Math.PI * 100 * 60, ea = covSum(e);
    const pts: [number, number][] = [[100, 50], [500, 100], [300, 300]].map(([x, y]) => [(x! - 320) / 640, (y! - 180) / 360]);
    const t = subjectCoverage(covInput([{ s: resolved({ shape: 'polygon', points: pts }) }]));
    const area = Math.abs((500 - 100) * (300 - 50) - (300 - 100) * (100 - 50)) / 2, ta = covSum(t);
    const ee = Math.abs(ea - exact) / exact, te = Math.abs(ta - area) / area;
    return verdict('B2', ee <= 0.002 && te <= 0.005, `ellipse area ${ea.toFixed(1)} against πab ${exact.toFixed(1)} (${(ee * 100).toFixed(3)} %, limit 0.2 %); triangle ${ta.toFixed(1)} against ${area} (${(te * 100).toFixed(3)} %, limit 0.5 %)`);
  }),
  B4: () => guard(async () => {
    // feather 0.01 of a 360-high frame: r = round(3.6) = 4
    const r = 4;
    const c = subjectCoverage(covInput([{ s: resolved({ shape: 'rect', x: 0, y: 0, width: 0.5, height: 0.5 }, 0.01) }]));
    const row = (x: number) => covAt(c, x, 180);
    let first = -1, last = -1;
    for (let x = 100; x < 220; x++) { const v = row(x); if (v > 0 && first < 0) first = x; if (v < 255) last = x; }
    const span = last - first + 1;
    let asym = 0;
    for (let i = 0; i < 2 * r + 2; i++) asym = Math.max(asym, Math.abs(row(159 - i) + row(160 + i) - 255));
    let cross = NaN;
    for (let x = 140; x < 180; x++) if (row(x) < 127.5 && row(x + 1) >= 127.5) cross = x + 0.5 + (127.5 - row(x)) / (row(x + 1) - row(x)); // pixel centres at x + 0.5
    const crossErr = Math.abs(cross - 160);
    const covOk = span >= 4 * r - 1 && span <= 4 * r + 1 && asym <= 2 && crossErr <= 0.5;
    return verdict('B4', covOk, `ramp ${span} px (want ${4 * r - 1}…${4 * r + 1}), asymmetry ${asym} (limit 2), 50 % crossing ${cross.toFixed(2)} for an edge at 160 (error ${crossErr.toFixed(2)}, limit 0.5)`);
  }),
  B5: () => guard(async () => {
    const grid = Array.from({ length: 16 }, (_, i) => i * 17);
    const full = resolved({ shape: 'rect', x: 0, y: 0, width: 1, height: 1 });
    const mid = (p: ReturnType<typeof covInput>) => covAt(subjectCoverage(p), 16, 16);
    const bad: string[] = [];
    for (const o1 of grid) {
      const alone = mid(covInput([{ s: full, opacity: o1 / 255 }], 32, 32));
      if (alone !== o1) bad.push(`opacity ${o1}: ${alone}`);
      for (const o2 of grid) {
        const u = mid(covInput([{ s: full, opacity: o1 / 255 }, { s: full, opacity: o2 / 255 }], 32, 32));
        const wantU = 255 - Math.floor(((255 - o1) * (255 - o2) + 127) / 255);
        if (u !== wantU) bad.push(`union ${o1},${o2}: ${u} want ${wantU}`);
        const oc = mid(covInput([{ s: full, opacity: o1 / 255, between: [{ opacity: o2 / 255 }] }], 32, 32));
        const wantC = Math.floor((o1 * (255 - o2) + 127) / 255);
        if (oc !== wantC) bad.push(`occlusion ${o1},${o2}: ${oc} want ${wantC}`);
      }
    }
    return verdict('B5', bad.length === 0, `${bad.length} of 528 formula cells differ, first: ${bad.slice(0, 4).join('; ')}`);
  }),
  B6: () => guard(async () => {
    const { chromium } = await import('playwright');
    const requireFrom = createRequire(createRequire(path.join(ROOT, 'apps/web/package.json')).resolve('vite/package.json'));
    const esbuild = requireFrom('esbuild') as { build(o: Record<string, unknown>): Promise<{ outputFiles: { text: string }[] }> };
    const entry = path.join(os.tmpdir(), `pf-behind-cov-${process.pid}.ts`);
    fs.writeFileSync(entry, `import { subjectCoverage } from ${JSON.stringify(path.join(ROOT, 'packages/engine/src/subjectCoverage.ts'))}; (globalThis as any).__cov = subjectCoverage;`);
    const bundle = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser' });
    fs.rmSync(entry, { force: true });
    // 10 seeded inputs: shapes, rotations, scales, feathers and an occluder (a small deterministic generator; the same numbers in both places)
    let seed = 20261202;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const inputs: CoverageInput[] = Array.from({ length: 10 }, (_, i) => {
      const n = 3 + Math.floor(rnd() * 6);
      const pts: [number, number][] = Array.from({ length: n }, (_, k) => { const a = (2 * Math.PI * k) / n; const rad = 0.15 + rnd() * 0.25; return [Math.round(Math.cos(a) * rad * 1e4) / 1e4, Math.round(Math.sin(a) * rad * 1e4) / 1e4]; });
      const shape: Shape = i % 3 === 0 ? { shape: 'ellipse', x: Math.round((rnd() - 0.5) * 0.2 * 1e4) / 1e4, y: 0, width: 0.2 + rnd() * 0.3, height: 0.2 + rnd() * 0.3 } : i % 3 === 1 ? { shape: 'rect', x: 0, y: Math.round((rnd() - 0.5) * 0.2 * 1e4) / 1e4, width: 0.2 + rnd() * 0.3, height: 0.2 + rnd() * 0.3 } : { shape: 'polygon', points: pts };
      const w = 200 + Math.floor(rnd() * 120), h = 120 + Math.floor(rnd() * 80);
      const box = { cx: w / 2 + Math.round(rnd() * 8), cy: h / 2, w: w - 10, h: h - 6, rotation: Math.round(rnd() * 90 - 45), scale: Math.round((0.6 + rnd() * 0.8) * 100) / 100 };
      const r = resolved(shape, [0, 0.004, 0.01][i % 3]!);
      return { width: w, height: h, pictures: [{ subject: r, content: box, rect: box, opacity: Math.round((0.5 + rnd() * 0.5) * 100) / 100, between: i % 4 === 0 ? [{ rect: { cx: w / 2, cy: h / 2, w: w / 2, h, rotation: 0, scale: 1 }, opacity: 0.6 }] : [] }] };
    });
    const node = inputs.map((i) => { const c = subjectCoverage(i); return sha(`${c.x},${c.y},${c.w},${c.h}:`) + sha(c.data); });
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<html><body></body></html>');
      // tsx/esbuild's helper referenced by functions passed to page.evaluate (a11y-audit.ts sets it with addInitScript; setContent on a
      // fresh page does not run init scripts, so it is set in the page directly)
      await page.addScriptTag({ content: 'globalThis.__name = (f) => f;' });
      await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
      // the coverage is computed in the page; its bytes come back and are hashed here (crypto.subtle is absent on a setContent page,
      // which is not a secure context): what is compared is the module's output in Chromium against its output in Node
      const inBrowser = await page.evaluate((ins) => ins.map((i) => { const c = (globalThis as any).__cov(i); return { head: `${c.x},${c.y},${c.w},${c.h}:`, data: Array.from(c.data as Uint8Array) }; }), inputs);
      const hashed = inBrowser.map((r) => sha(r.head) + sha(Uint8Array.from(r.data)));
      const got = hashed;
      const diff = node.map((d, i) => (d === got[i] ? -1 : i)).filter((i) => i >= 0);
      if (diff.length === 0) console.log(`B6 sample: 10 of 10 coverage digests equal; first ${node[0]!.slice(64, 72)}…, bytes ${inBrowser.reduce((n, r) => n + r.data.length, 0)}`);
      return diff.length === 0 ? true : `the coverage SHA-256 differs between Node and Chromium for inputs ${diff.join(', ')} of 10`;
    } finally { await browser.close(); }
  }),
  B7: () => guard(async () => {
    const c = await setup();
    const base = await sceneF1(c, 'b7-base', { title: false, subject: null });
    const front = await sceneF1(c, 'b7-front', { behind: false });
    const bhd = await sceneF1(c, 'b7-behind');
    const [a, b, d] = [await still(c, base.pid, 10), await still(c, front.pid, 10), await still(c, bhd.pid, 10)];
    const mask = diffMask(a, b); // where the title is
    let hole = 0, holeBad = 0, outer = 0, outerBad = 0, outerEdge = 0, outside = 0, outsideBad = 0, titleCoversDisc = true;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const dist = Math.hypot(x + 0.5 - 400, y + 0.5 - 170), inTitle = mask[y * a.w + x]!;
      if (dist <= 88 && !inTitle) titleCoversDisc = false;
      if (inTitle && dist <= 88) { hole++; if (!eq3(px(d, x, y), px(a, x, y))) holeBad++; }
      // the title's own antialiased edge is not #FF00FF in front either (integration: 492 such pixels, all equal to the title in
      // front): outside the grown disc the behind still must equal the title in front, and #FF00FF wherever the front is
      else if (inTitle && dist >= 92) { outer++; if (!eq3(px(d, x, y), px(b, x, y)) || (eq3(px(b, x, y), MAGENTA) && !eq3(px(d, x, y), MAGENTA))) outerBad++; else if (!eq3(px(b, x, y), MAGENTA)) outerEdge++; }
      else if (!inTitle) { outside++; if (!eq3(px(d, x, y), px(a, x, y))) outsideBad++; }
    }
    if (!titleCoversDisc) return 'the fixture title does not cover the disc (the check would measure nothing)';
    return verdict('B7', holeBad + outerBad + outsideBad === 0 && hole > 10000, `inside the disc shrunk 2 px: ${holeBad} of ${hole} differ from the picture; title outside the disc grown 2 px: ${outerBad} of ${outer} differ from the title in front (${outerEdge} are its own antialiased edge); outside the title: ${outsideBad} of ${outside} differ`);
  }),
  B8: () => guard(async () => {
    const c = await setup();
    const base = await sceneF1(c, 'b8-base', { title: false, subject: null });
    const bhd = await sceneF1(c, 'b8-behind', { feather: 0.01 });
    const [a, d] = [await still(c, base.pid, 10), await still(c, bhd.pid, 10)];
    const cov = subjectCoverage(covInput([{ s: resolved(F1_DISC, 0.01) }]));
    let worst = 0, n = 0;
    for (let y = Math.max(0, cov.y); y < cov.y + cov.h && y < 360; y++) for (let x = Math.max(0, cov.x); x < cov.x + cov.w && x < 640; x++) {
      const alpha = (255 - covAt(cov, x, y)) / 255; // the title is opaque there
      const want = px(a, x, y).map((v, i) => v * (1 - alpha) + MAGENTA[i]! * alpha);
      const got = px(d, x, y);
      for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(got[i]! - want[i]!));
      n++;
    }
    return verdict('B8', n > 1000 && worst <= 1, `over ${n} pixels around the edge the still differs from αT·(255−m)/255 by up to ${worst.toFixed(2)} of 255 (limit 1)`);
  }),
  B10: () => guard(async () => {
    const c = await setup();
    const withT = await sceneF2(c, 'b10-with');
    const without = await sceneF2(c, 'b10-without', { title: false, follow: false });
    const bad: string[] = [];
    for (const k of [0, 15, 30, 45]) {
      const [a, b] = [await still(c, withT.pid, k), await still(c, without.pid, k)];
      const cx = 100 + 2 * k;
      let n = 0, diff = 0;
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - 90) <= 43) { n++; if (!eq3(px(a, x, y), px(b, x, y))) diff++; }
      if (diff) bad.push(`frame ${k}: ${diff} of ${n}`);
    }
    return bad.length === 0 ? true : `inside the moved disc (shrunk 2 px) the frame differs from the frame without the title: ${bad.join('; ')}`;
  }),
  B11: () => guard(async () => {
    const c = await setup();
    const on = await sceneF1(c, 'b11-on', { subject: null });
    const off = await sceneF1(c, 'b11-off', { subject: null, behind: false });
    const away = await sceneF1(c, 'b11-away', { subject: { shape: 'ellipse', x: 0.3, y: 0.3, width: 0.1, height: 0.1 }, titleAt: { x: -0.3, y: -0.3 }, titleSize: 0.2 });
    const awayOff = await sceneF1(c, 'b11-away-off', { subject: { shape: 'ellipse', x: 0.3, y: 0.3, width: 0.1, height: 0.1 }, titleAt: { x: -0.3, y: -0.3 }, titleSize: 0.2, behind: false });
    const bad: string[] = [];
    for (const k of [0, 20, 59]) {
      if (!same(await still(c, on.pid, k), await still(c, off.pid, k))) bad.push(`no subject, frame ${k}`);
      if (!same(await still(c, away.pid, k), await still(c, awayOff.pid, k))) bad.push(`subject away from the title, frame ${k}`);
    }
    const got = framesOf(await issues(c, on.pid, 'behind_no_subject'));
    const want = Array.from({ length: 60 }, (_, k) => k);
    if (got.join() !== want.join()) bad.push(`behind_no_subject lists ${got.length ? `${got[0]}…${got.at(-1)} (${got.length} frames)` : 'nothing'}, want 0…59`);
    return verdict('B11', bad.length === 0, bad.length ? bad.join('; ') : `6 of 6 stills byte-identical to behind off (3 with no subject, 3 with a subject away from the title); behind_no_subject ${got[0]}…${got.at(-1)} (${got.length} frames)`);
  }),
  B12: () => guard(async () => {
    const c = await setup();
    const s = await sceneF1(c, 'b12');
    const before: string[] = [];
    for (let k = 0; k < 60; k++) before.push(sha((await still(c, s.pid, k)).rgb));
    await tx(c, s.pid, [{ op: 'split_clip', args: { clipId: s.pic, at: f(30) } }]);
    const bad: number[] = [];
    for (let k = 0; k < 60; k++) if (sha((await still(c, s.pid, k)).rgb) !== before[k]) bad.push(k);
    if (bad.length) return `after splitting the picture at its middle ${bad.length} of 60 frames differ (first: ${bad.slice(0, 5).join(', ')})`;
    // a trim, then the title moved onto the uncovered part: the second half starts at frame 45, the title at frame 32
    const edit = async (pid: string, title: string) => {
      const d = await getDoc(c, pid);
      const clips = d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((cl) => cl.type === 'media');
      const second = clips.find((cl) => T.eq(cl.start, f(30)))!.id;
      await tx(c, pid, [{ op: 'trim_clip', args: { clipId: second, edge: 'start', to: f(45) } }, { op: 'trim_clip', args: { clipId: title, edge: 'start', to: f(32) } }]);
    };
    await edit(s.pid, s.title);
    const off = await sceneF1(c, 'b12-off', { behind: false });
    await tx(c, off.pid, [{ op: 'split_clip', args: { clipId: off.pic, at: f(30) } }]);
    await edit(off.pid, off.title);
    const front = same(await still(c, s.pid, 38), await still(c, off.pid, 38));
    const row = framesOf(await issues(c, s.pid, 'behind_no_subject'));
    return front && row.includes(38) && row.includes(44) && !row.includes(10) && !row.includes(50) ? true : `the title on the uncovered part ${front ? 'is' : 'is NOT'} in front at frame 38; behind_no_subject lists ${row.length ? `${row[0]}…${row.at(-1)}` : 'nothing'}`;
  }),
  B13: () => guard(async () => {
    const c = await setup();
    const s = await sceneF1(c, 'b13', { subject: null, behind: false });
    const before = canonical(await getDoc(c, s.pid));
    await tx(c, s.pid, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: subjectOf(F1_DISC) } }, { op: 'set_clip_behind', args: { clipIds: [s.title], behind: true } }]);
    const done = await getDoc(c, s.pid);
    const both = done.sequences[done.mainSequenceId]!.tracks.flatMap((t) => t.clips).some((cl) => cl.id === s.pic && (cl as any).subject) && done.sequences[done.mainSequenceId]!.tracks.flatMap((t) => t.clips).some((cl) => cl.id === s.title && (cl as any).behind === true);
    await must(c, 'POST', `/projects/${s.pid}/undo`, {});
    const undone = canonical(await getDoc(c, s.pid));
    await must(c, 'POST', `/projects/${s.pid}/redo`, {});
    const redone = canonical(await getDoc(c, s.pid));
    return verdict('B13', both && undone === before && redone === canonical(done), `two ops: both written ${both}; one undo gives the earlier document ${undone === before}; redo restores ${redone === canonical(done)}`);
  }),
  B14: () => guard(async () => {
    const c = await setup();
    const s = await sceneF2(c, 'b14');
    const refused = await call(c, 'POST', `/projects/${s.pid}/transactions`, { ops: [{ op: 'remove_motion_track', args: { motionTrackId: s.mt } }] });
    const hint = JSON.stringify(refused.body?.error ?? refused.body);
    const kept = (await getDoc(c, s.pid)).motionTracks[s.mt] !== undefined;
    await tx(c, s.pid, [{ op: 'remove_motion_track', args: { motionTrackId: s.mt, unbind: true } }]);
    const d = await getDoc(c, s.pid);
    const gone = !d.motionTracks[s.mt] && !d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).some((cl) => cl.id === s.pic && (cl as any).subject);
    return refused.status >= 400 && /set_clip_subject/.test(hint) && kept && gone ? true : `refused ${refused.status}, hint names set_clip_subject ${/set_clip_subject/.test(hint)}, track kept ${kept}; after unbind the subject is gone ${gone}`;
  }),
  B15: () => guard(async () => {
    const c = await setup();
    const pid = (await must(c, 'POST', '/projects', { name: 'b15', width: 320, height: 180, frameRate: R })).project.id as string;
    const asset = await upload(c, pid, c.f2);
    const ids = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), sourceIn: f(0), duration: f(20), withLinkedAudio: false } }, { op: 'add_clip', args: { assetId: asset, start: f(20), sourceIn: f(30), duration: f(20), withLinkedAudio: false } }])).results.map((r: any) => r.output.clipId as string);
    const title = (await tx(c, pid, [{ op: 'add_text', args: { text: 'MM', start: f(0), duration: f(40), style: TITLE_STYLE, transform: { x: 0, y: 0 } } }])).results[0].output.clipId as string;
    const whole = subjectOf({ shape: 'rect', x: 0, y: 0, width: 1.2, height: 1.2 });
    await tx(c, pid, [{ op: 'set_clip_subject', args: { clipId: ids[0], subject: whole } }, { op: 'set_clip_subject', args: { clipId: ids[1], subject: whole } }, { op: 'set_transition', args: { clipId: ids[1], type: 'dissolve', frames: 10 } }, { op: 'set_clip_behind', args: { clipIds: [title], behind: true } }]);
    const off = (await must(c, 'POST', '/projects', { name: 'b15-off', width: 320, height: 180, frameRate: R })).project.id as string;
    const a2 = await upload(c, off, c.f2);
    const ids2 = (await tx(c, off, [{ op: 'add_clip', args: { assetId: a2, start: f(0), sourceIn: f(0), duration: f(20), withLinkedAudio: false } }, { op: 'add_clip', args: { assetId: a2, start: f(20), sourceIn: f(30), duration: f(20), withLinkedAudio: false } }])).results.map((r: any) => r.output.clipId as string);
    await tx(c, off, [{ op: 'add_text', args: { text: 'MM', start: f(0), duration: f(40), style: TITLE_STYLE, transform: { x: 0, y: 0 } } }, { op: 'set_transition', args: { clipId: ids2[1], type: 'dissolve', frames: 10 } }]);
    const bad: string[] = [];
    for (const k of [20, 25, 29]) if (!same(await still(c, pid, k), await still(c, off, k))) bad.push(`frame ${k} (in the transition) is not the title in front`);
    for (const k of [10, 35]) if (same(await still(c, pid, k), await still(c, off, k))) bad.push(`frame ${k} (outside it) has no hole`);
    const rows = framesOf(await issues(c, pid, 'behind_in_transition'));
    const want = Array.from({ length: 10 }, (_, k) => 20 + k);
    if (rows.join() !== want.join()) bad.push(`behind_in_transition lists ${rows.length ? `${rows[0]}…${rows.at(-1)}` : 'nothing'}, want 20…29`);
    return bad.length === 0 ? true : bad.join('; ');
  }),
  B18: () => guard(async () => {
    const c = await setup();
    const s = await sceneF1(c, 'b18');
    const keyOf = async (frame: number) => { const d = await getDoc(c, s.pid); return { d, key: frameKey(d, frame, ctxFor(d)), g: evaluate(d, f(frame)) }; };
    const strip = (g: unknown) => canonical(JSON.parse(JSON.stringify(g, (k, v) => (k === 'subject' ? undefined : v))));
    const a = await keyOf(10);
    await tx(c, s.pid, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: subjectOf(F1_DISC, { feather: 0.004 }) } }]);
    const b = await keyOf(10);
    await tx(c, s.pid, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: subjectOf({ ...F1_DISC, x: 0.126 }, { feather: 0.004 }) } }]);
    const d2 = await keyOf(10);
    const featherChanges = a.key !== b.key, pointChanges = b.key !== d2.key, restSame = strip(a.g) === strip(b.g) && strip(b.g) === strip(d2.g);
    return verdict('B18', featherChanges && pointChanges && restSame, `the key changes with the feather ${featherChanges}, with a moved point ${pointChanges}; the rest of the graph is unchanged ${restSame}`);
  }),
  C2: () => guard(async () => {
    const c = await setup();
    const make = async (name: string, behind: boolean, title = true) => {
      const pid = (await must(c, 'POST', '/projects', { name, width: 640, height: 360, frameRate: R })).project.id as string;
      const a1 = await upload(c, pid, c.f1);
      const pic = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: a1, start: f(0), duration: f(60) } }])).results[0].output.clipId as string;
      // the B-roll: an opaque green picture over the frame's right 240 px, on a second picture track
      const green = path.join(c.art, 'green.png');
      if (!fs.existsSync(green)) ff(['-y', '-f', 'lavfi', '-i', 'color=c=0x00a000:s=240x360', '-frames:v', '1', green]);
      const a2 = await upload(c, pid, green);
      const v2 = (await tx(c, pid, [{ op: 'add_track', args: { kind: 'video', name: 'V2' } }])).results[0].output.trackId as string;
      await tx(c, pid, [{ op: 'add_clip', args: { assetId: a2, trackId: v2, start: f(0), duration: f(60) } }, { op: 'set_clip_subject', args: { clipId: pic, subject: subjectOf(F1_DISC) } }]);
      const d0 = await getDoc(c, pid);
      const green2 = d0.sequences[d0.mainSequenceId]!.tracks.find((t) => t.id === v2)!.clips[0]!.id;
      await tx(c, pid, [{ op: 'set_clip_transform', args: { clipId: green2, transform: { x: 0.3125 } } }]);
      if (title) {
        const t = (await tx(c, pid, [{ op: 'add_text', args: { text: 'MM', start: f(0), duration: f(60), style: TITLE_STYLE, transform: { x: 0.125, y: -0.028 } } }])).results[0].output.clipId as string;
        if (behind) await tx(c, pid, [{ op: 'set_clip_behind', args: { clipIds: [t], behind: true } }]);
      }
      return pid;
    };
    const [on, off, none] = [await make('c2-on', true), await make('c2-off', false), await make('c2-none', false, false)];
    const [a, b, n] = [await still(c, on, 10), await still(c, off, 10), await still(c, none, 10)];
    const mask = diffMask(n, b); // where the title is, over the B-roll and the picture
    let covered = 0, coveredBad = 0, open = 0, openBad = 0;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const dist = Math.hypot(x + 0.5 - 400, y + 0.5 - 170);
      if (!mask[y * a.w + x] || dist > 88) continue;
      if (x >= 402) { covered++; if (!eq3(px(a, x, y), px(b, x, y))) coveredBad++; } // under the opaque B-roll: no hole (the title equals behind off)
      else if (x < 398) { open++; if (!eq3(px(a, x, y), px(n, x, y))) openBad++; } // not covered: the subject cuts the title (the frame equals the one without the title)
    }
    return verdict('C2', covered > 500 && open > 500 && coveredBad === 0 && openBad === 0, `where the opaque B-roll covers the subject ${coveredBad} of ${covered} pixels differ from behind off (want 0); where it does not ${openBad} of ${open} differ from the frame without the title (want 0)`);
  }),
  C5: () => guard(async () => {
    const c = await setup();
    const span = { from: 25, to: 35 };
    const s = await sceneF2(c, 'c5', { markLost: span });
    const off = await sceneF2(c, 'c5-off', { follow: false });
    const d = await getDoc(c, s.pid);
    const track = d.motionTracks[s.mt] as MotionTrack;
    const H = Math.ceil(30 / 3);
    const flags = lossFlags(track, 30, false);
    const front = (k: number) => k - track.from < 0 || k - track.from >= flags.length || flags[k - track.from] === 1;
    const frontFrames = Array.from({ length: 60 }, (_, k) => k).filter(front);
    const runs: number[] = []; let run = 1;
    for (let k = 1; k <= 60; k++) { if (k < 60 && front(k) === front(k - 1)) run++; else { runs.push(run); run = 1; } }
    const bad: string[] = [];
    if (!frontFrames.length || Math.min(...runs) < H + 1) bad.push(`runs of ${runs.join(', ')} frames (shortest ${Math.min(...runs)}, want at least ${H + 1}); ${frontFrames.length} frames in front`);
    for (const k of [5, 12, 50, 58]) if (front(k) || same(await still(c, s.pid, k), await still(c, off.pid, k))) bad.push(`frame ${k} should have the title behind`);
    for (const k of [28, 30, 33]) if (!front(k) || !same(await still(c, s.pid, k), await still(c, off.pid, k))) bad.push(`frame ${k} should have the title in front`);
    const rows = framesOf(await issues(c, s.pid, 'subject_track_loss'));
    if (rows.join() !== frontFrames.join()) bad.push(`subject_track_loss lists ${rows.length} frames, the loss filter says ${frontFrames.length}`);
    return verdict('C5', bad.length === 0, bad.length ? bad.join('; ') : `runs ${runs.join(', ')} (shortest ${Math.min(...runs)}, H+1 = ${H + 1}); in front ${frontFrames[0]}…${frontFrames.at(-1)} (${frontFrames.length} frames); subject_track_loss lists the same ${rows.length}`);
  }),
  C7: () => guard(async () => {
    const c = await setup();
    const exact = async (velocity: boolean) => {
      const pid = (await must(c, 'POST', '/projects', { name: `c7-${velocity}`, width: 320, height: 180, frameRate: R })).project.id as string;
      const asset = await upload(c, pid, c.f2);
      const ids = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), sourceIn: f(0), duration: f(20), withLinkedAudio: false } }, { op: 'add_clip', args: { assetId: asset, start: f(20), sourceIn: f(30), duration: f(20), withLinkedAudio: false } }])).results.map((r: any) => r.output.clipId as string);
      const mt = (await tx(c, pid, [{ op: 'create_motion_track', args: { assetId: asset, kind: 'point', frame: 0, x: 3125, y: 5000 } }])).results[0].output.motionTrackId as string;
      await tx(c, pid, [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: 60 }, (_, k) => ({ frame: k, x: Math.round(((100 + 2 * k) / 320) * 10_000), y: 5000 })) } }]);
      const sub = subjectOf({ shape: 'ellipse', x: 0, y: 0, width: 0.28125, height: 0.5 }, { motionTrackId: mt });
      await tx(c, pid, [{ op: 'set_clip_subject', args: { clipId: ids[0], subject: sub } }, { op: 'set_clip_subject', args: { clipId: ids[1], subject: sub } }, { op: 'set_transition', args: { clipId: ids[1], type: 'dissolve', frames: 10 } }, ...(velocity ? [{ op: 'set_transition_options', args: { clipId: ids[1], velocity: 4 } }] : [])]);
      return getDoc(c, pid);
    };
    const [plain, ramped] = [await exact(false), await exact(true)];
    let exercised = false, mismatches = 0, seen = 0;
    for (let k = 20; k < 30; k++) {
      const gp = evaluate(plain, f(k)), gr = evaluate(ramped, f(k));
      // the two projects have their own clip ids: compare the video layers by their place in the graph (out side, then in side)
      const pv = gp.layers.filter((p) => p.kind === 'video'), rv = gr.layers.filter((p) => p.kind === 'video');
      if (rv.some((l, idx) => pv[idx] && (pv[idx] as typeof l).sourceFrameIndex !== l.sourceFrameIndex)) exercised = true;
      for (const l of gr.layers) {
        if (l.kind !== 'video') continue;
        if (!l.subject) continue;
        const t = Object.values(ramped.motionTracks)[0] as MotionTrack;
        const clip = ramped.sequences[ramped.mainSequenceId]!.tracks.flatMap((tr) => tr.clips).find((cl) => cl.id === l.clipId) as any;
        const want = subjectPolygon('ellipse', subjectPlacement(clip.subject, t, trackSampleAt(t, l.sourceFrameIndex, 0)));
        seen++;
        if (l.subject.active && JSON.stringify(l.subject.polygon) !== JSON.stringify(want)) mismatches++;
      }
    }
    if (seen === 0) return 'no layer of the transition carries a resolved subject (the graph does not give one)';
    if (!exercised) return 'the velocity ramp changed no shown source frame: the check would measure nothing';
    return verdict('C7', seen > 0 && mismatches === 0, `${mismatches} of ${seen} layers of the transition carry a subject that is not the one at their own shown source frame`);
  }),
  C12: () => guard(async () => {
    const c = await setup();
    const s = await sceneF1(c, 'c12', { subject: null, behind: false });
    const points: [number, number][] = [[-0.2, -0.1], [0.3, -0.2], [0.25, 0.3], [-0.15, 0.25]];
    await tx(c, s.pid, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points } } }]);
    const stored = async (id: string, pid: string) => { const d = await getDoc(c, pid); return d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((cl) => cl.id === id) as any; };
    const viaRest = (await stored(s.pic, s.pid)).subject;
    const okRest = viaRest && JSON.stringify({ x: viaRest.x, y: viaRest.y, width: viaRest.width, height: viaRest.height }) === JSON.stringify(polygonBox(viaRest.points)) && viaRest.points.length === 4;
    // MCP: the official SDK client, as proof:agent's outside-client check
    const s2 = await sceneF1(c, 'c12-mcp', { subject: null, behind: false });
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
    const client = new Client({ name: 'behind-proof', version: '0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } } as never);
    await client.connect(new StreamableHTTPClientTransport(new URL(`${c.origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${c.token}` } } }));
    let isError = true;
    try { const r = await client.callTool({ name: 'apply_transaction', arguments: { projectId: s2.pid, ops: [{ op: 'set_clip_subject', args: { clipId: s2.pic, subject: { source: 'shape', shape: 'polygon', points } } }] } }); isError = !!r.isError; } finally { await client.close().catch(() => undefined); }
    const viaMcp = (await stored(s2.pic, s2.pid)).subject;
    const okMcp = !isError && viaMcp && JSON.stringify({ x: viaMcp.x, y: viaMcp.y, width: viaMcp.width, height: viaMcp.height }) === JSON.stringify(polygonBox(viaMcp.points));
    return verdict('C12', okRest && okMcp, `a polygon without a box: from REST stored with the derived box ${!!okRest}; from MCP ${okMcp ? 'stored with the derived box' : isError ? 'refused' : 'stored with another box'}`);
  }),
};
void placed; void sleep;

export const BEHIND_PROOF_RENDER: BehindProofPart = { built: true, checks };

/** Shared with behind-proof.ui.ts (same author): the one server and its helpers. */
export const behindProofKit = { setup, sceneF1, still, tx, getDoc, call, must, decodePng, same, ff };
