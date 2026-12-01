/**
 * proof:grade, part «scopes» (W3: G13–G18; grade-proof.ts GRADE_CHECKS). Headless Chromium against the REAL server and the BUILT web
 * app (`pnpm build` first), on SYNTHETIC fixtures made here as raw rgb24 bytes turned into PNGs by `ffmpeg -f rawvideo` (exact), 512×320,
 * and a 3 s testsrc clip (F5); every file is deleted at the end. NOT RUN by its author (no web bundle in the builder's worktree):
 * written against the real test ids for the integrator. Nobody looks at a picture: every check is a measurement of elements.
 * Known gaps, said here and not hidden: G16 compares the scope numbers and the server's `render_frame` PNG with zebra on and off; it
 * does not export a file (the overlay is a DOM canvas outside the picture the compositor draws, which is what the check measures).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer, type RunningServer } from '@pulseframe/server';
import type { GradeProofPart } from './grade-proof.ts';
import { setWorkspace } from './editor-ui.ts';
import { SCOPE_TESTIDS as SID } from '../../../apps/web/src/editor/grade/grade.testids.ts';
import { chromaOf, VEC_TARGETS } from '../../../apps/web/src/editor/grade/scopeMarks.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const R = { num: 30, den: 1 };
const W = 512, H = 320;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (get: () => Promise<boolean>, ms = 10000) => { const t = Date.now(); for (;;) { if (await get()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };

interface Ctx { s: RunningServer; browser: Browser; dir: string; agent: Record<string, string> }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) throw new Error('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-grade-scopes-'));
    const s = await startServer({ port: 0, dataDir: path.join(dir, 'data') });
    return { s, browser: await chromium.launch(), dir, agent: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } };
  })();
  return ctxP;
}
async function teardown() {
  if (!ctxP) return;
  const c = await ctxP; ctxP = null;
  await c.browser.close().catch(() => undefined);
  await c.s.close().catch(() => undefined);
  fs.rmSync(c.dir, { recursive: true, force: true });
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.agent, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};

/** A W×H picture from a per-pixel function, as a PNG made by ffmpeg from raw rgb24 (exact). */
function png(c: Ctx, name: string, px: (x: number, y: number) => [number, number, number]): string {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(px(x, y), (y * W + x) * 3);
  const out = path.join(c.dir, `${name}.png`);
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', out], { input: raw });
  return out;
}
const F2 = (c: Ctx) => png(c, 'f2', (x) => { const k = Math.floor(x / 64); return k < 6 ? [...VEC_TARGETS[k]!.rgb] as [number, number, number] : k === 6 ? [0, 0, 0] : [128, 128, 128]; });
const F3_VALUES = [255, 252, 250, 0, 4, 6];
const F3 = (c: Ctx) => png(c, 'f3', (x, y) => { const col = Math.floor((x - 16) / 80), inRow = y >= 112 && y < 208; const k = x >= 16 + col * 80 && x < 16 + col * 80 + 64 && col >= 0 && col < 6 && inRow ? F3_VALUES[col]! : 128; return [k, k, k]; });
const F4 = (c: Ctx) => png(c, 'f4', (x) => (x < W / 2 ? [255, 0, 0] : [0, 0, 255]));
function f5(c: Ctx): string {
  const out = path.join(c.dir, 'f5.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${W}x${H}:rate=30:duration=3`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', out]);
  return out;
}

