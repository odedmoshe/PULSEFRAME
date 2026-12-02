/**
 * proof I13, the browser rows of «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» (wave 8 interchange, W3; run by the integrator inside
 * proof:editor-interactions, headless Chromium against the REAL server and the BUILT web app, `pnpm build` first). SYNTHETIC only: one 2 s test
 * pattern made with ffmpeg at run time and deleted, two clips cut from it. Nobody here can look: every row is a state, a count or a byte comparison.
 *  I13a. File › «ייצוא לתוכנת עריכה אחרת…»: the OTIO card says «לא נבדק עדיין»; «הורדה» saves a file whose bytes equal the REST answer's `text`, under
 *        its `fileName`; Escape closes the dialog and the focus is on the File menu button (the real focus, read from the page).
 *  I13b. File › «ייבוא ציר זמן…» with that file STRIPPED of metadata.pulseframe (a foreign-looking file): every media row says «לפי שם — לבדוק»
 *        (data-how=name); «ייבוא כרצף חדש» adds one sequence and its tab is the selected one; one Ctrl+Z (the project's) removes it again.
 *  I13c. Tab and Escape: in the import dialog Escape closes it and the focus is on the File menu button.
 * Until the runtime (server INTERCHANGE_RUNTIME_BUILT) and the dialogs (the File menu item in the built bundle) are there a row says so and fails;
 * it never passes around them.
 * Each row returns true, or a sentence. Exports: runInterchangeUi() = { I13a, I13b, I13c }.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer, type RunningServer } from '@pulseframe/server';
import { INTERCHANGE_RUNTIME_BUILT } from '../../../apps/server/src/interchange/runtime.ts';
import { INTERCHANGE_TESTIDS as TID } from '../../../apps/web/src/editor/interchange/interchange.testids.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
interface Ctx { s: RunningServer; browser: Browser; art: string; h: Record<string, string> }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) throw new Error('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-interchange-ui-'));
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
// The web flag (INTERCHANGE_UI_BUILT) is not imported here: InterchangeMenuItems.tsx pulls the editor store and its CSS, which a node process
// cannot load. Whether the BUILT bundle has the dialogs is read from the page instead: the File menu lists the item (openFromMenu).
const notBuilt = (): string | null => (!INTERCHANGE_RUNTIME_BUILT ? 'the server runtime (INTERCHANGE_RUNTIME_BUILT) is not built in this checkout: the dialogs say so and nothing was measured' : null);

/** A project with one 2 s test pattern and two clips cut from it; the editor open on it in the given language. */
async function open(c: Ctx, lang: 'he' | 'en') {
  const pid = (await call(c, 'POST', '/projects', { name: 'interchange-ui', width: 320, height: 180, frameRate: R })).body.project.id as string;
  const file = path.join(c.art, `pattern-${Date.now()}.mp4`);
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-t', '2', '-i', 'testsrc2=s=320x180:r=30', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', file]);
  const up = await (await fetch(`${c.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...c.h, 'x-filename': path.basename(file) }, body: fs.readFileSync(file) })).json() as any;
  await tx(c, pid, [{ op: 'add_clip', args: { assetId: up.assetId, start: f(0), duration: f(20), withLinkedAudio: false } }]);
  await tx(c, pid, [{ op: 'add_clip', args: { assetId: up.assetId, start: f(20), duration: f(20), sourceIn: f(20), withLinkedAudio: false } }]);
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true });
  await ctx.addInitScript(({ lang: l }) => { try { localStorage.setItem('pf.lang', l); } catch { /* storage unavailable */ } }, { lang });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click();
  await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 2, undefined, { timeout: 15000 });
  return { pid, page, close: () => ctx.close() };
}
const focusedId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
async function openFromMenu(page: Page, item: string) {
  await page.getByTestId('file-menu').click();
  await page.getByTestId(item).waitFor({ timeout: 5000 }).catch(() => undefined);
  if ((await page.getByTestId(item).count()) !== 1) throw new Error(`the File menu has no ${item} item: the dialogs (INTERCHANGE_UI_BUILT) are not in this web bundle; nothing was measured`);
  await page.getByTestId(item).click();
}
/** The OTIO file with every `pulseframe` metadata key removed, as an editor that dropped it would write it. */
const stripped = (text: string): string => JSON.stringify(JSON.parse(text, function (k, v) { return k === 'pulseframe' ? undefined : v; }));

async function I13a(): Promise<true | string> {
  const nb = notBuilt(); if (nb) return nb;
  const c = await setup();
  const p = await open(c, 'he');
  try {
    const page = p.page;
    const rest = await call(c, 'GET', `/projects/${p.pid}/timeline-export?format=otio`);
    if (rest.status !== 200) return `the REST export answered ${rest.status}`;
    await openFromMenu(page, TID.menuExport);
    await page.getByTestId(TID.exportDialog).waitFor({ timeout: 8000 });
    const card = (await page.getByTestId(TID.format('otio')).textContent()) ?? '';
    if (!/לא נבדק עדיין/.test(card)) return `the OTIO card says ${JSON.stringify(card)}, not «לא נבדק עדיין»`;
    if (!/לא נבדק עדיין/.test((await page.getByTestId(TID.notTried).textContent()) ?? '')) return 'the static not-tried line is missing';
    const dl = page.getByTestId(TID.download);
    await page.waitForFunction((id) => !document.querySelector(`[data-testid="${id}"]`)?.hasAttribute('aria-disabled'), TID.download, { timeout: 15000 });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), dl.click()]);
    const saved = fs.readFileSync((await download.path())!, 'utf8');
    if (download.suggestedFilename() !== rest.body.fileName) return `the file is named ${JSON.stringify(download.suggestedFilename())}, the answer says ${JSON.stringify(rest.body.fileName)}`;
    if (saved !== rest.body.text) return `the downloaded text (${saved.length} chars) is not the REST answer's text (${String(rest.body.text).length} chars)`;
    await page.keyboard.press('Escape');
    await page.getByTestId(TID.exportDialog).waitFor({ state: 'detached', timeout: 5000 });
    const at = await focusedId(page);
    return at === 'file-menu' ? true : `after Escape the focus is on ${JSON.stringify(at)}, not the File menu button`;
  } finally { await p.close(); }
}
async function I13b(): Promise<true | string> {
  const nb = notBuilt(); if (nb) return nb;
  const c = await setup();
  const p = await open(c, 'he');
  try {
    const page = p.page;
    const rest = await call(c, 'GET', `/projects/${p.pid}/timeline-export?format=otio`);
    if (rest.status !== 200) return `the REST export answered ${rest.status}`;
    const file = path.join(c.art, 'foreign.otio');
    fs.writeFileSync(file, stripped(rest.body.text));
    const before = Object.keys((await call(c, 'GET', `/projects/${p.pid}`)).body.project.sequences).length;
    await openFromMenu(page, TID.menuImport);
    await page.getByTestId(TID.importDialog).waitFor({ timeout: 8000 });
    await page.getByTestId(TID.file).setInputFiles(file);
    await page.getByTestId(TID.summary).waitFor({ timeout: 15000 });
    const hows = await page.locator(`[data-testid^="${TID.media}-"][data-how]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-how')));
    if (hows.length === 0) return 'the plan lists no media row';
    if (hows.some((h) => h !== 'name')) return `media rows are bound ${JSON.stringify(hows)}, expected every one «לפי שם — לבדוק» (name)`;
    if (!/לפי שם — לבדוק/.test((await page.locator(`[data-testid^="${TID.media}-"][data-how]`).first().textContent()) ?? '')) return 'the row does not say «לפי שם — לבדוק»';
    await page.getByTestId(TID.importButton).click();
    await page.getByTestId(TID.importDialog).waitFor({ state: 'detached', timeout: 20000 });
    const after = (await call(c, 'GET', `/projects/${p.pid}`)).body.project;
    const ids = Object.keys(after.sequences);
    if (ids.length !== before + 1) return `the project has ${ids.length} sequences after the import, expected ${before + 1}`;
    const fresh = ids.find((id) => id !== after.mainSequenceId)!;
    await page.waitForSelector(`[role=tab][aria-selected=true][data-sequence-id="${fresh}"]`, { timeout: 8000 }).catch(() => undefined);
    // only the sequence switcher's tabs carry data-sequence-id (the rail and the media panel have tabs of their own)
    const selected = await page.locator('[role=tab][aria-selected=true][data-sequence-id]').first().getAttribute('data-sequence-id');
    if (selected !== fresh) return `the selected tab is ${JSON.stringify(selected)}, not the new sequence ${fresh}`;
    await page.locator('body').click({ position: { x: 2, y: 2 } }).catch(() => undefined);
    await page.keyboard.press('Control+z');
    const gone = await (async () => { for (let i = 0; i < 50; i++) { if (Object.keys((await call(c, 'GET', `/projects/${p.pid}`)).body.project.sequences).length === before) return true; await new Promise((r) => setTimeout(r, 200)); } return false; })();
    return gone ? true : 'one Ctrl+Z did not remove the imported sequence';
  } finally { await p.close(); }
}
async function I13c(): Promise<true | string> {
  const nb = notBuilt(); if (nb) return nb;
  const c = await setup();
  const p = await open(c, 'en');
  try {
    const page = p.page;
    await openFromMenu(page, TID.menuImport);
    await page.getByTestId(TID.importDialog).waitFor({ timeout: 8000 });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await page.getByTestId(TID.importDialog).waitFor({ state: 'detached', timeout: 5000 });
    const at = await focusedId(page);
    return at === 'file-menu' ? true : `after Escape the focus is on ${JSON.stringify(at)}, not the File menu button`;
  } finally { await p.close(); }
}

/** Runs the three rows one at a time on one server and browser, then closes them. */
export async function runInterchangeUi(): Promise<Record<'I13a' | 'I13b' | 'I13c', true | string>> {
  const out = {} as Record<'I13a' | 'I13b' | 'I13c', true | string>;
  try {
    for (const [id, row] of [['I13a', I13a], ['I13b', I13b], ['I13c', I13c]] as const) {
      try { out[id] = await row(); } catch (e) { out[id] = `threw: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400); }
    }
  } finally { await teardown(); }
  return out;
}
