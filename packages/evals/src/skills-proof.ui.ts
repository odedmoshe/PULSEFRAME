/**
 * proof:skills check 16, the browser rows (W3; called by W2's skills-proof.ts, headless Chromium against the REAL server and the BUILT web
 * app, `pnpm build` first). SYNTHETIC only: three typed titles, no media. Nobody here can look: every row is a count or a state.
 *  U1. save by keyboard from the teach dialog: the chip, Enter, Tab to «שמירה כמיומנות…», Enter (the name field takes the focus and holds the
 *      ticked parts' words joined « · »), Enter saves: a toast names the skill, the file holds one skill with the two parts, the focus goes
 *      back to the button and the dialog stays open.
 *  U2. palette → «הפעלת מיומנות…» → run → undo toast: Enter picks the skill (the dry run's summary and per-clip row appear), Tab reaches the clip
 *      tick, Enter applies; the selected clip got exactly the saved parts (scale 1.25, colour #ffcc00), the clip not selected is unchanged, the
 *      history label is `Skill skl_…` (the id, never the name), and one Ctrl+Z gives the document back to the byte (canonical hash).
 *  U3. English, RTL/LTR from the language: with no skill saved the dialog says so (skill-empty) and its body is left-to-right; in Hebrew
 *      (U2) it is right-to-left.
 * The edits are the OWNER's (the owner's session cookie): the window learns the owner's rows only. While the server runtime is not built
 * (the skills routes answer 501) a row says so and fails; it never passes around it. Each row returns true, or a sentence.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { canonical, type ProjectDocument } from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { SKILLS_TESTIDS as SID } from '../../../apps/web/src/editor/teach/skills.testids.ts';
import { TEACH_TESTIDS as TID } from '../../../apps/web/src/editor/teach/teach.testids.ts';
import { teachStrings } from '../../../apps/web/src/editor/teach/teach.strings.ts';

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
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-skills-ui-'));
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
  ctxP = null;
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const tx = async (c: Ctx, pid: string, ops: unknown[]) => { const r = await call(c, 'POST', `/projects/${pid}/transactions`, { ops }); if (r.status !== 200) throw new Error(`transaction failed: ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const doc = async (c: Ctx, pid: string): Promise<ProjectDocument> => (await call(c, 'GET', `/projects/${pid}`)).body.project;
const until = async (get: () => Promise<boolean>, ms = 10000) => { const t = Date.now(); for (;;) { if (await get()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
const focusedId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
const clipOf = (d: ProjectDocument, id: string): any => Object.values(d.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((x) => x.id === id);

/** Three titles; the first gets two edits (a transform and a title style); the editor is open on the project with the first selected. */
async function open(c: Ctx, lang: 'he' | 'en') {
  const pid = (await call(c, 'POST', '/projects', { name: 'skills-ui', width: 320, height: 180, frameRate: R })).body.project.id as string;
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
  for (let i = 0; i < max; i++) { if ((await focusedId(page)) === testId) return true; await page.keyboard.press('Tab'); }
  return false;
}
/** 501 on the list route: the server runtime is not built, and no row can pass around it. */
async function notBuilt(c: Ctx): Promise<string | null> {
  const r = await call(c, 'GET', '/skills');
  return r.status === 501 ? 'the server runtime of saved skills is not built (GET /skills answers 501 skills_not_built): nothing was measured' : r.status === 200 ? null : `GET /skills answered ${r.status}`;
}
const removeAll = async (c: Ctx) => { for (const s of (await call(c, 'GET', '/skills')).body.skills as { id: string }[]) await call(c, 'DELETE', `/skills/${s.id}`); };
/** Palette by keyboard: the button, the query, arrows to the option «הפעלת מיומנות…», Enter. */
async function runPalette(page: Page, lang: 'he' | 'en'): Promise<string | null> {
  await page.getByTestId('open-palette').click();
  await page.getByTestId('palette-input').waitFor({ timeout: 8000 });
  await page.getByTestId('palette-input').fill(lang === 'he' ? 'הפעלת מיומנות' : 'Run skill');
  const opt = page.locator('[data-testid=palette-option][data-command-id="edit.skillsRun"]');
  if (!(await opt.waitFor({ timeout: 8000 }).then(() => true, () => false))) return 'the palette does not list «הפעלת מיומנות…» (edit.skillsRun)';
  for (let i = 0; i < 12 && (await page.locator('[data-testid=palette-option][data-command-id="edit.skillsRun"][aria-selected=true]').count()) === 0; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  return (await page.getByTestId(SID.dialog).waitFor({ timeout: 8000 }).then(() => true, () => false)) ? null : 'Enter on the palette entry did not open the skills dialog';
}

async function U1(): Promise<true | string> {
  const c = await setup();
  const nb = await notBuilt(c); if (nb) return nb;
  await removeAll(c);
  const p = await open(c, 'he');
  try {
    const page = p.page;
    await page.getByTestId(TID.chip).waitFor({ timeout: 15000 }).catch(() => undefined);
    if (!(await tabTo(page, TID.chip))) return 'Tab did not reach the teach chip';
    await page.keyboard.press('Enter');
    await page.getByTestId(TID.partTick).first().waitFor({ timeout: 8000 });
    if (!(await tabTo(page, SID.saveAs))) return 'Tab did not reach «שמירה כמיומנות…» in the dialog footer';
    await page.keyboard.press('Enter');
    if ((await focusedId(page)) !== SID.nameField) return `the name field did not take the focus (focus is on ${JSON.stringify(await focusedId(page))})`;
    const S = teachStrings('he');
    const value = await page.getByTestId(SID.nameField).inputValue();
    if (value !== `${S.part.transform} · ${S.part.title}`) return `the name field holds ${JSON.stringify(value)}, expected the two ticked parts' words joined « · »`;
    await page.keyboard.press('Enter');
    const toast = page.locator('[data-testid=toasts]').getByText(value);
    if (!(await toast.first().waitFor({ timeout: 10000 }).then(() => true, () => false))) return 'no toast naming the saved skill after Enter';
    const list = (await call(c, 'GET', '/skills?full=1')).body.skills as { name: string; parts: unknown[]; lessonParts?: unknown[] }[];
    if (list.length !== 1) return `${list.length} skills saved, expected 1`;
    if (list[0]!.name !== value || list[0]!.parts.length !== 2) return `the saved skill is ${JSON.stringify({ name: list[0]!.name, parts: list[0]!.parts.length })}, expected the field's name with 2 parts`;
    if ((await focusedId(page)) !== SID.saveAs) return `the focus did not go back to the button (it is on ${JSON.stringify(await focusedId(page))})`;
    if (!(await page.getByTestId(TID.dialog).count())) return 'the teach dialog closed after the save';
    return true;
  } finally { await p.close(); }
}
async function U2(): Promise<true | string> {
  const c = await setup();
  const nb = await notBuilt(c); if (nb) return nb;
  await removeAll(c);
  const p = await open(c, 'he');
  try {
    const page = p.page;
    const saved = await call(c, 'POST', '/skills', { projectId: p.pid, clipId: p.ids[0], name: 'audit-skill' });
    if (saved.status !== 200 && saved.status !== 201) return `POST /skills answered ${saved.status}: ${JSON.stringify(saved.body).slice(0, 200)}`;
    await page.reload();
    await page.getByTestId('timecode').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 3, undefined, { timeout: 15000 });
    const d0 = await doc(c, p.pid);
    const before = sha(canonical(d0));
    await page.locator(`.clip[data-clip-id="${p.ids[1]}"]`).click({ position: { x: 4, y: 4 } });
    const opened = await runPalette(page, 'he'); if (opened) return opened;
    // the list is read after the dialog opens (a reading line first): wait for its first row, never count at once
    if (!(await page.getByTestId(SID.row).first().waitFor({ timeout: 8000 }).then(() => true, () => false))) return 'the dialog lists no skill';
    if ((await page.locator('.pf-skills').getAttribute('dir')) !== 'rtl') return 'the dialog body is not right-to-left in Hebrew';
    if ((await focusedId(page)) !== SID.pick) return `the focus is on ${JSON.stringify(await focusedId(page))}, expected the first skill's radio`;
    await page.keyboard.press('Enter'); // Enter on an unpicked radio picks it
    if (!(await page.getByTestId(SID.summary).waitFor({ timeout: 8000 }).then(() => true, () => false))) return 'no dry-run summary after picking the skill';
    if ((await page.getByTestId(SID.rowLine).count()) !== 1) return `${await page.getByTestId(SID.rowLine).count()} per-clip rows, expected 1 (the selected clip)`;
    if (!(await tabTo(page, SID.targetTick, 12))) return 'Tab did not reach the clip tick';
    await page.keyboard.press('Enter');
    const toast = page.locator('[data-testid=toasts]').getByRole('button', { name: /ביטול|Undo/ });
    await toast.waitFor({ timeout: 10000 }).catch(() => undefined);
    if (!(await toast.count())) return 'no toast with «ביטול» after Enter';
    const after = await doc(c, p.pid);
    if (sha(canonical(after)) === before) return 'Enter changed nothing in the document';
    const got = clipOf(after, p.ids[1]!);
    if (got?.transform?.scale !== 1.25 || got?.style?.color !== '#ffcc00') return `the selected clip did not get the saved parts: ${JSON.stringify({ scale: got?.transform?.scale, color: got?.style?.color })}`;
    if (JSON.stringify(clipOf(after, p.ids[2]!)) !== JSON.stringify(clipOf(d0, p.ids[2]!))) return 'the clip that was not selected changed';
    const events = (await call(c, 'GET', `/projects/${p.pid}/history?since=0`)).body.events as { label: string | null }[];
    const label = events[events.length - 1]?.label ?? '';
    if (!/^Skill skl_[A-Za-z0-9]+$/.test(label)) return `the history label is ${JSON.stringify(label)}, expected "Skill skl_…" (the id, not the name)`;
    await page.keyboard.press('Control+z');
    if (!(await until(async () => sha(canonical(await doc(c, p.pid))) === before))) return 'one undo did not restore the document before the run';
    return true;
  } finally { await p.close(); }
}
async function U3(): Promise<true | string> {
  const c = await setup();
  const nb = await notBuilt(c); if (nb) return nb;
  await removeAll(c);
  const p = await open(c, 'en');
  try {
    const page = p.page;
    const opened = await runPalette(page, 'en'); if (opened) return opened;
    if (!(await page.getByTestId(SID.empty).waitFor({ timeout: 8000 }).then(() => true, () => false))) return 'no «no skills saved» line with an empty list';
    if (await page.getByTestId(SID.list).count()) return 'a list is drawn with no skill saved';
    if ((await page.locator('.pf-skills').getAttribute('dir')) !== 'ltr') return 'the dialog body is not left-to-right in English';
    await page.keyboard.press('Escape');
    if (!(await page.getByTestId(SID.dialog).waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false))) return 'Escape did not close the dialog';
    return true;
  } finally { await p.close(); }
}
const wrap = (fn: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await fn(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 500)}`; } };
export const SKILLS_PROOF_UI = { built: true as const, checks: { U1: wrap(U1), U2: wrap(U2), U3: wrap(U3) } };
/** Runs the rows one at a time and closes the server and the browser; each result is true or a sentence. */
export async function runSkillsUi(): Promise<Record<string, true | string>> {
  const out: Record<string, true | string> = {};
  try { for (const [k, fn] of Object.entries(SKILLS_PROOF_UI.checks)) out[k] = await fn(); } finally { await teardown(); }
  return out;
}
/** Check 16 as skills-proof.ts loads it: true when U1–U3 all pass, else one sentence naming each row that did not. */
export async function runSkillsUiCheck(): Promise<true | string> {
  const out = await runSkillsUi();
  const bad = Object.entries(out).filter(([, r]) => r !== true).map(([k, r]) => `${k}: ${r}`);
  return bad.length ? bad.join(' | ') : true;
}