/** A project whose one clip is the file (a still held for `frames` frames, or the clip), opened in the editor in the Colour workspace. */
async function open(c: Ctx, name: string, file: string, frames: number, lang: 'he' | 'en' = 'he', video = false) {
  const pid = (await call(c, 'POST', '/projects', { name, width: W, height: H, frameRate: R })).body.project.id as string;
  const up = await fetch(`${c.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...c.agent, 'x-filename': path.basename(file) }, body: fs.readFileSync(file) });
  const asset = ((await up.json()) as any).assetId as string;
  const r = await call(c, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: asset, start: T.frameTime(0, R), duration: T.frameTime(frames, R), withLinkedAudio: false } }] });
  if (r.status !== 200) throw new Error(`add_clip: ${JSON.stringify(r.body).slice(0, 300)}`);
  void video;
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f'); // tsx/esbuild wraps functions passed to the page with __name
  await ctx.addInitScript(({ l }) => { try { localStorage.setItem('pf.lang', l); localStorage.removeItem('pf.zebra.v1'); } catch { /* storage unavailable */ } }, { l: lang });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 1, undefined, { timeout: 15000 });
  await setWorkspace(page, 'color');
  await page.getByTestId('scopes').waitFor({ timeout: 10000 });
  await until(() => page.evaluate(() => { const s = document.querySelector('[data-testid=scopes]') as HTMLElement | null; return !!s?.dataset.mean && s.dataset.frame === (document.querySelector('[data-testid=preview]') as HTMLElement).dataset.frame; }));
  return { pid, page, close: () => ctx.close() };
}
const scopeNumbers = (page: Page) => page.getByTestId('scopes').evaluate((el) => { const d = (el as HTMLElement).dataset; return { min: d.min, max: d.max, mean: d.mean, crushed: d.crushed, clipped: d.clipped, saturation: d.saturation, targets: d.targets, frame: d.frame }; });

async function g13(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'g13', F2(c), 30);
  try {
    const n = await scopeNumbers(p.page);
    const h = Math.max(1, Math.round((192 * H) / W)), expect = (192 * h) / 8; // each bar is an eighth of the 192-wide copy the scopes read
    const shares = (n.targets ?? '').split(',').map(Number).map((v) => v / expect);
    if (shares.length !== 6 || shares.some((v) => !Number.isFinite(v))) return `no target counts on the scopes (data-targets=${n.targets})`;
    const low = shares.map((v, k) => [VEC_TARGETS[k]!.letter, v] as const).filter(([, v]) => v < 0.95);
    for (const [name, rgb] of [['grey', [128, 128, 128]], ['black', [0, 0, 0]]] as const) {
      const { cb, cr } = chromaOf(rgb[0], rgb[1], rgb[2]);
      if (Math.hypot(cb, cr) > 1e-9) return `${name} is not at the vectorscope's centre (${cb}, ${cr})`;
    }
    if (low.length) return `targets below 95 % of their bar's share: ${low.map(([l, v]) => `${l} ${(v * 100).toFixed(1)} %`).join(', ')} (all measured: ${shares.map((v) => (v * 100).toFixed(1)).join(', ')})`;
    console.log(`G13 measured shares (R Yl G Cy B Mg): ${shares.map((v) => (v * 100).toFixed(1) + ' %').join(' ')}`);
    return true;
  } finally { await p.close(); }
}

async function g14(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'g14', F4(c), 30);
  try {
    // rows: value 255 is the top row (0), value 0 the bottom row (95); panels are 64 columns each: red, green, blue
    const ink = await p.page.getByTestId(SID.parade).evaluate((el) => {
      const cv = el as HTMLCanvasElement, d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height);
      const rowsAt = (x: number) => { const rows: number[] = []; for (let y = 0; y < cv.height; y++) if (d.data[(y * cv.width + x) * 4 + 3]! > 0) rows.push(y); return rows; };
      return { w: cv.width, h: cv.height, cols: Array.from({ length: cv.width }, (_, x) => rowsAt(x)) };
    });
    const top = [0], bottom = [ink.h - 1];
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (let px = 0; px < 64; px++) {
      const left = px <= 30, right = px >= 34; // the middle columns blend at the picture's centre after the downscale
      if (!left && !right) continue;
      if (!same(ink.cols[px]!, left ? top : bottom)) return `red panel column ${px}: rows ${ink.cols[px]!.join(',')} (want ${left ? 'only 255' : 'only 0'})`;
      if (!same(ink.cols[64 + px]!, bottom)) return `green panel column ${px}: rows ${ink.cols[64 + px]!.join(',')} (want only 0)`;
      if (!same(ink.cols[128 + px]!, left ? bottom : top)) return `blue panel column ${px}: rows ${ink.cols[128 + px]!.join(',')} (want ${left ? 'only 0' : 'only 255'})`;
    }
    return true;
  } finally { await p.close(); }
}

const turnZebraOn = async (page: Page) => { await page.getByTestId(SID.zebraToggle).check(); await page.getByTestId(SID.overlay).waitFor({ timeout: 5000 }); };
const overlayCounts = (page: Page) => page.getByTestId(SID.overlay).evaluate((el) => { const d = (el as HTMLElement).dataset; return { clipped: d.clippedPx, crushed: d.crushedPx, frame: d.frame, width: (el as HTMLCanvasElement).width }; });

