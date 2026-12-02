/**
 * proof:generate, the browser rows (wave 8 generate, W3; G17 moved onto the labelled double at integration): G17 (the «יצירה» tab by
 * keyboard) and the four states of G18 for a11y-audit (generate-empty, generate-running, generate-candidates, generate-refused).
 * Headless Chromium against the REAL server (startServer { port: 0 }) and the BUILT web app (`pnpm build` first).
 *
 * G17 runs the whole path: the server's real runtime, the real Gemini adapter and transport, against the LABELLED double
 * `double: gemini-gen` (127.0.0.9, port 0) through startServer's labelled `generateTest` seam (adapter base URL = the double, the address
 * policy that calls 127.0.0.9 public). No service is contacted; the key is the double's labelled stand-in. Every wire shape is "from
 * documentation or W2's reading, not verified": a pass proves the editor's own path, never the service, and nobody looks at a candidate.
 * G17: type the words; the estimate and the sent line appear BEFORE anything is sent (the double has no request); Ctrl+Enter starts ONE
 * request (the double then sees the typed words); Esc with the focus in the prompt moves the focus to «ביטול» and cancels nothing (the
 * first answer is held 2.5 s by the double); the listbox: the arrow toward the end of the line (ArrowLeft in Hebrew) moves to candidate 2,
 * Enter applies it AT THE PLAYHEAD on a new track — checked in the project: ONE revision, a clip of the generated asset at 0 for 3 s on a
 * new track, provenance.generation candidate 2 of 2; ONE undo removes the clip and the asset (G5) — and L keeps candidate 1 in the
 * library only (an asset, no clip). The panel is right-to-left in Hebrew and the prompt is dir="auto".
 *
 * The four a11y states keep ONE labelled stand-in (`page.route`, installStandIn below) so each state is shown on demand in both themes:
 * shapes of the contract (core generateContract.ts) and a synthetic 8×8 PNG — TEST STAND-IN, it proves rendering, never a service.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer, type RunningServer } from '@pulseframe/server';
import { defaultAddressPolicy } from '@pulseframe/server/connectors/fetch.ts';
import { createGeminiAdapter } from '@pulseframe/providers';
import { doublePolicy, GEMINI_DOUBLE_KEY, startGeminiDouble, type GeminiDouble } from './doubles/generate/gemini.ts';
import { codedPng } from './doubles/generate/media.ts';
import { GENERATE_TESTIDS as TID } from '../../../apps/web/src/editor/generate/generate.testids.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const R = { num: 30, den: 1 };
/** a valid 8×8 PNG (grey), synthetic: made at module load, never read from disk */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIAQMAAAD+wSzIAAAABlBMVEWAgIAAAAB0qJo3AAAAD0lEQVQI12P4z8AARBBIAAAJ8gH/lJc9GQAAAABJRU5ErkJggg==', 'base64');

export type StandInMode = 'running' | 'candidates' | 'refused';
export interface StandIn { calls: { start: unknown[]; estimate: unknown[]; cancel: number; apply: any[]; get: number } }
const view = (over: Record<string, unknown>) => ({
  jobId: 'gen_standin', projectId: 'p', status: 'running', state: 'sending', stage: 'waiting', service: 'gemini', model: 'm1', task: 'image', prompt: 'x', requestedBy: 'user:local', sent: [], sentLine: { he: 'נשלח ל־Gemini: הטקסט בלבד', en: 'Sent to Gemini: the words only' },
  cost: { estimatedCents: 12, actualCents: null, basis: 'unknown', ledger: [] }, candidates: [], refused: null, failure: null, warnings: [], elapsedSeconds: 3, wireStatus: 'documented-unverified', ...over,
});
const cands = (pid: string) => [0, 1].map((i) => ({ index: i, of: 2, kind: 'image', contentHash: `sha256:${String(i).repeat(64)}`, bytes: PNG.length, mimeType: 'image/png', w: 8, h: 8, appliedAssetId: null, dismissed: false, url: `/api/v1/projects/${pid}/generate/gen_standin/candidates/${i}`, keepUntil: '2026-12-09T00:00:00Z' }));

