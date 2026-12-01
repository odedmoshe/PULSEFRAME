/**
 * proof:grade, part «ui» (W2: G11, G12; grade-proof.ts GRADE_CHECKS). Drives the real editor page with the keyboard and the pointer
 * and reads the document and the history back from the server. Its own server (port 0) and headless Chromium with WebGPU enabled; the
 * fixture is a synthetic PNG made here; everything is deleted at the end. Every check is a measurement: nothing looks at a picture.
 * Blocked (thrown "BLOCKED: …") when the browser has no WebGPU adapter: the curves block is then disabled by design.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { gradeCurvePreset, gradeCurveTable, type GradeCurve } from '../../core/src/index.ts';
import { startServer } from '@pulseframe/server';
import { syntheticPng } from './a11y-living.ts';
import type { GradeProofPart } from './grade-proof.ts';

type Server = Awaited<ReturnType<typeof startServer>>;
interface Ctx { s: Server; browser: Browser; dir: string }
let ctxP: Promise<Ctx> | null = null;
function context(): Promise<Ctx> {
  ctxP ??= (async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-grade-ui-'));
    delete process.env.PF_RENDER_GPU;
    const s = await startServer({ port: 0, dataDir: path.join(dir, 'data') });
    const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu'] });
    return { s, browser, dir };
  })();
  return ctxP;
}
async function closeContext() {
  if (!ctxP) return;
  const c = await ctxP.catch(() => null);
  ctxP = null;
  if (c) { await c.browser.close().catch(() => {}); await c.s.close().catch(() => {}); fs.rmSync(c.dir, { recursive: true, force: true }); }
}

const rt = (n: number) => ({ value: String(n), timescale: 30 });
const origin = (p: Page) => new URL(p.url()).origin;
async function api(page: Page, method: 'GET' | 'POST', p: string, body?: unknown, raw?: Buffer): Promise<any> {
  const r = await page.context().request.fetch(`${origin(page)}/api/v1${p}`, { method, ...(raw ? { data: raw, headers: { 'x-filename': 'photo.png' } } : body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return { status: r.status(), body: JSON.parse(text) }; } catch { return { status: r.status(), body: text }; }
}
const SOFT: GradeCurve = [[0, 0], [64, 56], [192, 200], [255, 255]];
async function newProject(page: Page, curves: boolean): Promise<{ pid: string; clipId: string }> {
  const pid = (await api(page, 'POST', '/projects', { name: 'grade-ui', width: 640, height: 360 })).body.project.id as string;
  const asset = await api(page, 'POST', `/projects/${pid}/assets`, undefined, syntheticPng());
  const tx = await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: asset.body.assetId, start: rt(0), sourceIn: rt(0), duration: rt(150), withLinkedAudio: false } }] });
  const clipId = tx.body.results[0].output.clipId as string;
  if (curves) await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'set_grade_curves', args: { clipId, curves: { master: SOFT } } }] });
  return { pid, clipId };
}
const docOf = async (page: Page, pid: string) => (await api(page, 'GET', `/projects/${pid}`)).body.project;
const gradeOf = (d: any, clipId: string) => { for (const sq of Object.values<any>(d?.sequences ?? {})) for (const t of sq.tracks) for (const c of t.clips) if (c.id === clipId) return (c.effects ?? []).find((e: any) => e.type === 'color.grade') ?? null; return null; };
const events = async (page: Page, pid: string) => (await api(page, 'GET', `/projects/${pid}/history`)).body.events as { revision: number }[];
const lastRevision = async (page: Page, pid: string) => (await events(page, pid)).at(-1)?.revision ?? 0;
const masterOf = async (page: Page, pid: string, clipId: string): Promise<GradeCurve | null> => gradeOf(await docOf(page, pid), clipId)?.curves?.master ?? null;
/** Wait until the server's revision moves past `rev` (a commit landed), at most ~8 s. */
async function landed(page: Page, pid: string, rev: number): Promise<number> {
  for (let i = 0; i < 80; i++) { const r = await lastRevision(page, pid); if (r > rev) { await page.waitForTimeout(150); return await lastRevision(page, pid); } await page.waitForTimeout(100); }
  return rev;
}
/** The preview canvas as bytes once it holds still. */
async function preview(page: Page): Promise<Buffer> {
  const read = async () => Buffer.from(await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('canvas[data-testid=preview]')!; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; return Array.from(d.filter((_, i) => i % 4 !== 3)); }));
  let a = await read();
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(250); const b = await read(); if (b.equals(a)) return b; a = b; }
  return a;
}
async function openBlock(page: Page, lang: 'he' | 'en', pid: string, clipId: string): Promise<void> {
  await page.goto(page.url().split('?')[0]!.replace(/\/$/, '') + '/');
  await page.evaluate((l) => localStorage.setItem('pf.lang', l), lang);
  await page.goto(`${origin(page)}/?project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 20000 });
  await page.locator(`.clip[data-clip-id="${clipId}"]`).click({ position: { x: 4, y: 4 } });
  await page.getByTestId('insp-tab-colour').click({ timeout: 8000 });
  const sec = page.getByTestId('section-curves');
  await sec.waitFor({ timeout: 8000 });
  if ((await sec.getAttribute('data-open')) !== 'true') await sec.locator('.pf-section-toggle').click();
  await page.getByTestId('grade-curve-block').waitFor({ timeout: 8000 });
}
const point = (page: Page, i: number) => page.locator(`[data-testid=grade-curve-point][data-index="${i}"]`);
const focusedIndex = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement | null; return e?.dataset?.testid === 'grade-curve-point' ? Number(e.dataset.index) : null; });
const WORDS = { he: { inW: 'כניסה', outW: 'יציאה' }, en: { inW: 'in', outW: 'out' } } as const;

async function g11(lang: 'he' | 'en', c: Ctx): Promise<string | true> {
  const page = await c.browser.newPage();
  try {
    await page.goto(c.s.ownerUrl);
    await page.getByTestId('timecode').waitFor({ timeout: 20000 });
    const { pid, clipId } = await newProject(page, true);
    await openBlock(page, lang, pid, clipId);
    const state = await page.getByTestId('grade-curve-block').getAttribute('data-state');
    if (state !== 'ready') return `${lang}: the block's data-state is ${state}, not ready (no graphics adapter in this browser)`;
    const W = WORDS[lang], fail = (m: string) => `${lang}: ${m}`;
    let rev = await lastRevision(page, pid);
    const txCount = async (since: number) => (await events(page, pid)).filter((e) => e.revision > since).length;
    // Tab to point 2 of the master curve (the selected tab, then two Tabs: point 1, point 2)
    await page.locator('[data-testid=grade-curve-tab][data-channel=master]').focus();
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    if ((await focusedIndex(page)) !== 1) return fail(`two Tabs from the master tab did not reach point 2 (focused index ${await focusedIndex(page)})`);
    // ↑ ×5
    for (let i = 0; i < 5; i++) { await page.keyboard.press('ArrowUp'); rev = await landed(page, pid, rev); }
    const m1 = await masterOf(page, pid, clipId);
    if (m1?.[1]?.[1] !== 61 || m1[1][0] !== 64) return fail(`after ↑ ×5 point 2 is ${JSON.stringify(m1?.[1])}, expected [64,61]`);
    const status = await page.getByTestId('grade-curve-status').textContent();
    if (!status?.includes(W.inW) || !status.includes('64') || !status.includes('61')) return fail(`the status line reads "${status}", expected the numbers 64 and 61`);
    // held: the preview changes before keyup, the revision does not
    const still = await preview(page);
    await page.keyboard.down('Shift');
    for (let i = 0; i < 6; i++) await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(600);
    const during = await preview(page), revDuring = await lastRevision(page, pid);
    if (during.equals(still)) return fail('while ↑ was held the preview did not change');
    if (revDuring !== rev) return fail(`while ↑ was held the revision moved ${rev} → ${revDuring}`);
    await page.keyboard.up('ArrowUp'); await page.keyboard.up('Shift');
    const rev2 = await landed(page, pid, rev);
    if ((await txCount(rev)) !== 1) return fail(`holding ↑ made ${await txCount(rev)} commits, expected 1`);
    const m2 = await masterOf(page, pid, clipId);
    if (m2?.[1]?.[1] !== 109) return fail(`after the held ↑ point 2 is ${JSON.stringify(m2?.[1])}, expected output 109`);
    rev = rev2;
    // the «יציאה» field commits a typed value
    const out = page.getByTestId('grade-curve-out');
    await out.fill('100'); await out.press('Enter');
    rev = await landed(page, pid, rev);
    if ((await masterOf(page, pid, clipId))?.[1]?.[1] !== 100) return fail(`the output field did not commit 100: ${JSON.stringify((await masterOf(page, pid, clipId))?.[1])}`);
    // Enter adds a point, focused, on the curve; the still is identical
    await point(page, 1).focus();
    const before = await preview(page);
    await page.keyboard.press('Enter');
    rev = await landed(page, pid, rev);
    const m3 = await masterOf(page, pid, clipId);
    if (m3?.length !== 5) return fail(`Enter did not add a point: ${m3?.length} points`);
    const table = gradeCurveTable(m3.filter((_, i) => i !== 2) as GradeCurve);
    if (m3[2]![1] !== table[m3[2]![0]]) return fail(`the new point ${JSON.stringify(m3[2])} is not on the curve (table says ${table[m3[2]![0]]})`);
    if ((await focusedIndex(page)) !== 2) return fail(`the new point is not focused (focused index ${await focusedIndex(page)})`);
    await page.waitForTimeout(400);
    // a new knot on the curve leaves the curve's own values at that input; the monotone interpolation re-derives the slopes around it,
    // so the table moves by at most one code value (measured in core: max 1): the picture may differ by that, not more
    const afterAdd = await preview(page);
    let worst = 0;
    for (let i = 0; i < before.length; i++) worst = Math.max(worst, Math.abs(before[i]! - afterAdd[i]!));
    if (worst > 1) return fail(`the picture changed by up to ${worst} code values when a point was added on the curve (bound 1)`);
    // Delete removes it; focus goes left
    await page.keyboard.press('Delete');
    rev = await landed(page, pid, rev);
    if ((await masterOf(page, pid, clipId))?.length !== 4) return fail('Delete did not remove the point');
    if ((await focusedIndex(page)) !== 1) return fail(`after Delete the focus is on index ${await focusedIndex(page)}, expected 1`);
    // Delete on an end point: the sentence, no commit
    await point(page, 0).focus();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(500);
    const refusal = (await page.getByTestId('grade-curve-refusal').textContent())?.trim();
    if (!refusal) return fail('Delete on an end point gave no sentence');
    if ((await lastRevision(page, pid)) !== rev) return fail('Delete on an end point committed');
    // every point's aria-valuetext matches the numbers
    const texts = await page.locator('[data-testid=grade-curve-point]').evaluateAll((els) => els.map((e) => ({ t: e.getAttribute('aria-valuetext'), now: e.getAttribute('aria-valuenow') })));
    const cur = (await masterOf(page, pid, clipId))!;
    const bad = texts.filter((x, i) => x.t !== `${W.inW} ${cur[i]![0]}, ${W.outW} ${cur[i]![1]}` || x.now !== String(cur[i]![1]));
    if (texts.length !== cur.length || bad.length) return fail(`aria-valuetext does not match «${W.inW} N, ${W.outW} M»: ${JSON.stringify(texts)}`);
    // no aria-live on the status line
    const live = await page.getByTestId('grade-curve-status').evaluate((e) => ({ own: e.getAttribute('aria-live'), up: !!e.closest('[aria-live]') }));
    if (live.own || live.up) return fail(`the status line is in a live region: ${JSON.stringify(live)}`);
    // «דהוי» → its points; each preset one undo step; reset → no curves
    const r0 = rev;
    await page.locator('[data-testid=grade-curve-preset][data-preset=faded]').click();
    rev = await landed(page, pid, rev);
    if (JSON.stringify(await masterOf(page, pid, clipId)) !== JSON.stringify(gradeCurvePreset('faded').master)) return fail('the faded preset did not set its points');
    if ((await txCount(r0)) !== 1) return fail('a preset was not one transaction');
    // with curves the look picker shows the line
    const keeps = (await page.getByTestId('grade-curve-look-keeps').textContent({ timeout: 3000 }).catch(() => null))?.trim();
    if (!keeps) return fail('with curves the look picker does not show «העקומות של הקליפ נשארות» / the clip\'s curves stay');
    await page.getByTestId('grade-curve-reset').click();
    rev = await landed(page, pid, rev);
    if (gradeOf(await docOf(page, pid), clipId)?.curves) return fail('reset left curves in the document');
    // a grade slider previews live and commits once
    const slider = page.getByTestId('grade-exposure');
    await slider.focus();
    const base = await preview(page);
    const r1 = rev;
    for (let i = 0; i < 10; i++) await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(600);
    const moved = await preview(page);
    if (moved.equals(base)) return fail('while a slider key was held the preview did not change');
    if ((await lastRevision(page, pid)) !== r1) return fail('while a slider key was held the revision moved');
    await page.keyboard.up('ArrowRight');
    rev = await landed(page, pid, rev);
    if ((await txCount(r1)) !== 1) return fail(`the slider made ${await txCount(r1)} commits, expected 1`);
    return true;
  } finally { await page.close().catch(() => {}); }
}