async function g15(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'g15', F3(c), 30);
  try {
    await turnZebraOn(p.page);
    if (!(await until(async () => (await overlayCounts(p.page)).clipped !== undefined))) return 'the overlay never reported counts while paused';
    const o = await overlayCounts(p.page), area = 64 * 96;
    if (o.width !== W) return `overlay is ${o.width} wide, the picture ${W}`;
    if (Number(o.clipped) !== 2 * area || Number(o.crushed) !== 2 * area) return `clipped ${o.clipped} (want ${2 * area}), crushed ${o.crushed} (want ${2 * area}); 250 and 6 must not be marked`;
    return true;
  } finally { await p.close(); }
}

async function g16(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'g16', f5(c), 90, 'he', true);
  try {
    const page = p.page;
    const sha = async () => createHash('sha256').update(Buffer.from(await (await fetch(`${c.s.url}/api/v1/projects/${p.pid}/frame?index=10`, { headers: c.agent })).arrayBuffer())).digest('hex');
    const off = { numbers: await scopeNumbers(page), still: await sha() };
    await turnZebraOn(page);
    await until(async () => (await overlayCounts(page)).clipped !== undefined);
    const on = { numbers: await scopeNumbers(page), still: await sha() };
    if (JSON.stringify(off.numbers) !== JSON.stringify(on.numbers)) return `the scope numbers changed with zebra on: ${JSON.stringify(off.numbers)} vs ${JSON.stringify(on.numbers)}`;
    if (off.still !== on.still) return 'render_frame bytes changed with zebra on';
    // while playing: the chip says it, no pixel is drawn
    await page.getByTestId('play').click();
    // the play state the overlay reads is data-playing (a 320-line project plays at full quality, so data-quality never says draft here)
    const playing = async () => (await page.getByTestId('preview').getAttribute('data-playing')) === 'true';
    const draftSeen = await until(playing, 5000);
    let drawn = 0, noteOk = true;
    if (draftSeen) {
      for (let i = 0; i < 6; i++) {
        await sleep(150);
        if (!(await playing())) continue;
        const r = await page.getByTestId(SID.overlay).evaluate((el) => { const cv = el as HTMLCanvasElement, d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) n++; return n; });
        drawn += r;
        noteOk &&= (await page.getByTestId(SID.overlayNote).innerText()).includes('זברה מוצגת כשהניגון עוצר');
      }
    }
    await page.getByTestId('play').click();
    if (!draftSeen) return 'the preview never reached data-playing=true while playing, so the paused-only rule could not be measured';
    if (drawn) return `${drawn} overlay pixels were drawn while playing`;
    if (!noteOk) return 'the chip did not say «זברה מוצגת כשהניגון עוצר» while playing';
    await setWorkspace(page, 'pro');
    if (await page.getByTestId(SID.overlay).count()) return 'the overlay exists outside the Colour workspace';
    return true;
  } finally { await p.close(); }
}

