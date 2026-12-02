/**
 * The accessibility audit states of «מיומנויות» (wave 8 skills; W3): the palette's run dialog with the list empty (skill-empty), with a
 * saved skill listed (skill-list), and with a skill picked and its dry run shown (skill-dialog). As a11y-teach.ts: each scenario PREPARES
 * the page and says whether the state is shown (and whether it is modal); a11y-audit.ts runs its full heuristic on it in both languages
 * and both themes. A state that could not be brought up says `shown: false` (a finding), never a pass, so while the server runtime is not
 * built (every skills route answers 501) the three states report that. The scenarios make a small project of their own (three typed
 * titles, two edits on the first; no media) through the owner's own session in the page, save one skill from it through the real route,
 * and remove every skill again before the empty state. The import/export interface is cut, so there is no import-error state.
 */
import type { Page } from 'playwright';

export interface SkillsA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface SkillsA11yScenario {
  id: string;
  prepare(ctx: SkillsA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: SkillsA11yCtx): Promise<void>;
}
interface Made { id: string; titles: string[]; home: string; origin: string }
const made = new WeakMap<Page, Promise<Made>>();
const frame = (n: number) => ({ value: String(n), timescale: 30 });
const api = (m: Made) => ({ headers: { origin: m.origin, 'content-type': 'application/json' } });

function project(ctx: SkillsA11yCtx): Promise<Made> {
  const have = made.get(ctx.page);
  if (have) return have;
  const p = (async () => {
    const { page } = ctx;
    const home = page.url();
    const origin = new URL(home).origin;
    const headers = { origin, 'content-type': 'application/json' };
    const post = async (path: string, data: unknown) => { const r = await page.request.post(`${origin}/api/v1${path}`, { headers, data }); if (!r.ok()) throw new Error(`${path} answered ${r.status()}: ${(await r.text()).slice(0, 200)}`); return (await r.json()) as any; };
    const id = (await post('/projects', { name: 'skills-a11y', width: 320, height: 180 })).project.id as string;
    const titles: string[] = [];
    for (const [i, text] of ['שלום', 'עולם', 'סוף'].entries()) titles.push((await post(`/projects/${id}/transactions`, { ops: [{ op: 'add_text', args: { text, start: frame(i * 40), duration: frame(30) } }] })).results[0].output.clipId as string);
    await post(`/projects/${id}/transactions`, { ops: [{ op: 'set_clip_transform', args: { clipId: titles[0], transform: { scale: 1.25 } } }] });
    await post(`/projects/${id}/transactions`, { ops: [{ op: 'update_text', args: { clipId: titles[0], style: { color: '#ffcc00' } } }] });
    const u = new URL(home);
    u.searchParams.set('project', id);
    await page.goto(u.toString());
    await page.getByTestId('timecode').waitFor({ timeout: 30000 });
    if ((await page.evaluate(() => document.documentElement.lang)) !== ctx.lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => undefined);
    await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 3, undefined, { timeout: 15000 }).catch(() => undefined);
    return { id, titles, home, origin };
  })();
  made.set(ctx.page, p);
  return p;
}
/** Every saved skill removed (the empty state); the answer of the list says whether the route exists. */
async function removeAll(ctx: SkillsA11yCtx, m: Made): Promise<{ ok: boolean; status: number }> {
  const r = await ctx.page.request.get(`${m.origin}/api/v1/skills`, api(m));
  if (!r.ok()) return { ok: false, status: r.status() };
  for (const s of ((await r.json()) as { skills: { id: string }[] }).skills) await ctx.page.request.delete(`${m.origin}/api/v1/skills/${s.id}`, api(m));
  return { ok: true, status: r.status() };
}
/** One skill saved from the first title's two edits through the real route. */
async function saveOne(ctx: SkillsA11yCtx, m: Made): Promise<{ ok: boolean; status: number }> {
  const r = await ctx.page.request.post(`${m.origin}/api/v1/skills`, { ...api(m), data: { projectId: m.id, clipId: m.titles[0], name: 'audit skill' } });
  return { ok: r.ok(), status: r.status() };
}
const settle = (page: Page) => page.waitForTimeout(250);
/** Select one clip on the timeline, open the palette, find «הפעלת מיומנות…» and run it by keyboard (arrows to the option, Enter). */
async function openSkills(ctx: SkillsA11yCtx, clipIndex: number | null): Promise<void> {
  const m = await project(ctx);
  const { page } = ctx;
  if (clipIndex !== null) await page.locator(`.clip[data-clip-id="${m.titles[clipIndex]}"]`).click({ position: { x: 4, y: 4 } }).catch(() => undefined);
  await page.getByTestId('open-palette').click().catch(() => undefined);
  await page.getByTestId('palette-input').waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByTestId('palette-input').fill(ctx.lang === 'he' ? 'הפעלת מיומנות' : 'Run skill').catch(() => undefined);
  await page.locator('[data-testid=palette-option][data-command-id="edit.skillsRun"]').waitFor({ timeout: 8000 }).catch(() => undefined);
  for (let i = 0; i < 10; i++) {
    if ((await page.locator('[data-testid=palette-option][data-command-id="edit.skillsRun"][aria-selected=true]').count()) > 0) break;
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Enter');
  await page.getByTestId('skill-dialog').waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByTestId('skill-loading').waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
}
const close = async (ctx: SkillsA11yCtx) => { await ctx.page.keyboard.press('Escape'); await ctx.page.getByTestId('skill-dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined); };

const scenarios: SkillsA11yScenario[] = [
  {
    id: 'skill-empty',
    async prepare(ctx) {
      const m = await project(ctx);
      const gone = await removeAll(ctx, m);
      await openSkills(ctx, null);
      await settle(ctx.page);
      return { shown: gone.ok && (await ctx.page.getByTestId('skill-empty').count()) === 1, modal: true, detail: { listStatus: gone.status } };
    },
    leave: close,
  },
  {
    id: 'skill-list',
    async prepare(ctx) {
      const m = await project(ctx);
      const saved = await saveOne(ctx, m);
      await openSkills(ctx, null);
      await settle(ctx.page);
      const rows = await ctx.page.getByTestId('skill-row').count();
      return { shown: saved.ok && (await ctx.page.getByTestId('skill-list').count()) === 1 && rows >= 1, modal: true, detail: { rows, saveStatus: saved.status } };
    },
    leave: close,
  },
  {
    id: 'skill-dialog',
    async prepare(ctx) {
      await project(ctx);
      await openSkills(ctx, 1);
      const { page } = ctx;
      await page.getByTestId('skill-pick').first().check().catch(() => undefined);
      await page.getByTestId('skill-summary').waitFor({ timeout: 8000 }).catch(() => undefined);
      await settle(page);
      const rows = await page.getByTestId('skill-run-row').count();
      return { shown: (await page.getByTestId('skill-dialog').count()) === 1 && (await page.getByTestId('skill-summary').count()) === 1, modal: true, detail: { rows } };
    },
    async leave(ctx) {
      await close(ctx);
      const m = await project(ctx);
      await removeAll(ctx, m).catch(() => undefined);
      await ctx.page.goto(m.home);
      await ctx.page.getByTestId('timecode').waitFor({ timeout: 30000 }).catch(() => undefined);
      if ((await ctx.page.evaluate(() => document.documentElement.lang)) !== ctx.lang) await ctx.page.locator('[data-testid=lang-toggle]').click().catch(() => undefined);
      made.delete(ctx.page);
    },
  },
];
export const skillsA11yScenarios: SkillsA11yScenario[] = scenarios;
