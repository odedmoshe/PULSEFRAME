/**
 * pnpm proof:teach, the browser rows (W3; run by the integrator inside proof:editor-interactions, headless Chromium against the REAL
 * server and the BUILT web app, `pnpm build` first). SYNTHETIC only: three typed titles, no media. Nobody here can look: every row is a
 * count or a state.
 *  T1. after two edits (a transform and a title style) the Inspector chip says 2 (data-count); two parts are listed in the dialog.
 *  T2. keyboard only: Tab to the chip, Enter, untick one part, Tab to the clip list, Space, Enter: a toast with «ביטול» / "Undo";
 *      the ticked clip got exactly the ticked part (scale 1.25 for transform, colour #ffcc00 for title) and not the unticked one, and
 *      every other clip (the source, the clip not ticked) is unchanged (integrator: which clip got which part, not only "changed").
 * The two edits are the OWNER's (the owner's session cookie): the window learns the owner's rows only, so edits made with the agent
 * token would teach nothing.
 *  T3. Ctrl+Z restores the document to the byte (canonical hash) before the apply.
 * Until the lesson routine (core LESSON_OPS_BUILT) and the server route are built a row says so and fails; it never passes around them.
 * Each row returns true, or a sentence.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { LESSON_OPS_BUILT, canonical, type ProjectDocument } from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { TEACH_TESTIDS as TID } from '../../../apps/web/src/editor/teach/teach.testids.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
interface Ctx { s: RunningServer; browser: Browser; art: string; h: Record<string, string> }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) throw new Error('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-teach-ui-'));
    const s = await startServer({ port: 0, dataDir: path.join(art, 'data') });
    const browser = await chromium.launch();
    const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, connection: 'close', 'x-pf-owner-key': s.auth.tokens.owner } })).headers.get('set-cookie')!.split(';')[0]!;
    return { s, browser, art, h: { origin: s.url, cookie, connection: 'close' } };
  })();
  return ctxP;
}
async function teardown() {
  if (!ctxP) return;
  const c = await ctxP;
  await c.browser.close().catch(() => undefined);
  await c.s.close().catch(() => undefined);
  fs.rmSync(c.art, { recursive: true, force: true });
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const tx = async (c: Ctx, pid: string, ops: unknown[]) => { const r = await call(c, 'POST', `/projects/${pid}/transactions`, { ops }); if (r.status !== 200) throw new Error(`transaction failed: ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const doc = async (c: Ctx, pid: string): Promise<ProjectDocument> => (await call(c, 'GET', `/projects/${pid}`)).body.project;
const until = async (get: () => Promise<boolean>, ms = 10000) => { const t = Date.now(); for (;;) { if (await get()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };

/** Three titles; the first gets two edits (a transform and a title style); the editor is open on the project with the first selected. */
async function open(c: Ctx, lang: 'he' | 'en') {
  const pid = (await call(c, 'POST', '/projects', { name: 'teach-ui', width: 320, height: 180, frameRate: R })).body.project.id as string;
  const ids: string[] = [];
  for (const [i, text] of ['שלום', 'עולם', 'סוף'].entries()) ids.push((await tx(c, pid, [{ op: 'add_text', args: { text, start: f(i * 40), duration: f(30) } }])).results[0].output.clipId as string);
  await tx(c, pid, [{ op: 'set_clip_transform', args: { clipId: ids[0], transform: { scale: 1.25 } } }]);
  await tx(c, pid, [{ op: 'update_text', args: { clipId: ids[0], style: { color: '#ffcc00' } } }]);
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(({ lang: l }) => { try { localStorage.setItem('pf.lang', l); } catch { /* storage unavailable */ } }, { lang });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click();
  await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 3, undefined, { timeout: 15000 });
  await page.locator(`.clip[data-clip-id="${ids[0]}"]`).click({ position: { x: 4, y: 4 } });
  return { pid, ids, page, close: () => ctx.close() };
}
/** Tab until the focused element has this test id (at most `max` presses). */
async function tabTo(page: Page, testId: string, max = 120): Promise<boolean> {
  for (let i = 0; i < max; i++) { if ((await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '')) === testId) return true; await page.keyboard.press('Tab'); }
  return false;
}
const notBuilt = (): string | null => (LESSON_OPS_BUILT ? null : 'the lesson routine (core LESSON_OPS_BUILT) is not built in this checkout: the chip stays hidden and nothing was measured');

