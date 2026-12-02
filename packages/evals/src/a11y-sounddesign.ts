/**
 * The accessibility audit scenarios of «הצעות סאונד» (wave 8 sounddesign, integration): the card in the Sound panel in five states —
 * the ten-sound strip while no sound is answered, one tile open (its player and «טוב» / «לא טוב»), the suggestion list after ten
 * answers, a row's «החליפו» group open, and the «הוסרו ביד» / kept (cue-gone) sections after an acceptance, a hand delete of one sound
 * and of another sound's anchor. Each in the language and theme (dark and light) the audit runs it in; each scenario PREPARES the page
 * and says whether the state is shown (never assumed); a11y-audit.ts runs its full heuristic on it.
 *
 * REAL, said exactly: the audit's own server and the owner's own session; the real sound-suggestion and booth routes; «קבלו הכול» is
 * the card's own button. The ten answers are LABELLED synthetic `ok` answers written through the booth's PUT route with `played` = this
 * server's own hash (nobody listened); they are deleted again when the last scenario leaves, so the booth's own scenarios see no answer
 * from here. The project is a scratch project of four titles (one per audit run), made through the transactions route.
 */
import type { Page } from 'playwright';
import { SOUND_DESIGN_TESTIDS as ID } from '../../../apps/web/src/editor/sounddesign/sounddesign.testids.ts';

export interface SoundDesignA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface SoundDesignA11yScenario {
  id: 'sounddesign-strip' | 'sounddesign-tile-open' | 'sounddesign-list' | 'sounddesign-replace' | 'sounddesign-removed-kept';
  prepare(ctx: SoundDesignA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: SoundDesignA11yCtx): Promise<void>;
}
const sel = (id: string) => `[data-testid="${id}"]`;
const rt = (n: number) => ({ value: String(n), timescale: 1 });