/** Installs the labelled stand-in for the generate routes on this page. `mode` decides what the request ends as; `afterPolls` GETs of the job pass first. */
export async function installStandIn(page: Page, mode: StandInMode, afterPolls = 2): Promise<StandIn> {
  const st: StandIn = { calls: { start: [], estimate: [], cancel: 0, apply: [], get: 0 } };
  const json = (route: import('playwright').Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api\/v1/, '');
    const m = req.method();
    if (p === '/generate' && m === 'GET') return json(route, [{ id: 'gemini', name: { he: 'Gemini (דוגמה)', en: 'Gemini (stand-in)' }, where: 'cloud', state: 'ready', keySource: 'generate', keyAddedAt: '2026-12-01T00:00:00Z', next: null,
      models: [{ id: 'm1', label: 'Stand-in model', tasks: ['image', 'image-edit'], sizes: ['1024x1024', '2048x2048'], price: { usd: 0.0504, unit: 'image', readAt: '2026-12-01', source: 'TEST STAND-IN', confirmed: false, stale: false }, watermark: 'synthid' }],
      terms: [{ id: 't1', text: 'TEST STAND-IN terms line', source: 'stand-in', readAt: '2026-12-01', verify: true }], wireStatus: 'documented-unverified', cancel: 'x' }]);
    if (p === '/generate/limits' && m === 'GET') return json(route, { limits: { perRequestCents: 100, monthlyCents: 500 }, month: '2026-12', spentCents: 0, heldCents: 0, held: [] });
    const g = /^\/projects\/([^/]+)\/generate(?:\/([^/]+))?(?:\/(estimate|cancel|apply|dismiss|candidates\/(\d+)))?$/.exec(p);
    if (!g) return route.fallback();
    const [, pid, id, sub, idx] = g;
    if (id === 'estimate' || (!id && sub === 'estimate')) {
      const b = JSON.parse(req.postData() ?? '{}'); st.calls.estimate.push(b);
      const n = b.candidates ?? 2;
      return json(route, { service: 'gemini', model: 'm1', task: b.task, candidates: n, cents: 6 * n, basis: 'price-table', priceReadAt: '2026-12-01T00:00:00Z', priceStale: false, limits: { perRequestCents: 100, monthlyCents: 500 }, overLimit: null, sent: [], sentLine: { he: 'נשלח ל־Gemini: הטקסט בלבד', en: 'Sent to Gemini: the words only' }, lines: [], wireStatus: 'documented-unverified' });
    }
    if (!id && m === 'POST') { st.calls.start.push(JSON.parse(req.postData() ?? '{}')); return json(route, view({ projectId: pid, elapsedSeconds: 0 }), 202); }
    if (id && !sub && m === 'GET') {
      st.calls.get++;
      if (st.calls.get <= afterPolls || mode === 'running') return json(route, view({ projectId: pid, elapsedSeconds: st.calls.get }));
      return json(route, mode === 'refused'
        ? view({ projectId: pid, status: 'failed', state: 'refused', stage: null, refused: { providerCode: 'SAFETY', providerText: 'TEST STAND-IN: the service says it will not make this picture.' } })
        : view({ projectId: pid, status: 'succeeded', state: 'held', stage: null, candidates: cands(pid!), cost: { estimatedCents: 12, actualCents: 12, basis: 'price-table', ledger: [] } }));
    }
    if (sub === 'cancel') { st.calls.cancel++; return json(route, view({ projectId: pid, status: 'canceled', state: 'canceled', stage: null, failure: { code: 'canceled', message: 'm', hint: 'h' } })); }
    if (sub?.startsWith('candidates')) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (sub === 'apply') { st.calls.apply.push(JSON.parse(req.postData() ?? '{}')); return json(route, { revision: 99, transactionId: 'tx', assetId: 'a', clipId: null, trackId: null, deduplicated: false }); }
    void idx;
    return route.fallback();
  });
  return st;
}

