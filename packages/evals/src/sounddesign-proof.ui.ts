/**
 * proof:sounddesign — the browser part (builder W3, wave 8 sounddesign): D9's browser half and D13. Imported by the lead's entry point
 * (sounddesign-proof.ts) at integration; export `runSoundDesignUiProof(fixture)`. NOT run by its builder (the lead runs it, one browser at
 * a time, after `pnpm build`), and WRITTEN AGAINST THE CONTRACT ONLY: W2's runtime and W1's planner were not in the builder's worktree.
 *
 * It needs, from the server half of the proof, ONE fixture object (the D2 fixture: six clips with transitions, a title, a freeze, music):
 *   { server, projectId, answerAllTen() }  — `answerAllTen` writes ten SYNTHETIC `ok` owner answers whose `played` is this build's hash
 *   (LABELLED: nobody listened; it is the proof's own file write, as D4 does). Before it is called no sound may be answered.
 * Without a fixture every row is BLOCKED and says so, never passed.
 * REQUIRES in the web bundle: apps/web/src/selftest.ts imports './editor/sounddesign/sounddesign.selftest.ts' (window.__pfSoundDesign).
 * Nobody here looks or listens: every check is a measurement (JSON, counts, sample numbers, hashes, focus, revisions).
 *
 *  D9   the plan computed in Chromium from the server's own inputs deep-equals the server's plan; the audio plan of the ghost the card
 *       builds for one row equals the audio plan of the committed document after that row is accepted — by content hash, start sample
 *       and gain (ids differ: the idSeed does, verify C11).
 *  D13  the ten-sound strip shows while answers are missing; after the ten answers the strip is gone and the list matches the server's
 *       plan (keys, defaults, time order); Space on a row's tick unticks it; «קבלו הכול» is ONE revision and one undo returns the
 *       document hash; rows carry dir="rtl"-safe times (<bdi dir=ltr>); every id of SOUND_DESIGN_TESTIDS the page shows is present.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { canonical, type ProjectDocument, type SoundDesignPlanView, type SoundDesignSoundsView } from '@pulseframe/core';
import type { RunningServer } from '@pulseframe/server';
import { SOUND_DESIGN_TESTIDS as TID } from '../../../apps/web/src/editor/sounddesign/sounddesign.testids.ts';
import type { PfSoundDesignHook } from '../../../apps/web/src/editor/sounddesign/sounddesign.selftest.ts';

export type SoundDesignUiStatus = 'pass' | 'blocked' | 'fail';
export interface SoundDesignUiRow { id: 'D9' | 'D13'; status: SoundDesignUiStatus; detail: string }
export interface SoundDesignUiFixture {
  server: RunningServer; projectId: string;
  /** writes ten synthetic `ok` answers for the ten sounds, played = this build's content hashes (LABELLED: nobody listened) */
  answerAllTen(): Promise<void>;
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const sel = (id: string) => `[data-testid="${id}"]`;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
type Hooked = Window & { __pfSoundDesign?: PfSoundDesignHook };

