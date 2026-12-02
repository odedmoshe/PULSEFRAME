/**
 * proof:subject, part ui (W3): checks 13 and 15 of subject-proof.ts, in headless Chromium against the REAL server and the BUILT web app
 * (`pnpm build` first), on a SYNTHETIC fixture (the barcode clip of packages/fixtures, 320x180) made at run time and deleted. One sample each.
 * WRITTEN AGAINST THE REAL ROUTES (set_variant_keyframes, the plan route behind the «עקבו אחרי הדמות» button, the still route with ?variant=):
 * it needs W1's op and W2's planner, which were not in the author's worktree, so the author did NOT run it. Nothing here looks or listens:
 * it measures elements, document hashes, key times and bytes. The framing it asks for is a rule of thumb; nobody has looked at it.
 *   13  the paused editor preview of a keyed 9:16 frame equals the server's still of the same format and frame, byte for byte (same size).
 *   15  «עקבו אחרי הדמות» commits ONE transaction and one Ctrl+Z restores the document hash; the key strip in the format view shows the
 *       format's keys (read-only); TWO successive drags of the picture at two playhead frames each add one key and the planned keys
 *       survive both (C6); «ביטול העקיבה» clears them; Tab to the row and Enter plans; the row starts on the right in Hebrew (RTL), on the
 *       left in English, and the focus stays where it was.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { canonical, findClip, type ProjectDocument } from '@pulseframe/core';
import { generateBarcodeFixture } from '@pulseframe/fixtures';
import { startServer, type RunningServer } from '@pulseframe/server';
import { SUBJECT_TESTIDS as ID } from '../../../apps/web/src/editor/subject/subject.testids.ts';
import { seekTo } from './seek.ts';
import type { SubjectProofRow } from './subject-proof.ts';
import { settleImports } from './settle-understand.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const frameOf = (t: T.RationalTime) => T.frameIndexAt(t, R);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Ctx { s: RunningServer; browser: Browser; art: string; closed: boolean; agent: Record<string, string> }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) throw new Error('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-subj-ui-'));
    const s = await startServer({ port: 0, dataDir: path.join(art, 'data') });
    await generateBarcodeFixture({ out: path.join(art, 'sea.mp4'), width: 320, height: 180, frames: 90 });
    return { s, browser: await chromium.launch(), art, closed: false, agent: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } };
  })();
  return ctxP;
}
async function teardown() {
  if (!ctxP) return;
  const c = await ctxP;
  if (c.closed) return;
  c.closed = true;
  await c.browser.close().catch(() => undefined);
  await c.s.close().catch(() => undefined);
  fs.rmSync(c.art, { recursive: true, force: true });
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.agent, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const tx = async (c: Ctx, pid: string, ops: unknown[]) => { const r = await call(c, 'POST', `/projects/${pid}/transactions`, { ops }); if (r.status !== 200) throw new Error(`transaction failed: ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const getDoc = async (c: Ctx, pid: string): Promise<{ doc: ProjectDocument; revision: number }> => { const r = await call(c, 'GET', `/projects/${pid}`); return { doc: r.body.project, revision: r.body.revision }; };
const until = async (get: () => Promise<boolean>, ms = 10000) => { const t = Date.now(); for (;;) { if (await get()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };

type Keys = Record<string, { time: T.RationalTime; value: number; easing: string }[]>;
const keysOf = (doc: ProjectDocument, variantId: string, clipId: string): Keys => ((doc.variants[variantId]?.overrides[clipId] as { keyframes?: Keys } | undefined)?.keyframes ?? {});
const total = (k: Keys) => Object.values(k).reduce((n, l) => n + l.length, 0);

/** One 90-frame clip, a hand track on its picture (every frame set) that moves right across the frame (the plan reads it), a 9:16 format; the editor open in the format view. */
async function open(c: Ctx, lang: 'he' | 'en', name: string) {
  const pid = (await call(c, 'POST', '/projects', { name, width: 320, height: 180, frameRate: R })).body.project.id as string;
  const up = await fetch(`${c.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...c.agent, 'x-filename': 'sea.mp4' }, body: fs.readFileSync(path.join(c.art, 'sea.mp4')) }); await settleImports({ origin: c.s.url, headers: c.agent }, pid);
  const asset = ((await up.json()) as any).assetId as string;
  const clip = (await tx(c, pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(90), withLinkedAudio: false } }])).results[0].output.clipId as string;
  const variant = (await tx(c, pid, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }])).results[0].output.variantId as string;
  const mt = (await tx(c, pid, [{ op: 'create_motion_track', args: { assetId: asset, kind: 'point', frame: 0, x: 3500, y: 5000 } }])).results[0].output.motionTrackId as string;
  // every frame set (90 ≤ MAX_SET_SAMPLES): a sparse hand track (a few set frames, unknown between) is lost for the planner, as for the shorts
  // planner (core lossFlags dilates unknown frames), so the plan would hold the centre and write no keys
  await tx(c, pid, [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: 90 }, (_, frame) => ({ frame, x: Math.round(3500 + (frame * 3000) / 89), y: 5000 })) } }]);
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f'); // tsx/esbuild helper referenced by functions passed to page.evaluate (as a11y-audit.ts does)
  await ctx.addInitScript(({ l }) => { try { localStorage.setItem('pf.lang', l); } catch { /* storage unavailable */ } }, { l: lang });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click();
  await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 1, undefined, { timeout: 15000 });
  await page.locator(`[data-testid=format-chip][data-variant-id="${variant}"]`).click();
  await page.getByTestId('format-badge').waitFor();
  await page.locator(`.clip[data-clip-id="${clip}"]`).click();
  return { pid, clip, variant, page, close: () => ctx.close() };
}

async function check13(): Promise<true | string> {
  const c = await setup();
  const p = await open(c, 'en', 'subj-13');
  try {
    const k = (frame: number, value: number) => ({ time: f(frame), value, easing: 'linear' });
    await tx(c, p.pid, [{ op: 'set_variant_keyframes', args: { variantId: p.variant, clipId: p.clip, keys: { x: [k(0, -0.3), k(45, 0), k(89, 0.3)] } } }]);
    await seekTo(p.page, 20);
    // the stage's own pixels once the paused picture is at full quality and has stopped changing
    const shown = await p.page.evaluate(async () => {
      const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
      const read = () => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
      let last = read();
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const now = read();
        let same = now.length === last.length;
        for (let j = 0; same && j < now.length; j++) if (now[j] !== last[j]) same = false;
        if (cv.dataset.quality === 'full' && same) { (globalThis as any).__subjShown = Array.from(now); return { ok: true, w: cv.width, h: cv.height, frame: cv.dataset.frame ?? null }; }
        last = now;
      }
      return { ok: false, w: cv.width, h: cv.height, frame: cv.dataset.frame ?? null };
    });
    if (!shown.ok) return `the stage did not settle at full quality within 16 s (frame ${shown.frame}, ${shown.w}x${shown.h})`;
    const r = await p.page.evaluate(async ({ pid, variant, frame, token }) => {
      const res = await fetch(`/api/v1/projects/${pid}/frame?index=${frame}&variant=${variant}`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) return { size: `still answered ${res.status}`, diff: -1 };
      const bmp = await createImageBitmap(await res.blob());
      const mine = (globalThis as any).__subjShown as number[];
      if (bmp.width * bmp.height * 4 !== mine.length) return { size: `${bmp.width}x${bmp.height} against ${mine.length / 4} pixels on the stage`, diff: -1 };
      const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      o.drawImage(bmp, 0, 0);
      const a = o.getImageData(0, 0, bmp.width, bmp.height).data;
      let diff = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== mine[i]) diff++;
      return { size: '', diff };
    }, { pid: p.pid, variant: p.variant, frame: Number(shown.frame ?? 20), token: c.s.auth.tokens.agent });
    if (r.diff < 0) return `not comparable: ${r.size}`;
    return r.diff === 0 ? true : `${r.diff} differing bytes between the stage (${shown.w}x${shown.h}, frame ${shown.frame}) and the server's still of the keyed 9:16 format`;
  } finally { await p.close(); }
}