interface Ctx { s: RunningServer; browser: Browser; art: string; h: Record<string, string>; dbl: GeminiDouble; pics: Buffer[] }
let ctxP: Promise<Ctx> | null = null;
function setup(): Promise<Ctx> {
  ctxP ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) throw new Error('BLOCKED: the web bundle (apps/web/dist) is not built: run `pnpm build` first');
    const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-ui-'));
    const pics = [codedPng(0x0c01, art), codedPng(0x0c02, art)];
    const dbl = await startGeminiDouble({ fallback: { kind: 'pictures', pngs: [pics[1]!] } });
    // TEST/PROOF seam (labelled): the real adapter against the double and the policy that lets the downloader reach 127.0.0.9
    const s = await startServer({ port: 0, dataDir: path.join(art, 'data'), speechPython: null, voicePython: null, backupDir: null }, { generateTest: { adapters: { gemini: createGeminiAdapter({ baseUrl: dbl.url }) }, addressPolicy: doublePolicy(defaultAddressPolicy) } });
    const browser = await chromium.launch();
    const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, connection: 'close', 'x-pf-owner-key': s.auth.tokens.owner } })).headers.get('set-cookie')!.split(';')[0]!;
    const h = { origin: s.url, cookie, connection: 'close' };
    const k = await fetch(`${s.url}/api/v1/generate/gemini/credentials`, { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ key: GEMINI_DOUBLE_KEY }) });
    if (k.status !== 200) throw new Error(`the double's key could not be stored: ${k.status}`);
    return { s, browser, art, h, dbl, pics };
  })();
  return ctxP;
}
async function teardown() {
  if (!ctxP) return;
  const c = await ctxP;
  await c.browser.close().catch(() => undefined);
  await c.s.close().catch(() => undefined);
  await c.dbl.close().catch(() => undefined);
  fs.rmSync(c.art, { recursive: true, force: true });
  ctxP = null;
}
const call = async (c: Ctx, method: string, p: string, body?: unknown) => {
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...c.h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const focusedId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
const has = (page: Page, id: string, ms = 8000) => page.getByTestId(id).first().waitFor({ timeout: ms }).then(() => true, () => false);

/** A project with one title (so the start hub is not shown), the editor open on it in `lang`, the «יצירה» tab open (the real routes). */
async function openCreate(c: Ctx, lang: 'he' | 'en') {
  const pid = (await call(c, 'POST', '/projects', { name: 'generate-ui', width: 320, height: 180, frameRate: R })).body.project.id as string;
  const t = await call(c, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_text', args: { text: 'שלום', start: T.frameTime(0, R), duration: T.frameTime(30, R) } }] });
  if (t.status !== 200) throw new Error(`transaction failed: ${JSON.stringify(t.body).slice(0, 200)}`);
  const ctx = await c.browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(({ lang: l }) => { try { localStorage.setItem('pf.lang', l); localStorage.setItem('pf.ai.tab.v1', 'create'); localStorage.removeItem(`pf.gen.job.x`); } catch { /* storage unavailable */ } }, { lang });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  await page.goto(`${c.s.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  await page.getByTestId('rail-ai').click();
  await page.locator('[data-testid=ai-tab][data-tab=create]').click();
  return { page, ctx, pid, close: () => ctx.close() };
}
const typeAndEstimate = async (page: Page, text: string): Promise<string | null> => {
  await page.getByTestId(TID.prompt).focus();
  await page.keyboard.type(text);
  if (!(await has(page, TID.sentLine))) return 'no sent line after typing: the estimate did not arrive';
  return null;
};

async function G17(): Promise<true | string> {
  const c = await setup();
  const p = await openCreate(c, 'he');
  const doc = () => c.s.store.getProject(p.pid).doc;
  const rev = () => c.s.store.getProject(p.pid).revision;
  const generated = () => Object.values(doc().assets).filter((a: any) => a.provenance?.generation) as any[];
  const clipsOf = (assetId: string) => Object.values(doc().sequences).flatMap((q: any) => q.tracks.flatMap((t: any) => t.clips.filter((k: any) => k.assetId === assetId).map((k: any) => ({ ...k, trackId: t.id }))));
  try {
    const { page } = p;
    const seen0 = c.dbl.seen.length;
    const posts = () => c.dbl.seen.length - seen0;
    if (!(await has(page, TID.panel))) return 'the «יצירה» tab shows no panel';
    // the palette's «יצירת תמונה…» from another rail opens the «יצירה» tab (no timer: the request waits in its channel until the tab draws)
    await page.getByTestId('rail-media').click().catch(() => undefined);
    await page.getByTestId('open-palette').click();
    await page.getByTestId('palette-input').fill('יצירת תמונה');
    await page.getByTestId('palette-generate').waitFor({ timeout: 8000 });
    await page.getByTestId('palette-generate').click();
    if (!(await has(page, TID.panel))) return 'the palette\'s «יצירת תמונה…» did not open the «יצירה» tab';
    if ((await page.locator('[data-testid=ai-tab][data-tab=create]').getAttribute('aria-selected')) !== 'true') return 'after the palette row the «יצירה» tab is not the selected one';
    if ((await page.getByTestId(TID.prompt).getAttribute('dir')) !== 'auto') return 'the prompt box is not dir="auto"';
    if ((await page.getByTestId(TID.panel).evaluate((el) => getComputedStyle(el).direction)) !== 'rtl') return 'the panel is not right-to-left in Hebrew';
    const words = 'סירה קטנה בשקיעה';
    const miss = await typeAndEstimate(page, words); if (miss) return miss;
    if (posts() !== 0) return `${posts()} request(s) reached the double before «יצירה עכשיו» was pressed`;
    const est = (await page.getByTestId(TID.estimate).textContent()) ?? '';
    if (!/\d/.test(est)) return `the estimate line shows no amount: ${JSON.stringify(est)}`;
    if (!(await page.getByTestId(TID.notTried).count())) return 'no «השירות לא נוסה כאן עדיין» line for a service not tried here';
    // the first answer is held by the double so Esc lands while the request runs; the second answers at once
    c.dbl.answers.push({ kind: 'pictures', pngs: [c.pics[0]!], delayMs: 2500 }, { kind: 'pictures', pngs: [c.pics[1]!] });
    const tracks0 = doc().sequences[doc().mainSequenceId]!.tracks.length;
    await page.keyboard.press('Control+Enter');
    if (!(await has(page, TID.job))) return 'Ctrl+Enter started no job row';
    const jobs = () => c.s.store.db.prepare("SELECT id FROM jobs WHERE type = 'generate.run' AND project_id = ?").all(p.pid) as { id: string }[];
    for (let i = 0; i < 50 && posts() < 1; i++) await page.waitForTimeout(100);
    if (jobs().length !== 1) return `${jobs().length} requests started by one Ctrl+Enter, expected 1`;
    if (c.dbl.seen[seen0]?.prompt !== words) return `the double received the words ${JSON.stringify(c.dbl.seen[seen0]?.prompt)}`;
    await page.getByTestId(TID.prompt).focus();
    await page.keyboard.press('Escape');
    if ((await focusedId(page)) !== TID.cancel) return `after Esc the focus is on ${JSON.stringify(await focusedId(page))}, expected «ביטול» (the request should still be running)`;
    if (!(await has(page, TID.candidates, 20000))) return `no candidates after the request finished (double requests ${posts()})`;
    const job = c.s.generate.get({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] } as never, p.pid, jobs()[0]!.id);
    if (job.status !== 'succeeded' || job.candidates.length !== 2) return `Esc or the run did not leave 2 held candidates: ${JSON.stringify({ status: job.status, failure: job.failure })}`;
    if (job.warnings.some((w) => /^canceled/.test(String(w.code)))) return 'Esc cancelled the request by itself';
    await page.getByTestId(TID.candidates).focus();
    await page.keyboard.press('ArrowLeft'); // Hebrew: the arrow toward the end of the line
    if ((await page.getByTestId(TID.candidate(1)).getAttribute('aria-selected')) !== 'true') return 'ArrowLeft in Hebrew did not move to candidate 2';
    const r0 = rev();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 80 && rev() === r0; i++) await page.waitForTimeout(100);
    if (rev() !== r0 + 1) return `Enter on candidate 2 made ${rev() - r0} revisions, expected ONE`;
    const placed = generated().find((a) => a.provenance.generation.candidate?.index === 1);
    if (!placed) return 'no asset of candidate 2 in the project after Enter';
    const g = placed.provenance.generation;
    if (g.prompt !== words || g.candidate.of !== 2 || g.service !== 'gemini' || JSON.stringify(g).includes(GEMINI_DOUBLE_KEY) || /https?:\/\//.test(JSON.stringify(g))) return `the record: ${JSON.stringify(g).slice(0, 300)}`;
    const cl = clipsOf(placed.id);
    const seq = doc().sequences[doc().mainSequenceId]!;
    if (cl.length !== 1 || cl[0].start.value !== '0' || !(Number(cl[0].duration.value) / cl[0].duration.timescale === 3) || seq.tracks.length !== tracks0 + 1) return `the placement: ${JSON.stringify({ clips: cl.map((k: any) => ({ start: k.start, duration: k.duration, trackId: k.trackId })), tracks: [tracks0, seq.tracks.length] })}`;
    // ONE undo removes the clip and the asset (G5 in the browser path)
    const u = await call(c, 'POST', `/projects/${p.pid}/undo`, {});
    if (u.status !== 200 || doc().assets[placed.id] || clipsOf(placed.id).length) return `one undo left ${JSON.stringify({ status: u.status, asset: !!doc().assets[placed.id], clips: clipsOf(placed.id).length })}`;
    await page.getByTestId(TID.candidates).focus();
    await page.keyboard.press('Home');
    const r1 = rev();
    await page.keyboard.press('l');
    for (let i = 0; i < 80 && rev() === r1; i++) await page.waitForTimeout(100);
    const lib = generated().find((a) => a.provenance.generation.candidate?.index === 0);
    if (rev() !== r1 + 1 || !lib || clipsOf(lib.id).length) return `L did not keep candidate 1 in the library only: ${JSON.stringify({ revisions: rev() - r1, asset: !!lib, clips: lib ? clipsOf(lib.id).length : null })}`;
    evidence.G17 = { doubleRequests: posts(), jobId: job.jobId, placed: { assetId: placed.id, clip: { start: cl[0].start, duration: cl[0].duration }, newTrack: true, undone: true }, libraryOnly: lib.id, record: { service: g.service, model: g.model, candidate: g.candidate, cost: g.cost, sent: g.sent, wireStatus: g.wireStatus } };
    return true;
  } finally { await p.close(); }
}
export const evidence: Record<string, unknown> = {};
const wrap = (fn: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await fn(); } catch (e) { const m = String((e as Error)?.stack ?? e); return m.startsWith('Error: BLOCKED') ? m.slice(7) : `threw: ${m.slice(0, 500)}`; } };
export const GENERATE_PROOF_UI = { name: 'browser (W3, on the labelled double)', built: true as const, evidence, checks: { G17: async () => { try { return await wrap(G17)(); } finally { await teardown(); } } } };
/** G17 as generate-proof.ts loads it: true, or one sentence ("BLOCKED: …" when it cannot run here). Closes the server and the browser. */
export async function runGenerateUiCheck(): Promise<true | string> {
  return GENERATE_PROOF_UI.checks.G17();
}

// ---------------------------------------------------------------- the four states of G18 (registered by the lead in a11y-audit.ts)
export interface GenerateA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface GenerateA11yScenario {
  id: 'generate-empty' | 'generate-running' | 'generate-candidates' | 'generate-refused';
  prepare(ctx: GenerateA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: GenerateA11yCtx): Promise<void>;
}
/** The audit page already has the editor open on a project; the generate routes are answered by the labelled stand-in installed here (once per page and mode). */
const installed = new WeakMap<Page, { mode: StandInMode; st: StandIn }>();
async function openTab(ctx: GenerateA11yCtx, mode: StandInMode): Promise<StandIn> {
  const { page } = ctx;
  const have = installed.get(page);
  let st = have?.st;
  if (!have || have.mode !== mode) {
    if (have) await page.unroute('**/api/v1/**').catch(() => undefined);
    st = await installStandIn(page, mode, 1);
    installed.set(page, { mode, st });
  }
  if (!(await page.getByTestId('ai-tools').count())) await page.getByTestId('rail-ai').click().catch(() => undefined);
  await page.locator('[data-testid=ai-tab][data-tab=create]').click().catch(() => undefined);
  await page.getByTestId(TID.panel).waitFor({ timeout: 8000 }).catch(() => undefined);
  return st!;
}
async function run(ctx: GenerateA11yCtx, mode: StandInMode, until: string): Promise<boolean> {
  const { page } = ctx;
  await openTab(ctx, mode);
  const box = page.getByTestId(TID.prompt);
  await box.fill(ctx.lang === 'he' ? 'סירה קטנה בשקיעה' : 'a small boat at sunset').catch(() => undefined);
  await page.getByTestId(TID.sentLine).waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByTestId(TID.run).click().catch(() => undefined);
  return has(page, until, 15000);
}
const done = async (ctx: GenerateA11yCtx) => { await ctx.page.unroute('**/api/v1/**').catch(() => undefined); installed.delete(ctx.page); try { await ctx.page.evaluate(() => localStorage.clear()); } catch { /* storage unavailable */ } };
export const generateA11yScenarios: GenerateA11yScenario[] = [
  { id: 'generate-empty', async prepare(ctx) { await openTab(ctx, 'running'); return { shown: (await ctx.page.getByTestId(TID.panel).count()) === 1 && (await ctx.page.getByTestId(TID.job).count()) === 0, modal: false }; }, leave: done },
  { id: 'generate-running', async prepare(ctx) { const ok = await run(ctx, 'running', TID.cancel); return { shown: ok, modal: false }; }, leave: done },
  { id: 'generate-candidates', async prepare(ctx) { const ok = await run(ctx, 'candidates', TID.candidates); return { shown: ok, modal: false, detail: { options: await ctx.page.locator('[role=option][data-testid^="generate-candidate-"]').count() } }; }, leave: done },
  { id: 'generate-refused', async prepare(ctx) { const ok = await run(ctx, 'refused', TID.refused); return { shown: ok, modal: false }; }, leave: done },
];