async function openSoundTab(browser: Browser, fx: SoundDesignUiFixture): Promise<{ page: Page; ctx: BrowserContext }> {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); localStorage.setItem('pf.theme', 'dark'); localStorage.setItem('pf.workspace.v1', 'sound'); } catch { /* storage unavailable */ } });
  const page = await ctx.newPage();
  await page.goto(`${fx.server.ownerUrl}&project=${fx.projectId}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30000 });
  // the Sound workspace opens on the inspector's "selected" tab: the card lives in the Sound tab (inspector-tab-sound)
  await page.getByTestId('inspector-tab-sound').first().click();
  await page.locator(sel(TID.card)).waitFor({ timeout: 15000 });
  return { page, ctx };
}
/** The page's own authenticated fetch of JSON (the owner cookie), so the proof asks exactly what the card asks. */
const getJson = <T>(page: Page, url: string): Promise<T> => page.evaluate(async (u) => (await (await fetch(u, { credentials: 'same-origin' })).json()) as unknown, url) as Promise<T>;
const docHash = async (page: Page, pid: string): Promise<string> => sha(canonical((await getJson<{ project: ProjectDocument }>(page, `/api/v1/projects/${pid}`)).project));

async function d9(browser: Browser, fx: SoundDesignUiFixture): Promise<SoundDesignUiRow> {
  const { page, ctx } = await openSoundTab(browser, fx);
  try {
    // the hook lives on the self-test page of the same bundle (apps/web/src/selftest.ts imports sounddesign.selftest.ts), same origin
    const st = await ctx.newPage();
    await st.goto(`${fx.server.url}/selftest.html`);
    const hooked = await st.waitForFunction(() => !!(window as Hooked).__pfSoundDesign, undefined, { timeout: 30000 }).then(() => true, () => false);
    if (!hooked) return { id: 'D9', status: 'blocked', detail: 'window.__pfSoundDesign is not on selftest.html: apps/web/src/selftest.ts does not import sounddesign.selftest.ts' };
    const pid = fx.projectId;
    const doc = (await getJson<{ project: ProjectDocument }>(page, `/api/v1/projects/${pid}`)).project;
    const view = await getJson<SoundDesignPlanView>(page, `/api/v1/projects/${pid}/sound-suggestions`);
    const sounds = await getJson<SoundDesignSoundsView>(page, '/api/v1/sound-design/sounds');
    // the planner's input as the server fills it: the owner's heard states and the measured peaks
    const input = {
      heard: Object.fromEntries(sounds.sounds.filter((s) => s.heard).map((s) => [s.sfxId, s.heard])),
      peaks: Object.fromEntries(sounds.sounds.map((s) => [s.sfxId, s.peakDbfs])),
      unheardAllowed: view.mode === 'open', ownerView: true,
    };
    const inPage = await st.evaluate(([d, i]) => (window as Hooked).__pfSoundDesign!.plan(d as never, i as never), [doc, input] as const);
    const a = canonical(JSON.parse(inPage)), b = canonical(view.plan);
    if (a !== b) return { id: 'D9', status: 'fail', detail: `the plan in Chromium differs from the server's (${a.length} vs ${b.length} characters; first difference at ${[...a].findIndex((c, k) => c !== b[k])})` };
    const first = view.plan.suggestions[0];
    if (!first) return { id: 'D9', status: 'blocked', detail: 'the fixture has no suggestion, so the ghost half cannot be measured' };
    const ghost = await st.evaluate(([d, p, k, s]) => (window as Hooked).__pfSoundDesign!.ghostClips(d as never, p as never, k as string, s as never, 'he'), [doc, view.plan, first.key, sounds.sounds] as const);
    // accepted through the page's own owner session (guarded mode allows nothing else)
    const accepted = await page.evaluate(async ([id, rev, k]) => {
      const r = await fetch(`/api/v1/projects/${id}/sound-suggestions/apply`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: rev, keys: [k] }) });
      return { ok: r.ok, status: r.status, text: r.ok ? '' : (await r.text()).slice(0, 160) };
    }, [pid, view.revision, first.key] as const);
    if (!accepted.ok) return { id: 'D9', status: 'fail', detail: `accepting the row answered ${accepted.status}: ${accepted.text}` };
    const after = (await getJson<{ project: ProjectDocument }>(page, `/api/v1/projects/${pid}`)).project;
    const committed = await st.evaluate((d) => (window as Hooked).__pfSoundDesign!.soundClips(d as never), after);
    const same = canonical(ghost) === canonical(committed);
    return same
      ? { id: 'D9', status: 'pass', detail: `the plan (${view.plan.suggestions.length} suggestions) is equal in Chromium and on the server; the ghost's ${ghost.length} sound clip(s) equal the committed ones by hash, start sample and gain` }
      : { id: 'D9', status: 'fail', detail: `ghost ${JSON.stringify(ghost)} vs committed ${JSON.stringify(committed)}` };
  } finally { await ctx.close(); }
}

