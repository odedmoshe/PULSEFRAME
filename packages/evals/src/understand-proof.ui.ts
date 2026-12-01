/**
 * proof:understand, part ui (W3): check 17 of understand-proof.ts — «מה יש בקליפ» in the editor, over the real server (port 0) and
 * headless Chromium, with ONE synthetic barcode video made here. The answers of the understand routes, the notes search and the agent
 * provider table are a LABELLED STAND-IN served by the page's network layer (TEST-DOUBLE: «כפיל בדיקה»), because this proof is about
 * what the interface draws and does with answers, never about a model: nothing here says anything about what a real model would write.
 * Checks: the spans in order with «תיאור של … · לא נבדק»; one aria-live; right to left; the keyboard path (ArrowDown/Up, Home/End,
 * Enter = the viewer goes there, Shift+Enter = ONE insert commit); «ביטול התיאורים» sends the pointer's transaction id; the notes section
 * of the search with its chips and the model label; Settings › «מה יש בקליפ» with the connected model offered and the line of what a
 * cloud model receives. Not covered here (needs the server tracks): the «אוטומטי» activity row of a real automatic commit.
 * Exit 0 all pass, 1 a failure, 2 blocked (no web bundle). Run through .artifacts/heavy; temp folder removed at the end.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer, type RunningServer } from '@pulseframe/server';
import { generateBarcodeFixture } from '@pulseframe/fixtures';
import { UNDERSTAND_TESTIDS as ID } from '../../../apps/web/src/editor/understand/understand.testids.ts';
import { SEARCH_TESTIDS as SID } from '../../../apps/web/src/editor/search/search.testids.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const R = { num: 30, den: 1 };
const MODEL = 'TEST-DOUBLE-describer/1';
const TX = 'tx_stub_pointer';

const rt = (frames: number) => T.rt(frames, 30);
const span = (i: number, shots: [number, number], s: number, e: number, over: Record<string, unknown> = {}) => ({ i, shots, startFrame: s, endFrame: e, keys: [s + 1], start: rt(s), end: rt(e), state: 'described', caption: `כפיל בדיקה: קטע ${i + 1}`, captionLang: 'he', ...over });
const NOTES = {
  rate: R, state: 'described', by: { model: MODEL, describer: 'TEST-DOUBLE-describer' }, next: null, heuristic: true, note: 'stub',
  rows: [span(0, [0, 0], 0, 45), span(1, [1, 1], 45, 90, { caption: 'TEST DOUBLE: span two', captionLang: 'en', text: ['F1-210'], size: 'close' }), span(2, [2, 2], 90, 150, { state: 'failed', why: 'invalid_reply', caption: undefined })],
};

interface World { s: RunningServer; base: string; web: boolean; browser: Browser | null; origin: string; cookie: string; file: string }
async function makeWorld(): Promise<World> {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-understand-ui-'));
  const file = (await generateBarcodeFixture({ out: path.join(base, 'fx', 'clip.mp4'), frames: 150, fps: R })).file;
  const webDist = path.join(ROOT, 'apps/web/dist');
  const web = fs.existsSync(path.join(webDist, 'index.html'));
  const s = await startServer({ port: 0, dataDir: path.join(base, 'data'), ...(web ? { webDist } : {}), speechPython: null, voicePython: null, backupDir: null });
  const origin = s.url;
  const cookie = (await fetch(`${origin}/api/v1/session`, { headers: { origin, connection: 'close', 'x-pf-owner-key': s.auth.tokens.owner } })).headers.get('set-cookie')!.split(';')[0]!;
  return { s, base, web, browser: web ? await chromium.launch() : null, origin, cookie, file };
}
async function call(w: World, method: string, p: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await fetch(`${w.origin}/api/v1${p}`, { method, headers: { origin: w.origin, cookie: w.cookie, connection: 'close', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.json() as Promise<any>;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
async function stub(page: Page, seen: { undoBodies: unknown[]; starts: unknown[]; settingsPuts: unknown[] }) {
  const asset = () => page.evaluate(() => (window as unknown as { __assetId?: string }).__assetId ?? '');
  void asset;
  await page.route(/\/api\/v1\/projects\/[^/]+\/understand$/, async (r) => {
    if (r.request().method() === 'POST') { seen.starts.push(JSON.parse(r.request().postData() ?? '{}')); return r.fulfill(json({ jobId: 'job_stub', joined: false, describer: 'ready' }, 202)); }
    const id = new URL(r.request().url()).searchParams.get('x') ?? '';
    void id;
    return r.fulfill(json({ describer: { state: 'ready', providerId: 'openai', model: 'gpt-stub', local: false, framesPerSpan: 3, sends: 'frames', detail: null }, settings: { version: 1, auto: true, density: 10, describer: { providerId: 'openai', model: 'gpt-stub' } },
      assets: [{ assetId: STATE.assetId, state: 'described', shots: 3, spans: 3, described: 2, failed: 1, model: MODEL, transactionId: TX }], job: null, last: { jobId: 'job_stub_last', status: 'failed', state: 'describing', error: 'spend_limit_reached', spentCents: 24.9, limitCents: 25 }, heuristic: true }));
  });
  await page.route(/\/assets\/[^/]+\/notes\?/, (r) => r.fulfill(json({ assetId: STATE.assetId, ...NOTES })));
  await page.route(/\/api\/v1\/projects\/[^/]+\/undo$/, async (r) => { seen.undoBodies.push(JSON.parse(r.request().postData() ?? '{}')); return r.fulfill(json({ revision: 1, committed: true, summary: 'stub', affectedIds: [], results: [] })); });
  await page.route(/\/api\/v1\/projects\/[^/]+\/search$/, async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    return r.fulfill(json({ exact: [], picture: [], pictureState: 'not_built', notesState: 'partly', notes: [{ assetId: STATE.assetId, start: rt(45), end: rt(90), sources: ['seen', 'onscreen'], snippet: 'TEST DOUBLE: span two', by: MODEL }], heuristic: true, note: 'stub' }));
  });
  await page.route(/\/api\/v1\/understand\/settings$/, async (r) => {
    if (r.request().method() === 'PUT') seen.settingsPuts.push(JSON.parse(r.request().postData() ?? '{}'));
    return r.fulfill(json({ settings: { version: 1, auto: true, density: 10, describer: { providerId: 'openai', model: 'gpt-stub' } }, describer: { state: 'ready', providerId: 'openai', model: 'gpt-stub', local: false, framesPerSpan: 3, sends: 'frames', detail: null } }));
  });
  await page.route(/\/api\/v1\/agent\/providers$/, (r) => r.fulfill(json({ providers: [{ id: 'openai', family: 'openai-chat', baseUrl: 'x', model: null, needsKey: true, keySet: true, keyAddedAt: null, unencrypted: false, compatNote: false, local: false }, { id: 'xai', family: 'openai-chat', baseUrl: 'x', model: null, needsKey: true, keySet: false, keyAddedAt: null, unencrypted: false, compatNote: false, local: false }], defaultProviderId: 'openai' })));
  await page.route(/\/api\/v1\/agent\/models$/, (r) => r.fulfill(json({ problem: null, ownerRows: [], rows: [{ providerId: 'openai', id: 'gpt-stub', label: 'gpt-stub', contextTokens: null, maxOutputTokens: null, priceInPerMTok: null, priceOutPerMTok: null, vision: true, readAt: '2026-11-01', source: 'stub' }, { providerId: 'openai', id: 'gpt-text', label: 'gpt-text', contextTokens: null, maxOutputTokens: null, priceInPerMTok: null, priceOutPerMTok: null, vision: false, readAt: '2026-11-01', source: 'stub' }] })));
}
const STATE = { assetId: '' };

async function check(): Promise<true | string> {
  const w = await makeWorld();
  try {
    if (!w.browser) return 'BLOCKED: the web bundle is missing (`pnpm build`)';
    const pid = (await call(w, 'POST', '/projects', { name: 'understand ui', width: 640, height: 360, frameRate: R })).project.id as string;
    const up = await fetch(`${w.origin}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { origin: w.origin, cookie: w.cookie, connection: 'close', 'x-filename': encodeURIComponent('clip.mp4'), 'content-type': 'video/mp4' }, body: fs.readFileSync(w.file) });
    STATE.assetId = ((await up.json()) as { assetId: string }).assetId;
    const errors: string[] = [];
    const seen = { undoBodies: [] as unknown[], starts: [] as unknown[], settingsPuts: [] as unknown[] };
    const ctx = await w.browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); } catch { /* storage unavailable */ } });
    page.on('pageerror', (e) => errors.push(String(e)));
    await stub(page, seen);
    await page.goto(`${w.s.ownerUrl}&project=${pid}`);
    await page.getByTestId('timecode').waitFor({ timeout: 30000 });

    // ---- the source viewer
    await page.getByTestId('rail-media').click();
    await page.getByTestId(`more-${STATE.assetId}`).waitFor({ timeout: 20000 });
    await page.getByTestId(`more-${STATE.assetId}`).click();
    await page.getByTestId(`view-${STATE.assetId}`).click();
    await page.getByTestId('source-viewer').waitFor();
    await page.getByTestId(ID.row(0)).waitFor({ timeout: 15000 });
    const starts = await page.locator('[data-testid^="understand-row-"][role="option"]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-start-frame'))));
    if (JSON.stringify(starts) !== '[0,45,90]') return `rows not in order: ${starts}`;
    const by = await page.getByTestId(ID.by).allInnerTexts();
    if (by.length !== 2 || !by.every((t) => t.includes(MODEL) && t.includes('לא נבדק'))) return `model chips: ${JSON.stringify(by)}`;
    if (!(await page.getByTestId(ID.failed).innerText()).includes('לא תואר')) return 'failed row line missing';
    if (!(await page.getByTestId(ID.otherLang).innerText()).includes('באנגלית')) return 'the English chip is missing on the English caption';
    if (!(await page.getByTestId(ID.onScreen).innerText()).includes('F1-210')) return 'on-screen text missing';
    const live = await page.getByTestId(ID.panel).locator('[aria-live], [role="status"], [role="alert"]').count();
    if (live !== 1) return `the panel has ${live} live regions, expected 1`;
    if ((await page.getByTestId(ID.panel).evaluate((e) => getComputedStyle(e).direction)) !== 'rtl') return 'the panel is not right to left';
    if (!(await page.getByTestId(ID.state).innerText()).includes('תואר')) return `state line: ${await page.getByTestId(ID.state).innerText()}`;
    const spent = await page.getByTestId(ID.costAfter).innerText();
    if (!spent.includes('25') || !spent.includes('24.9') || !spent.includes('«תיאור הקליפים»')) return `the spend line after the run: ${spent}`;

    // ---- keyboard
    await page.getByTestId(ID.row(0)).focus();
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
    await page.keyboard.press('ArrowDown');
    if ((await focused()) !== ID.row(1)) return `ArrowDown: ${await focused()}`;
    await page.keyboard.press('End');
    if ((await focused()) !== ID.row(2)) return `End: ${await focused()}`;
    await page.keyboard.press('Home');
    if ((await focused()) !== ID.row(0)) return `Home: ${await focused()}`;
    await page.keyboard.press('ArrowDown');
    const before = await page.getByTestId('source-timecode').innerText();
    await page.keyboard.press('Enter');
    await page.waitForFunction((b) => document.querySelector('[data-testid=source-timecode]')?.textContent !== b, before, { timeout: 5000 });
    const rev0 = (await call(w, 'GET', `/projects/${pid}`)).revision as number;
    await page.keyboard.press('Shift+Enter');
    await page.waitForFunction(async ([p, r]) => (await (await fetch(`/api/v1/projects/${p}`, { credentials: 'same-origin' })).json()).revision > Number(r), [pid, rev0], { timeout: 10000 });
    const rev1 = (await call(w, 'GET', `/projects/${pid}`)).revision as number;
    if (rev1 !== rev0 + 1) return `Shift+Enter made ${rev1 - rev0} revisions, expected 1`;

    // ---- undo sends the pointer's transaction
    await page.getByTestId(ID.undo).click();
    await page.waitForFunction(() => document.querySelector('[data-testid=understand-state]')?.textContent?.includes('בוטלו'), undefined, { timeout: 5000 });
    if (JSON.stringify(seen.undoBodies) !== JSON.stringify([{ transactionId: TX }])) return `undo body: ${JSON.stringify(seen.undoBodies)}`;
    await page.getByTestId('source-close').click();

    // ---- the search section
    await page.getByTestId('media-search').fill('כפיל');
    await page.getByTestId(ID.sectionNotes).waitFor({ timeout: 10000 });
    await page.locator(`[data-testid="${SID.row}"][data-section="notes"]`).first().waitFor({ timeout: 10000 });
    const srow = page.locator(`[data-testid="${SID.row}"][data-section="notes"]`).first();
    const text = await srow.innerText();
    if (!text.includes('לפי התיאור') || !text.includes('בטקסט על המסך') || !text.includes(MODEL) || !text.includes('לא נבדק')) return `notes row: ${text}`;
    if (!(await page.getByTestId(ID.notesState).innerText()).includes('רק חלק')) return `notes state: ${await page.getByTestId(ID.notesState).innerText()}`;
    await page.getByTestId('media-search').fill('');

    // ---- Settings
    await page.getByTestId('rail-settings').click();
    await page.getByTestId(ID.settings).waitFor({ timeout: 10000 });
    const opts = await page.getByTestId(ID.describer).locator('option').allInnerTexts();
    if (opts.length !== 2 || !opts[1]!.includes('gpt-stub') || opts.some((o) => o.includes('gpt-text') || o.includes('xai'))) return `describer options: ${JSON.stringify(opts)}`;
    if (!(await page.getByTestId(ID.sends).innerText()).includes('768')) return 'the line of what a cloud model receives is missing';
    await page.getByTestId(ID.describer).selectOption('');
    await page.waitForFunction(() => true);
    if (!seen.settingsPuts.some((b) => JSON.stringify(b) === '{"describer":null}')) return `settings puts: ${JSON.stringify(seen.settingsPuts)}`;
    if (errors.length) return `page errors: ${errors.slice(0, 3).join(' | ')}`;
    return true;
  } finally {
    await w.browser?.close();
    await w.s.close();
    fs.rmSync(w.base, { recursive: true, force: true });
  }
}

/** The ui part for the aggregator (understand-proof.ts): check 17. */
export const UNDERSTAND_PROOF_UI = { built: true, checks: { '17': async (): Promise<true | string> => { try { return await check(); } catch (e) { return `threw: ${(e as Error).stack?.slice(0, 700) ?? e}`; } } }, evidence: {} as Record<string, unknown> };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let r: true | string;
  try { r = await check(); } catch (e) { r = `threw: ${(e as Error).stack?.slice(0, 700) ?? e}`; }
  const blocked = r !== true && r.startsWith('BLOCKED');
  console.log(`${r === true ? 'PASS' : blocked ? 'BLOCKED' : 'FAIL'} 17 (ui)${r === true ? '' : `: ${r}`}`);
  process.exit(r === true ? 0 : blocked ? 2 : 1);
}
