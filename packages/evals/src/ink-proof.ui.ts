/**
 * proof:ink — the editor part (builder W3, wave 8 ink): I9, I15, I17 of ink-proof.ts. Imported by the lead's entry point at integration;
 * export `runInkUiProof()`. NOT run by its builder (the lead runs it, one browser at a time, after `pnpm build`).
 *
 * REAL: one server of this process (free 127.0.0.1 port, data in a temporary folder deleted on exit), the editor in Chromium under
 * Playwright, strokes by real mouse events (`page.mouse`), keys by `page.keyboard`; the revision and the document come from the server.
 * SYNTHETIC: the picture is one 160x90 PNG from ffmpeg lavfi, made here and deleted.
 * What each row measures, said exactly:
 * - I9: the revision count and the stored strokes (one new revision, add_ink, 3 strokes), the document projection before and after the
 *   project's own Ctrl+Z, and that Escape after drawing asks first and confirming adds no revision.
 * - I15: the panel's «לא נבדק בעין»; in Hebrew the toolbar's computed direction is rtl and the brush buttons sit to the RIGHT of «ביטול»,
 *   and the overlay (the strokes) stays dir=ltr. The plural forms are the strings test's.
 * - I17: after pen-up the wet canvas has no pixel with alpha, the stage canvas, photographed from the page, changed at the midpoint
 *   of EVERY session stroke, and the stage canvas's OWN pixels (the compositor at frame size: paused = full quality, as I5) equal byte
 *   for byte the server still, at the same frame, of the ghost document: the strokes committed by «סיום» then set to play all with
 *   edit_ink (integration: W3's version compared midpoints only). If the stage never paints, I17 is BLOCKED with that reason, never passed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { creativeProjection } from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { INK_TESTIDS as ID } from '../../../apps/web/src/editor/ink/ink.testids.ts';
import { inkT } from '../../../apps/web/src/editor/ink/ink.strings.ts';

export type InkUiStatus = 'pass' | 'partial' | 'blocked' | 'fail';
export interface InkUiRow { id: 'I9' | 'I15' | 'I17'; status: InkUiStatus; detail: string }

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const tid = (id: string) => `[data-testid="${id}"]`;

interface Ctx { server: RunningServer; browser: Browser; pic: string }
async function api(c: Ctx, p: string, body?: unknown): Promise<any> {
  const r = await fetch(`${c.server.url}/api/v1${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${c.server.auth.tokens.agent}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.json();
}
async function project(c: Ctx, name: string): Promise<string> {
  const pid = (await api(c, '/projects', { name, width: 640, height: 360 })).project.id as string;
  const up: any = await (await fetch(`${c.server.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${c.server.auth.tokens.agent}`, 'x-filename': 'ink-pic.png' }, body: fs.readFileSync(c.pic) })).json();
  await api(c, `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: up.assetId, start: f(0), duration: f(60), withLinkedAudio: false } }] });
  return pid;
}
async function open(c: Ctx, pid: string, lang: 'he' | 'en'): Promise<Page> {
  const ctx = await c.browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  await ctx.addInitScript((l) => { try { localStorage.setItem('pf.lang', l); localStorage.setItem('pf.theme', 'dark'); } catch { /* storage unavailable */ } }, lang);
  const page = await ctx.newPage();
  await page.goto(`${c.server.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-testid=play]')?.getAttribute('data-playing') === 'false');
  return page;
}
const revision = async (c: Ctx, pid: string) => (await api(c, `/projects/${pid}`)).revision as number;
const strokesOf = async (p: Page) => Number(await p.locator(tid(ID.overlay)).getAttribute('data-strokes'));
/** One stroke by the mouse, as a gentle diagonal; returns its midpoint in page coordinates. */
async function stroke(p: Page, k: number): Promise<{ x: number; y: number }> {
  const b = (await p.locator(tid(ID.overlay)).boundingBox())!;
  const a = { x: b.x + b.width * (0.12 + 0.14 * k), y: b.y + b.height * 0.3 }, z = { x: b.x + b.width * (0.2 + 0.14 * k), y: b.y + b.height * 0.7 };
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(z.x, z.y, { steps: 10 }); await p.mouse.up();
  return { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 };
}

async function i9(c: Ctx): Promise<InkUiRow> {
  const pid = await project(c, 'ink-i9');
  const page = await open(c, pid, 'he');
  const problems: string[] = [];
  try {
    const proj = async () => creativeProjection((await api(c, `/projects/${pid}`)).project);
    const r0 = await revision(c, pid), h0 = await proj();
    await page.locator('body').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Shift+D');
    await page.locator(tid(ID.overlay)).waitFor({ timeout: 10000 });
    for (let k = 0; k < 5; k++) await stroke(page, k);
    if ((await strokesOf(page)) !== 5) problems.push(`strokes after five pen-ups: ${await strokesOf(page)}`);
    if ((await revision(c, pid)) !== r0) problems.push('a revision was made before «סיום»');
    await page.keyboard.press('Control+Z'); await page.keyboard.press('Control+Z');
    if ((await strokesOf(page)) !== 3) problems.push(`strokes after two Ctrl+Z: ${await strokesOf(page)}`);
    if ((await revision(c, pid)) !== r0 || (await proj()) !== h0) problems.push('Ctrl+Z reached the project');
    await page.locator(tid(ID.done)).click();
    await page.locator(tid(ID.overlay)).waitFor({ state: 'detached', timeout: 20000 });
    const r1 = await revision(c, pid);
    const doc = (await api(c, `/projects/${pid}`)).project;
    const drawn = Object.values(doc.sequences as Record<string, any>).flatMap((q) => q.tracks.flatMap((t: any) => t.clips)).filter((x: any) => x.type === 'drawn');
    if (r1 !== r0 + 1) problems.push(`revisions after «סיום»: ${r1 - r0}`);
    if (drawn.length !== 1 || drawn[0].drawn.strokes.length !== 3) problems.push(`drawings ${drawn.length}, strokes ${drawn[0]?.drawn?.strokes?.length}`);
    await page.keyboard.press('Control+Z');
    await page.waitForTimeout(800);
    if ((await proj()) !== h0) problems.push('the project Ctrl+Z did not restore the document exactly');
    const r2 = await revision(c, pid);
    await page.keyboard.press('Shift+D');
    await page.locator(tid(ID.overlay)).waitFor({ timeout: 10000 });
    await stroke(page, 0);
    await page.keyboard.press('Escape');
    if ((await page.locator(tid(ID.discardConfirm)).count()) !== 1) problems.push('Escape after drawing did not ask');
    await page.locator(tid(ID.discardYes)).click();
    await page.locator(tid(ID.overlay)).waitFor({ state: 'detached', timeout: 8000 });
    if ((await revision(c, pid)) !== r2) problems.push('confirming the discard added a revision');
    return { id: 'I9', status: problems.length ? 'fail' : 'pass', detail: problems.length ? problems.join('; ') : `one revision (${r0}→${r1}), one drawn clip (made by add_ink) with 3 strokes; project undo exact; discard asked and added no revision` };
  } finally { await page.context().close(); }
}

async function i15(c: Ctx): Promise<InkUiRow> {
  const pid = await project(c, 'ink-i15');
  const problems: string[] = [];
  const page = await open(c, pid, 'he');
  try {
    await page.locator('body').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Shift+D');
    await page.locator(tid(ID.overlay)).waitFor({ timeout: 10000 });
    const geo = await page.evaluate(({ bar, brush, cancel, overlay }) => {
      const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      return { dir: getComputedStyle(q(bar)!).direction, brushX: q(brush)!.getBoundingClientRect().x, cancelX: q(cancel)!.getBoundingClientRect().x, overlayDir: q(overlay)!.getAttribute('dir') };
    }, { bar: ID.toolbar, brush: ID.brushMarker, cancel: ID.cancel, overlay: ID.overlay });
    if (geo.dir !== 'rtl') problems.push(`toolbar direction ${geo.dir}`);
    if (!(geo.brushX > geo.cancelX)) problems.push(`the brush button is not to the right of «ביטול» (${Math.round(geo.brushX)} vs ${Math.round(geo.cancelX)})`);
    if (geo.overlayDir !== 'ltr') problems.push(`the drawing surface is dir=${geo.overlayDir}: strokes would mirror`);
    await stroke(page, 0);
    await page.locator(tid(ID.done)).click();
    await page.locator(tid(ID.overlay)).waitFor({ state: 'detached', timeout: 20000 });
    // select the drawing: click it on the timeline
    await page.locator('[data-testid^="clip-"]').first().click({ timeout: 8000 }).catch(() => undefined);
    const clipId = Object.values((await api(c, `/projects/${pid}`)).project.sequences as Record<string, any>).flatMap((q) => q.tracks.flatMap((t: any) => t.clips)).find((x: any) => x.type === 'drawn')?.id as string | undefined;
    if (clipId) await page.locator(`[data-testid="clip-${clipId}"]`).first().click({ timeout: 8000 }).catch(() => undefined);
    const panel = await page.locator(tid(ID.panel)).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    const text = panel ? await page.locator(tid(ID.notLooked)).first().innerText().catch(() => '') : '';
    if (text !== inkT('he')('notLooked')) problems.push(`the panel chip is «${text}» (panel shown: ${panel}; the clip may need the drawing's tab to be opened)`);
    return { id: 'I15', status: problems.length ? 'fail' : 'pass', detail: problems.length ? problems.join('; ') : 'toolbar rtl with the brush buttons right of «ביטול», the surface dir=ltr, the panel chip «לא נבדק בעין» (the a11y states ink-mode, ink-discard-confirm are in audit:a11y, plural forms in the strings test)' };
  } finally { await page.context().close(); }
}