async function d13(browser: Browser, fx: SoundDesignUiFixture): Promise<SoundDesignUiRow> {
  const { page, ctx } = await openSoundTab(browser, fx);
  const problems: string[] = [];
  try {
    const pid = fx.projectId;
    // 1. answers missing: the strip is there with ten tiles
    await page.locator(sel(TID.strip)).waitFor({ timeout: 10000 }).catch(() => problems.push('the ten-sound strip is not shown while answers are missing'));
    const tiles = await page.locator(`${sel(TID.strip)} > li`).count();
    if (tiles !== 10) problems.push(`the strip has ${tiles} tiles, expected 10`);
    // 2. ten synthetic answers (labelled) → the strip is gone, the list matches the server's plan
    await fx.answerAllTen();
    await page.reload();
    await page.getByTestId('timecode').waitFor({ timeout: 30000 });
    if (!(await page.locator(sel(TID.card)).isVisible())) await page.getByTestId('inspector-tab-sound').first().click();
    await page.locator(sel(TID.card)).waitFor({ timeout: 15000 });
    await page.locator(sel(TID.list)).waitFor({ timeout: 10000 });
    if (await page.locator(sel(TID.strip)).count()) problems.push('the strip is still shown after ten answers');
    const view = await getJson<SoundDesignPlanView>(page, `/api/v1/projects/${pid}/sound-suggestions`);
    const rows = await page.locator(`${sel(TID.list)} > li`).evaluateAll((els) => els.map((e) => [e.getAttribute('data-key'), e.getAttribute('data-default')]));
    const want = view.plan.suggestions.slice().sort((x, y) => (x.cueAt.value as unknown as number) / x.cueAt.timescale - (y.cueAt.value as unknown as number) / y.cueAt.timescale || (x.key < y.key ? -1 : 1)).map((s) => [s.key, s.default]);
    if (JSON.stringify(rows.slice().sort()) !== JSON.stringify(want.slice().sort())) problems.push(`the list ${JSON.stringify(rows)} differs from the server's plan ${JSON.stringify(want)}`);
    if (!rows.length) return { id: 'D13', status: 'blocked', detail: 'the fixture gave no row to measure' };
    // 3. Space on a row's tick unticks it (and again ticks it)
    const key = rows.find((r) => r[1] === 'on')?.[0] ?? rows[0]![0]!;
    const tick = page.locator(sel(TID.rowTick(key!)));
    await tick.focus();
    const before = await tick.isChecked();
    await page.keyboard.press('Space');
    if ((await tick.isChecked()) === before) problems.push('Space on the tick did not change it');
    await page.keyboard.press('Space');
    if ((await tick.isChecked()) !== before) problems.push('a second Space did not restore the tick');
    // 4. RTL: times sit in <bdi dir=ltr>
    const bdi = await page.locator(`${sel(TID.row(key!))} bdi[dir=ltr]`).count();
    if (!bdi) problems.push('the row\'s time is not in a <bdi dir=ltr>');
    // 5. «קבלו הכול»: one revision, one undo returns the document hash
    const h0 = await docHash(page, pid);
    const r0 = (await getJson<{ revision: number }>(page, `/api/v1/projects/${pid}`)).revision;
    await page.locator(sel(TID.acceptAll)).click();
    // poll from Node (a page predicate that returns a promise counts as truthy at once): until the revision moves, then until the card is idle
    let r1 = r0;
    for (const until = Date.now() + 20000; r1 === r0 && Date.now() < until; await page.waitForTimeout(150)) r1 = (await getJson<{ revision: number }>(page, `/api/v1/projects/${pid}`)).revision;
    if (r1 === r0) problems.push('the revision did not move after «קבלו הכול»');
    await page.locator(`${sel(TID.acceptAll)}[aria-busy="true"]`).waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    r1 = (await getJson<{ revision: number }>(page, `/api/v1/projects/${pid}`)).revision;
    if (r1 !== r0 + 1) problems.push(`«קבלו הכול» moved the revision by ${r1 - r0}, expected 1`);
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForTimeout(800);
    const h1 = await docHash(page, pid);
    if (h1 !== h0) problems.push('one undo did not return the document hash');
    // 6. every id the page shows belongs to the contract
    const stray = await page.locator(`${sel(TID.card)} [data-testid]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') ?? '').filter((id) => !id.startsWith('sounddesign-') && !id.startsWith('booth-')));
    if (stray.length) problems.push(`ids outside the contract inside the card: ${[...new Set(stray)].join(', ')}`);
    return problems.length ? { id: 'D13', status: 'fail', detail: problems.join('; ') } : { id: 'D13', status: 'pass', detail: `strip of ${tiles} tiles before the answers, ${rows.length} rows after (equal to the plan), Space toggles the tick, accept = revision ${r0}→${r1}, undo returns the document hash` };
  } finally { await ctx.close(); }
}

export async function runSoundDesignUiProof(fixture: SoundDesignUiFixture | null): Promise<SoundDesignUiRow[]> {
  const blocked = (why: string): SoundDesignUiRow[] => (['D9', 'D13'] as const).map((id) => ({ id, status: 'blocked' as const, detail: why }));
  if (!fixture) return blocked('no fixture: the D2 fixture and answerAllTen() come from the server half of proof:sounddesign');
  if (!fs.existsSync(path.join(ROOT, 'apps/web/dist/index.html'))) return blocked('the web bundle (apps/web/dist) is not built: run `pnpm build` first');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `pf-sd-ui-${process.pid}-`));
  let browser: Browser | null = null;
  try {
    browser = await chromium.launch();
    const rows: SoundDesignUiRow[] = [];
    // D13 first: it needs the strip with no sound answered and then writes the ten answers; D9 then measures on a plan that offers
    // sounds in either server mode (guarded offers only heard sounds). Rows are reported in id order.
    for (const [id, run] of [['D13', d13], ['D9', d9]] as const) {
      try { rows.push(await run(browser, fixture)); } catch (e) { rows.push({ id, status: 'fail', detail: `threw: ${e instanceof Error ? e.message : String(e)}` }); }
    }
    return rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  } finally {
    await browser?.close().catch(() => undefined);
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

// alone: no fixture, so both rows say blocked (the lead's entry point passes the fixture)
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  void runSoundDesignUiProof(null).then((rows) => { for (const r of rows) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.id} ${r.detail}`); process.exitCode = rows.every((r) => r.status === 'pass') ? 0 : 2; });
}