async function g17(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'g17', f5(c), 90, 'he', true);
  try {
    const page = p.page;
    // paused: five seeks give five updates and the numbers belong to the frame shown
    const count = async () => Number((await page.getByTestId('scopes').getAttribute('data-scope-count')) ?? 0);
    // the ruler is wider than the 3 s clip (it ends where the timeline does), so the seeks are placed by the clip's own box: a click
    // past the clip's end seeks to the last frame again, which draws nothing new and rightly gives no update
    const box = (await page.getByTestId('ruler').boundingBox())!, clip = (await page.locator('.clip').first().boundingBox())!;
    const before = await count();
    for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const c0 = await count();
      await page.getByTestId('ruler').click({ position: { x: clip.x - box.x + clip.width * f, y: 5 } });
      if (!(await until(async () => (await count()) > c0, 5000))) return `a seek at ${f} gave no scope update (frame ${await page.getByTestId('preview').getAttribute('data-frame')}, count ${c0})`;
      await until(async () => (await scopeNumbers(page)).frame === (await page.getByTestId('preview').getAttribute('data-frame')), 3000);
    }
    const paused = (await count()) - before;
    if (paused < 5) return `paused: five seeks gave ${paused} updates`;
    if ((await scopeNumbers(page)).frame !== (await page.getByTestId('preview').getAttribute('data-frame'))) return 'the scope numbers do not belong to the frame shown';
    // playing for 2 s: updates within ±1 of the data-frame changes / 6
    await page.getByTestId('preview').evaluate((el) => { const w = window as any; w.__pfFrames = 0; let last = (el as HTMLElement).dataset.frame; w.__pfMo = new MutationObserver(() => { const f = (el as HTMLElement).dataset.frame; if (f !== last && (el as HTMLElement).dataset.playing === 'true') w.__pfFrames++; last = f; }); w.__pfMo.observe(el, { attributes: true, attributeFilter: ['data-frame'] }); });
    await page.getByTestId('ruler').click({ position: { x: 1, y: 5 } });
    await sleep(300);
    const c0 = await count();
    await page.getByTestId('play').click();
    await sleep(2000);
    await page.getByTestId('play').click();
    await sleep(300);
    const changes = await page.evaluate(() => (window as any).__pfFrames as number), updates = (await count()) - c0;
    if (changes < 6) return `only ${changes} frame changes were seen while playing; the throttle could not be measured`;
    if (Math.abs(updates - changes / 6) > 1.5) return `playing: ${updates} scope updates for ${changes} frame changes (want ${(changes / 6).toFixed(1)} ± 1; one more may be the pause's full-quality pass)`;
    return true;
  } finally { await p.close(); }
}

async function g18(): Promise<true | string> {
  const c = await setup();
  for (const lang of ['he', 'en'] as const) {
    const p = await open(c, `g18-${lang}`, F2(c), 30, lang);
    try {
      const txt = (id: string) => p.page.getByTestId(id).innerText().catch(() => '');
      const parade = await p.page.getByTestId(SID.parade).evaluate((el) => `${el.getAttribute('aria-label') ?? ''} ${el.closest('figure')?.querySelector('figcaption')?.textContent ?? ''}`);
      const hist = await txt('scope-histogram-legend'), vec = await txt(SID.vecLegend), skin = await txt(SID.skinNote);
      const words = lang === 'he' ? ['אדום', 'ירוק', 'כחול'] : ['Red', 'Green', 'Blue'];
      if (!words.every((w) => parade.includes(w))) return `${lang}: the parade's legend lacks a channel word: ${parade}`;
      if (!words.every((w) => hist.includes(w)) || !['R', 'G', 'B'].every((l) => hist.includes(l))) return `${lang}: the histogram's legend lacks the letters or their words: ${hist}`;
      if (!VEC_TARGETS.every((t) => vec.includes(t.letter))) return `${lang}: the vectorscope legend lacks a target letter: ${vec}`;
      if (!skin.trim()) return `${lang}: the skin-line note is missing`;
      if (/\d/.test(skin) || /\d/.test(vec.replace(/75/, ''))) return `${lang}: a number about the skin line is shown`;
      if (/(good|bad|healthy|correct|נכון|תקין|טוב)/i.test(skin)) return `${lang}: the skin-line note judges`;
    } finally { await p.close(); }
  }
  return true;
}

export const GRADE_PROOF_SCOPES: GradeProofPart = {
  built: true,
  checks: {
    G13: g13, G14: g14, G15: g15, G16: g16, G17: g17,
    G18: async () => { try { return await g18(); } finally { await teardown(); } },
  },
};

// This part alone: `tsx --import ./packages/evals/src/proof-mode.ts packages/evals/src/grade-proof.scopes.ts [G14 G16 …]` (no ids: all, in order).
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const only = process.argv.slice(2);
  let failed = 0;
  for (const [id, run] of Object.entries(GRADE_PROOF_SCOPES.checks)) {
    if (only.length && !only.includes(id)) continue;
    const r = await run().catch((e: unknown) => `threw: ${String((e as Error)?.message ?? e)}`);
    if (r === true) console.log(`PASS ${id}`); else { failed++; console.log(`FAIL ${id}: ${r}`); }
  }
  await teardown();
  console.log(failed ? `grade-proof scopes: ${failed} failed` : 'grade-proof scopes: all passed');
  process.exit(failed ? 1 : 0);
}