async function i17(c: Ctx): Promise<InkUiRow> {
  const pid = await project(c, 'ink-i17');
  const page = await open(c, pid, 'he');
  try {
    await page.locator('body').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Shift+D');
    await page.locator(tid(ID.overlay)).waitFor({ timeout: 10000 });
    const stage = page.locator('[data-testid=preview]');
    const sb = (await stage.boundingBox())!;
    const shot = async () => (await stage.screenshot()).toString('base64');
    const before = await shot();
    const mids: { x: number; y: number }[] = [];
    for (let k = 0; k < 3; k++) mids.push(await stroke(page, k));
    const wetAlpha = await page.evaluate((id) => { const cv = document.querySelector(`[data-testid="${id}"]`) as HTMLCanvasElement; const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }, ID.wet);
    // the stage's own pixels (the compositor at frame size, paused = full quality) once they stop changing after the last pen-up
    const settled = await page.evaluate(async () => {
      const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
      const read = () => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
      const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
      let last = read();
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const now = read();
        if (cv.dataset.quality === 'full' && same(now, last)) { (globalThis as any).__inkGhost = { data: Array.from(now), w: cv.width, h: cv.height, frame: cv.dataset.frame }; return { ok: true, w: cv.width, h: cv.height, frame: cv.dataset.frame ?? null }; }
        last = now;
      }
      return { ok: false, w: cv.width, h: cv.height, frame: cv.dataset.frame ?? null };
    });
    const after = await shot();
    const changed = await page.evaluate(async ({ a, b, pts, w, h }) => {
      const load = async (s: string) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const cv = new OffscreenCanvas(bm.width, bm.height); const cx = cv.getContext('2d')!; cx.drawImage(bm, 0, 0); return { cx, w: bm.width, h: bm.height }; };
      const A = await load(a), B = await load(b);
      return pts.map((p: { x: number; y: number }) => { const x = Math.round((p.x / w) * A.w), y = Math.round((p.y / h) * A.h); const pa = A.cx.getImageData(x, y, 1, 1).data, pb = B.cx.getImageData(x, y, 1, 1).data; return { d: Math.abs(pa[0]! - pb[0]!) + Math.abs(pa[1]! - pb[1]!) + Math.abs(pa[2]! - pb[2]!), after: [pb[0], pb[1], pb[2]] }; });
    }, { a: before, b: after, pts: mids.map((m) => ({ x: m.x - sb.x, y: m.y - sb.y })), w: sb.width, h: sb.height });
    const allSame = changed.every((x) => x.d === 0);
    if (allSame && wetAlpha === 0) return { id: 'I17', status: 'blocked', detail: 'the stage canvas did not change at any stroke: this headless Chromium did not paint the preview; nothing was measured about the ghost' };
    const problems: string[] = [];
    if (wetAlpha !== 0) problems.push(`${wetAlpha} wet pixels with alpha after pen-up`);
    const missing = changed.map((x, i) => (x.d < 60 ? i : -1)).filter((i) => i >= 0);
    if (missing.length) problems.push(`no ink at the midpoint of stroke(s) ${missing.join(', ')} (change per point ${changed.map((x) => x.d).join(', ')})`);
    if (!settled.ok) problems.push(`the stage did not settle at full quality within 16 s (frame ${settled.frame}, ${settled.w}x${settled.h})`);
    // the compositor's still of the ghost document: the same strokes committed by «סיום», then play all (what the ghost is), at the stage's frame
    await page.locator(tid(ID.done)).click();
    await page.locator(tid(ID.overlay)).waitFor({ state: 'detached', timeout: 20000 });
    const doc = (await api(c, `/projects/${pid}`)).project;
    const drawn = Object.values(doc.sequences as Record<string, any>).flatMap((q) => q.tracks.flatMap((t: any) => t.clips)).filter((x: any) => x.type === 'drawn');
    if (drawn.length !== 1 || drawn[0].drawn.strokes.length !== 3) problems.push(`after «סיום»: ${drawn.length} drawings, ${drawn[0]?.drawn?.strokes?.length} strokes (wanted 1 and 3)`);
    let compare = 'not compared';
    if (settled.ok && drawn.length === 1) {
      const ed = await api(c, `/projects/${pid}/transactions`, { ops: [{ op: 'edit_ink', args: { clipId: drawn[0].id, play: 'all' } }] });
      if (!Array.isArray(ed.results)) problems.push(`edit_ink play all was refused: ${JSON.stringify(ed).slice(0, 200)}`);
      const r = await page.evaluate(async ({ p, token }) => {
        const g = (globalThis as any).__inkGhost as { data: number[]; w: number; h: number; frame: string };
        const res = await fetch(`/api/v1/projects/${p}/frame?index=${g.frame}`, { headers: { authorization: `Bearer ${token}` } });
        if (!res.ok) return { size: `still answered ${res.status}`, diff: -1, inked: 0, total: 0 };
        const bmp = await createImageBitmap(await res.blob());
        if (bmp.width !== g.w || bmp.height !== g.h) return { size: `${bmp.width}x${bmp.height} vs ${g.w}x${g.h}`, diff: -1, inked: 0, total: 0 };
        const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        o.drawImage(bmp, 0, 0);
        const a = o.getImageData(0, 0, bmp.width, bmp.height).data;
        let diff = 0, inked = 0;
        for (let i = 0; i < a.length; i++) if (a[i] !== g.data[i]) diff++;
        // pixels of the still that are not the plain picture colour (0x1d3557): the ink the comparison is about
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - 0x1d) + Math.abs(a[i + 1]! - 0x35) + Math.abs(a[i + 2]! - 0x57) > 30) inked++;
        return { size: '', diff, inked, total: a.length / 4 };
      }, { p: pid, token: c.server.auth.tokens.agent });
      compare = r.diff < 0 ? r.size : `${r.diff} differing bytes of ${r.total * 4}; ${r.inked} inked pixels in the still`;
      if (r.diff !== 0) problems.push(`the stage after pen-up differs from the compositor's still of the ghost document (frame ${settled.frame}): ${compare}`);
      if (r.diff === 0 && r.inked === 0) problems.push('the still of the ghost document holds no ink, so equality says nothing');
    }
    return { id: 'I17', status: problems.length ? 'fail' : 'pass', detail: problems.length ? problems.join('; ') : `wet canvas empty after pen-up; the stage changed at the midpoint of all 3 session strokes (change ${changed.map((x) => x.d).join(', ')} of 765); the stage's pixels (${settled.w}x${settled.h}, frame ${settled.frame}, full quality) equal the compositor's still of the ghost document (the committed strokes with play all) byte for byte: ${compare}` };
  } finally { await page.context().close(); }
}

export async function runInkUiProof(): Promise<InkUiRow[]> {
  const art = fs.mkdtempSync(path.join(os.tmpdir(), `pf-ink-ui-${process.pid}-`));
  let server: RunningServer | null = null, browser: Browser | null = null;
  try {
    const pic = path.join(art, 'ink-pic.png');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x1d3557:s=160x90', '-frames:v', '1', pic]);
    server = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(art, 'data'), backupDir: null, libraryDir: null });
    browser = await chromium.launch();
    const c: Ctx = { server, browser, pic };
    const rows: InkUiRow[] = [];
    for (const [id, run] of [['I9', i9], ['I15', i15], ['I17', i17]] as const) {
      try { rows.push(await run(c)); } catch (e) { rows.push({ id, status: 'fail', detail: `threw: ${String((e as Error)?.message ?? e).slice(0, 300)}` }); }
    }
    return rows;
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    try { fs.rmSync(art, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

// run alone: prints the three rows
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  void runInkUiProof().then((rows) => { for (const r of rows) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.id} ${r.detail}`); process.exitCode = rows.every((r) => r.status === 'pass' || r.status === 'partial') ? 0 : 1; });
}