const drag = async (page: Page, dx: number, dy: number) => {
  await page.getByTestId('canvas-handles').waitFor();
  const mv = page.locator('[data-testid=canvas-handles] [data-handle=move]');
  const mb = (await mv.boundingBox())!;
  await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.mouse.down();
  await page.mouse.move(mb.x + mb.width / 2 + dx, mb.y + mb.height / 2 + dy, { steps: 6 });
  await page.mouse.up();
};

async function check15Lang(c: Ctx, lang: 'he' | 'en'): Promise<true | string> {
  const p = await open(c, lang, `subj-15-${lang}`);
  const L = (m: string) => `${lang}: ${m}`;
  try {
    const rows = async () => (await getDoc(c, p.pid));
    await p.page.getByTestId(ID.row).waitFor({ timeout: 8000 });
    // RTL layout: the row's first control is on the right in Hebrew, on the left in English
    // (the row may wrap onto a second line in a narrow stage head, so the test is the row's own start edge, not the order of two boxes)
    const fb = (await p.page.getByTestId(ID.follow).boundingBox())!, rb = (await p.page.getByTestId(ID.row).boundingBox())!;
    const dir = await p.page.getByTestId(ID.row).evaluate((e) => getComputedStyle(e).direction);
    const startGap = lang === 'he' ? (rb.x + rb.width) - (fb.x + fb.width) : fb.x - rb.x;
    if (dir !== (lang === 'he' ? 'rtl' : 'ltr') || Math.abs(startGap) > 2) return L(`the row does not start on the ${lang === 'he' ? 'right' : 'left'} (direction ${dir}; follow ${Math.round(fb.x)}..${Math.round(fb.x + fb.width)}, row ${Math.round(rb.x)}..${Math.round(rb.x + rb.width)})`);
    const before = await rows();
    // keyboard path: Tab from the viewed format's chip to the row, Enter. The focus stays on the button afterwards.
    await p.page.getByTestId('format-badge').focus();
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) { await p.page.keyboard.press('Tab'); reached = await p.page.evaluate((id) => (document.activeElement as HTMLElement | null)?.dataset.testid === id, ID.follow); }
    if (!reached) return L('Tab never reached «עקבו אחרי הדמות»');
    await p.page.keyboard.press('Enter');
    if (!(await until(async () => (await rows()).revision === before.revision + 1))) return L(`pressing the button made ${(await rows()).revision - before.revision} revisions, not one transaction`);
    await sleep(500);
    const planned = await rows();
    if (planned.revision !== before.revision + 1) return L('the plan was committed more than once');
    const keys0 = keysOf(planned.doc, p.variant, p.clip);
    if (total(keys0) === 0) return L(`the plan wrote no format keys (row state ${await p.page.getByTestId(ID.row).getAttribute('data-state')})`);
    if ((await p.page.getByTestId(ID.row).getAttribute('data-state')) !== 'done') return L('the row is not in the done state');
    if (!(await p.page.getByTestId(ID.unseen).count())) return L('the line «nobody has looked at it» is not shown after the plan');
    if (!(await p.page.evaluate((id) => (document.activeElement as HTMLElement | null)?.dataset.testid === id, ID.follow))) return L('the focus left the button after the plan');
    // the key strip in the format view shows the format's keys (one diamond per distinct frame), and is not interactive
    const frames = new Set(Object.values(keys0).flatMap((l) => l.map((x) => frameOf(x.time))));
    await p.page.getByTestId('key-strip').first().waitFor({ timeout: 8000 });
    const dots = await p.page.locator('[data-testid=key-strip-key]').evaluateAll((els) => els.map((e) => ({ frame: Number((e as HTMLElement).dataset.frame), disabled: (e as HTMLElement).getAttribute('aria-disabled') })));
    const shown = new Set(dots.map((d) => d.frame));
    if (shown.size !== frames.size || [...frames].some((x) => !shown.has(x))) return L(`the strip shows frames ${[...shown].sort((a, b) => a - b).join(',')}, the format's keys are at ${[...frames].sort((a, b) => a - b).join(',')}`);
    if (dots.some((d) => d.disabled !== 'true')) return L('a key of the strip is interactive in the format view');
    if (!(await p.page.getByTestId(ID.keys).count())) return L('the inspector list of the format keys is missing');
    // one undo restores the document exactly; one redo brings the plan back
    await p.page.locator('body').click({ position: { x: 5, y: 5 } });
    await p.page.keyboard.press('Control+z');
    if (!(await until(async () => sha(canonical((await rows()).doc)) === sha(canonical(before.doc))))) return L('Ctrl+Z did not return the exact document');
    await p.page.keyboard.press('Control+Shift+z');
    if (!(await until(async () => sha(canonical((await rows()).doc)) === sha(canonical(planned.doc))))) return L('redo did not bring the plan back');
    // C6: two drags of the picture at two playhead frames; each adds one key to the property it moves and keeps every planned key
    await p.page.locator(`.clip[data-clip-id="${p.clip}"]`).click();
    let prev = await rows(); // after undo and redo: the planned document at a later revision (each of them is a revision)
    for (const frame of [20, 50]) {
      await seekTo(p.page, frame);
      await p.page.locator(`.clip[data-clip-id="${p.clip}"]`).click();
      await drag(p.page, 18, 0);
      if (!(await until(async () => (await rows()).revision === prev.revision + 1))) return L(`the drag at frame ${frame} made ${(await rows()).revision - prev.revision} revisions, not one`);
      const now = await rows();
      const was = keysOf(prev.doc, p.variant, p.clip), is = keysOf(now.doc, p.variant, p.clip);
      // the drag is horizontal: the canvas writes only the axes it changed (CanvasHandles finish), so x gets a key at the playhead and a
      // keyed property the drag did not change keeps its list exactly; no planned key of any property is lost
      for (const [prop, list] of Object.entries(was)) {
        const got = is[prop] ?? [];
        const has = got.some((x) => frameOf(x.time) === frame);
        const untouched = JSON.stringify(got) === JSON.stringify(list);
        if (prop === 'x' && !has) return L(`the drag at frame ${frame} wrote no x key at the playhead`);
        if (!untouched && !has) return L(`the drag at frame ${frame} changed ${prop} without a key at the playhead`);
        if (!untouched && got.length !== list.length + (list.some((x) => frameOf(x.time) === frame) ? 0 : 1)) return L(`the drag at frame ${frame} changed ${prop} from ${list.length} to ${got.length} keys, not by one`);
        for (const x of list) if (!got.some((y) => frameOf(y.time) === frameOf(x.time) && y.value === x.value) && frameOf(x.time) !== frame) return L(`the planned ${prop} key at frame ${frameOf(x.time)} did not survive the drag at frame ${frame}`);
      }
      prev = now;
    }
    // «ביטול העקיבה» clears the keys of the clip in this format, one revision
    await p.page.getByTestId(ID.clear).click();
    if (!(await until(async () => total(keysOf((await rows()).doc, p.variant, p.clip)) === 0))) return L('«ביטול העקיבה» did not clear the keys');
    if ((await rows()).revision !== prev.revision + 1) return L('clearing took more than one revision');
    if (!findClip((await rows()).doc, p.clip)) return L('the clip is gone');
    return true;
  } finally { await p.close(); }
}
async function check15(): Promise<true | string> {
  const c = await setup();
  const he = await check15Lang(c, 'he');
  return he !== true ? he : check15Lang(c, 'en');
}

const wrap = (fn: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await fn(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 500)}`; } };
const CHECKS: [string, () => Promise<true | string>][] = [['13', wrap(check13)], ['15', wrap(check15)]];

/**
 * The one shape subject-proof.ts calls (its RunSubjectUiProof): checks 13 and 15, one row each ('pass' with what was measured, or 'fail'
 * with the first thing that did not hold); it starts and stops its own server and browser.
 */
export async function runSubjectUiProof(): Promise<SubjectProofRow[]> {
  const rows: SubjectProofRow[] = [];
  try {
    for (const [id, run] of CHECKS) { const r = await run(); rows.push({ id, status: r === true ? 'pass' : 'fail', sample: r === true ? `${id === '13' ? 'stage pixels equal the server still (0 differing bytes)' : 'he and en: one transaction, exact undo/redo, strip = format keys (read-only), two drags each added one x key and kept every planned key, clear in one revision, Tab+Enter, RTL'}` : r }); }
  } finally { await teardown(); }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    const rows = await runSubjectUiProof();
    for (const r of rows) console.log(`${r.status.toUpperCase()} ${r.id} ${r.sample}`);
    process.exit(rows.some((r) => r.status !== 'pass') ? 1 : 0);
  })();
}