async function g12(c: Ctx): Promise<string | true> {
  const page = await c.browser.newPage();
  try {
    await page.goto(c.s.ownerUrl);
    await page.getByTestId('timecode').waitFor({ timeout: 20000 });
    const { pid, clipId } = await newProject(page, true);
    await openBlock(page, 'en', pid, clipId);
    if ((await page.getByTestId('grade-curve-block').getAttribute('data-state')) !== 'ready') return 'the block is not ready (no graphics adapter in this browser)';
    const rev = await lastRevision(page, pid);
    await page.getByTestId('grade-curve-graph').scrollIntoViewIfNeeded();
    const box2 = (await point(page, 1).boundingBox())!, box3 = (await point(page, 2).boundingBox())!;
    const startX = box2.x + box2.width / 2, startY = box2.y + box2.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    // far past point 3 (its input is 192), then back a little to prove the drag follows
    await page.mouse.move(box3.x + box3.width / 2 + 40, startY, { steps: 8 });
    const mid = await lastRevision(page, pid);
    await page.mouse.up();
    const after = await landed(page, pid, rev);
    const events = (await api(page, 'GET', `/projects/${pid}/history`)).body.events as { revision: number }[];
    const n = events.filter((e) => e.revision > rev).length;
    const m = await masterOf(page, pid, clipId);
    if (mid !== rev) return `the revision moved during the drag (${rev} → ${mid})`;
    if (n !== 1) return `the drag made ${n} commits, expected 1 (revision ${rev} → ${after})`;
    if (m?.[1]?.[0] !== 188) return `point 2 stopped at input ${m?.[1]?.[0]}, expected 188 (4 short of point 3 at 192)`;
    return true;
  } finally { await page.close().catch(() => {}); }
}

const checks: GradeProofPart['checks'] = {
  G11: async () => {
    const c = await context();
    for (const lang of ['he', 'en'] as const) { const r = await g11(lang, c); if (r !== true) return r; }
    return true;
  },
  G12: async () => {
    try { return await g12(await context()); } finally { await closeContext(); }
  },
};
export const GRADE_PROOF_UI: GradeProofPart = { built: true, checks };