async function T1(): Promise<true | string> {
  const nb = notBuilt(); if (nb) return nb;
  const c = await setup();
  const p = await open(c, 'he');
  try {
    const chip = p.page.getByTestId(TID.chip);
    await chip.waitFor({ timeout: 15000 }).catch(() => undefined);
    if (!(await chip.count())) return 'the chip did not appear after two edits (the lesson route may not be built)';
    const count = await chip.getAttribute('data-count');
    if (count !== '2') return `the chip says ${count}, expected 2`;
    await chip.click();
    await p.page.getByTestId(TID.dialog).waitFor({ timeout: 8000 });
    const parts = await p.page.getByTestId(TID.part).count();
    return parts === 2 ? true : `the dialog lists ${parts} parts, expected 2`;
  } finally { await p.close(); }
}
async function T2T3(): Promise<true | string> {
  const nb = notBuilt(); if (nb) return nb;
  const c = await setup();
  const p = await open(c, 'he');
  try {
    const page = p.page;
    const d0 = await doc(c, p.pid);
    const before = sha(canonical(d0));
    await page.getByTestId(TID.chip).waitFor({ timeout: 15000 }).catch(() => undefined);
    if (!(await tabTo(page, TID.chip))) return 'Tab did not reach the chip';
    await page.keyboard.press('Enter');
    await page.getByTestId(TID.dialog).waitFor({ timeout: 8000 });
    await page.getByTestId(TID.partTick).first().waitFor({ timeout: 8000 });
    // untick the second part with the keyboard: the focus is inside the dialog, Tab to its tick, Space
    const ticks = page.getByTestId(TID.partTick);
    await ticks.nth(1).focus();
    await page.keyboard.press('Space');
    const unticked = await ticks.nth(1).isChecked();
    if (unticked) return 'Space did not untick the second part';
    const kinds = await page.getByTestId(TID.part).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind') ?? ''));
    const offKind = kinds[1]!, onKinds = kinds.filter((_, i) => i !== 1);
    if (!(await tabTo(page, TID.targetTick))) return 'Tab did not reach the clip list';
    await page.keyboard.press('Space');
    const target = await page.evaluate(() => document.activeElement?.closest('[data-clip-id]')?.getAttribute('data-clip-id') ?? '');
    await page.getByTestId(TID.row).first().waitFor({ timeout: 8000 });
    await page.keyboard.press('Enter');
    const toast = page.locator('[data-testid=toasts]').getByRole('button', { name: /ביטול|Undo/ });
    await toast.waitFor({ timeout: 10000 }).catch(() => undefined);
    if (!(await toast.count())) return 'no toast with «ביטול» after Enter';
    const after = await doc(c, p.pid);
    if (sha(canonical(after)) === before) return 'Enter changed nothing in the document';
    // which clip got which part: the ticked clip has the ticked part's value and not the unticked one's; every other clip is as before
    const clip = (d: ProjectDocument, id: string): any => Object.values(d.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((x) => x.id === id);
    const has = { transform: (x: any) => x?.transform?.scale === 1.25, title: (x: any) => x?.style?.color === '#ffcc00' } as Record<string, (x: any) => boolean>;
    if (!target || !p.ids.includes(target) || target === p.ids[0]) return `the ticked clip is ${JSON.stringify(target)}, not one of the other titles`;
    if (JSON.stringify([...kinds].sort()) !== JSON.stringify(['title', 'transform'])) return `the dialog lists parts ${JSON.stringify(kinds)}, not transform and title`;
    const got = clip(after, target);
    const wrong = [...onKinds.filter((k) => !has[k]!(got)).map((k) => `${target} lacks the ticked ${k}`), ...(has[offKind]!(got) ? [`${target} got the unticked ${offKind}`] : [])];
    for (const id of p.ids) if (id !== target && JSON.stringify(clip(after, id)) !== JSON.stringify(clip(d0, id))) wrong.push(`${id} (not ticked) changed`);
    if (wrong.length) return wrong.join('; ');
    console.log(`  T2: ${target} got ${onKinds.join(', ')} and not ${offKind}; the source and the other clip unchanged`);
    await page.keyboard.press('Control+z');
    if (!(await until(async () => sha(canonical(await doc(c, p.pid))) === before))) return 'one undo did not restore the document before the apply (T3)';
    return true;
  } finally { await p.close(); }
}
const wrap = (fn: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await fn(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 500)}`; } };
export const TEACH_PROOF_UI = { built: true as const, checks: { T1: wrap(T1), 'T2+T3': wrap(T2T3) } };
/** Runs the rows one at a time and closes the server and the browser; each result is true or a sentence. */
export async function runTeachUi(): Promise<Record<string, true | string>> {
  const out: Record<string, true | string> = {};
  try { for (const [k, fn] of Object.entries(TEACH_PROOF_UI.checks)) out[k] = await fn(); } finally { await teardown(); }
  return out;
}