async function api(page: Page, method: 'GET' | 'POST' | 'PUT' | 'DELETE', p: string, body?: unknown): Promise<{ status: number; body: any }> {
  const origin = new URL(page.url()).origin;
  const r = await page.context().request.fetch(`${origin}/api/v1${p}`, { method, ...(body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return { status: r.status(), body: JSON.parse(text) }; } catch { return { status: r.status(), body: text }; }
}
interface SoundRow { sfxId: string; boothItemId: string; recipe?: string; contentSha256: string | null }
async function clearAnswers(page: Page): Promise<void> {
  const rows = (await api(page, 'GET', '/sound-design/sounds')).body.sounds as SoundRow[];
  for (const r of rows) await api(page, 'DELETE', `/booth/answers/${encodeURIComponent(r.boothItemId)}`);
}
/** LABELLED synthetic answers: `ok` for the ten, played = this server's own hash (nobody listened). */
async function answerAllOk(page: Page): Promise<number> {
  const rows = (await api(page, 'GET', '/sound-design/sounds')).body.sounds as SoundRow[];
  let n = 0;
  for (const r of rows) if ((await api(page, 'PUT', `/booth/answers/${encodeURIComponent(r.boothItemId)}`, { verdict: 'ok', recipe: r.recipe, played: r.contentSha256 })).status === 200) n++;
  return n;
}

let cur: { origin: string; pid: string } | null = null;
/** A fresh scratch project of four titles 12 s apart (one per audit run: the last state changes it). */
async function freshProject(ctx: SoundDesignA11yCtx): Promise<string> {
  const pid = (await api(ctx.page, 'POST', '/projects', { name: 'a11y-sounddesign', width: 640, height: 360 })).body.project.id as string;
  await api(ctx.page, 'POST', `/projects/${pid}/transactions`, { ops: [2, 14, 26, 38].map((s) => ({ op: 'add_text', args: { text: ctx.lang === 'he' ? `כותרת ${s}` : `Title ${s}`, start: rt(s), duration: rt(1) } })) });
  cur = { origin: new URL(ctx.page.url()).origin, pid };
  return pid;
}
/** The project open in the editor with the card on screen (the audit's inspector shows every panel; else the Sound tab). */
async function openCard(ctx: SoundDesignA11yCtx, pid: string, ready: string): Promise<boolean> {
  const { page, lang } = ctx;
  await page.goto(`${new URL(page.url()).origin}/?project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 20000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => {});
  const card = page.locator(sel(ID.card));
  // with nothing selected the inspector of some workspaces shows the project's facts: select the first title, then the Sound tab
  if (!(await card.isVisible().catch(() => false))) { await page.locator('.clip').first().click({ timeout: 5000 }).catch(() => undefined); await page.waitForTimeout(200); }
  if (!(await card.isVisible().catch(() => false))) await page.getByTestId('inspector-tab-sound').first().click({ timeout: 5000 }).catch(() => undefined);
  const ok = await page.locator(`${sel(ID.card)} ${ready}`).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
  await card.scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(200);
  return ok;
}

export const soundDesignA11yScenarios: SoundDesignA11yScenario[] = [
  {
    id: 'sounddesign-strip',
    async prepare(ctx) {
      await clearAnswers(ctx.page);
      const pid = await freshProject(ctx);
      const ok = await openCard(ctx, pid, sel(ID.strip));
      const tiles = await ctx.page.locator(`${sel(ID.strip)} > li`).count();
      return { shown: ok && tiles === 10, modal: false, detail: { tiles } };
    },
  },
  {
    id: 'sounddesign-tile-open',
    async prepare(ctx) {
      const { page } = ctx;
      const first = page.locator(`${sel(ID.strip)} > li`).first();
      await first.locator('button[aria-pressed]').first().click({ timeout: 8000 });
      // the tile's answer row (the booth's own player with «טוב» / «לא טוב») below the tile head
      const opened = await first.locator('.pf-sd-tile-head + *').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      await first.scrollIntoViewIfNeeded().catch(() => undefined);
      return { shown: opened, modal: false, detail: { tile: await first.getAttribute('data-testid') } };
    },
    async leave(ctx) {
      const pressed = ctx.page.locator(`${sel(ID.strip)} button[aria-pressed=true]`).first();
      if (await pressed.count()) await pressed.click().catch(() => undefined);
    },
  },
  {
    id: 'sounddesign-list',
    async prepare(ctx) {
      if (!cur) throw new Error('no scratch project: sounddesign-strip did not run');
      const answered = await answerAllOk(ctx.page);
      const ok = await openCard(ctx, cur.pid, `${sel(ID.list)} > li`);
      const rows = await ctx.page.locator(`${sel(ID.list)} > li`).count();
      const strip = await ctx.page.locator(sel(ID.strip)).count();
      return { shown: ok && rows > 0 && strip === 0, modal: false, detail: { answered, rows } };
    },
  },
  {
    id: 'sounddesign-replace',
    async prepare(ctx) {
      const { page } = ctx;
      const row = page.locator(`${sel(ID.list)} > li`).first();
      const key = await row.getAttribute('data-key');
      await page.locator(sel(ID.rowReplace(key ?? ''))).click({ timeout: 8000 });
      const opened = await row.locator('.pf-sd-replace').waitFor({ timeout: 8000 }).then(() => true, () => false);
      await row.scrollIntoViewIfNeeded().catch(() => undefined);
      return { shown: opened, modal: false, detail: { key, choices: await row.locator('.pf-sd-alt').count() } };
    },
    async leave(ctx) {
      const open = ctx.page.locator(`${sel(ID.list)} button[aria-expanded=true]`).first();
      if (await open.count()) await open.click().catch(() => undefined);
    },
  },
  {
    id: 'sounddesign-removed-kept',
    async prepare(ctx) {
      const { page } = ctx;
      if (!cur) throw new Error('no scratch project: sounddesign-strip did not run');
      const r0 = (await api(page, 'GET', `/projects/${cur.pid}`)).body.revision as number;
      await page.locator(sel(ID.acceptAll)).click({ timeout: 8000 });
      let r1 = r0;
      for (const until = Date.now() + 20000; r1 === r0 && Date.now() < until; await page.waitForTimeout(150)) r1 = (await api(page, 'GET', `/projects/${cur.pid}`)).body.revision as number;
      const d = (await api(page, 'GET', `/projects/${cur.pid}`)).body.project;
      const run = Object.values(d.recipeRuns as Record<string, { recipeId: string; params: { cues: Record<string, { clipId: string; anchorClipId: string }> } }>).find((x) => x.recipeId === 'sounddesign');
      const cues = Object.values(run?.params.cues ?? {});
      // one placed sound deleted by hand (→ «הוסרו ביד»), the anchor title of another deleted (→ kept, cue-gone)
      if (cues.length >= 2) await api(page, 'POST', `/projects/${cur.pid}/transactions`, { ops: [{ op: 'delete_clip', args: { clipId: cues[0]!.clipId } }, { op: 'delete_clip', args: { clipId: cues[1]!.anchorClipId } }] });
      const ok = await openCard(ctx, cur.pid, sel(ID.removed));
      const kept = await page.locator(sel(ID.kept)).count();
      await page.locator(sel(ID.removed)).scrollIntoViewIfNeeded().catch(() => undefined);
      return { shown: ok && kept === 1 && r1 === r0 + 1, modal: false, detail: { accepted: r1 - r0, cues: cues.length, kept } };
    },
    async leave(ctx) {
      await clearAnswers(ctx.page).catch(() => undefined);
      const { page } = ctx;
      await page.goto(`${new URL(page.url()).origin}/?project=${ctx.pid}`);
      await page.getByTestId('timecode').waitFor({ timeout: 20000 }).catch(() => undefined);
      cur = null;
    },
  },
];
