/**
 * The accessibility audit states of «למדו אותי פעם אחת» (wave 8 teach; W3): the Inspector chip, the dialog, the per-clip rows and the
 * toast that follows an apply. As a11y-craft.ts: each scenario PREPARES the page and says whether the state is shown (and whether it is
 * modal); a11y-audit.ts runs its full heuristic on it in both languages and both themes. A state that could not be brought up says
 * `shown: false` (a finding), never a pass. The integrator adds the one import line and the loop to a11y-audit.ts.
 * The states need a clip with a learnable edit history, so the scenarios make a small project of their own (three typed titles, two
 * edits on the first; no media) through the owner's own session in the page, and bring the page back when the last one is left.
 */
import type { Page } from 'playwright';

export interface TeachA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface TeachA11yScenario {
  id: string;
  prepare(ctx: TeachA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: TeachA11yCtx): Promise<void>;
}
interface Made { id: string; titles: string[]; home: string }
const made = new WeakMap<Page, Promise<Made>>();
const frame = (n: number) => ({ value: String(n), timescale: 30 });

function project(ctx: TeachA11yCtx): Promise<Made> {
  const have = made.get(ctx.page);
  if (have) return have;
  const p = (async () => {
    const { page } = ctx;
    const home = page.url();
    const origin = new URL(home).origin;
    const headers = { origin, 'content-type': 'application/json' };
    const post = async (path: string, data: unknown) => { const r = await page.request.post(`${origin}/api/v1${path}`, { headers, data }); if (!r.ok()) throw new Error(`${path} answered ${r.status()}: ${(await r.text()).slice(0, 200)}`); return (await r.json()) as any; };
    const id = (await post('/projects', { name: 'teach-a11y', width: 320, height: 180 })).project.id as string;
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
    await page.locator(`.clip[data-clip-id="${titles[0]}"]`).click({ position: { x: 4, y: 4 } });
    return { id, titles, home };
  })();
  made.set(ctx.page, p);
  return p;
}
const settle = (page: Page) => page.waitForTimeout(250);
const openDialog = async (ctx: TeachA11yCtx) => {
  await project(ctx);
  const { page } = ctx;
  await page.getByTestId('teach-chip').waitFor({ timeout: 15000 }).catch(() => undefined);
  await page.getByTestId('teach-chip').click().catch(() => undefined);
  await page.getByTestId('teach-dialog').waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByTestId('teach-part').first().waitFor({ timeout: 8000 }).catch(() => undefined);
};
const closeDialog = async (ctx: TeachA11yCtx) => { await ctx.page.keyboard.press('Escape'); await ctx.page.getByTestId('teach-dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined); };

const scenarios: TeachA11yScenario[] = [
  {
    id: 'teach-chip',
    async prepare(ctx) {
      await project(ctx);
      await ctx.page.getByTestId('teach-chip').waitFor({ timeout: 15000 }).catch(() => undefined);
      await settle(ctx.page);
      const count = await ctx.page.getByTestId('teach-chip').getAttribute('data-count').catch(() => null);
      return { shown: (await ctx.page.getByTestId('teach-chip').count()) === 1, modal: false, detail: { count } };
    },
  },
  {
    id: 'teach-dialog',
    async prepare(ctx) {
      await openDialog(ctx);
      await settle(ctx.page);
      const parts = await ctx.page.getByTestId('teach-part').count();
      return { shown: (await ctx.page.getByTestId('teach-dialog').count()) === 1 && parts >= 1, modal: true, detail: { parts } };
    },
    leave: closeDialog,
  },
  {
    id: 'teach-rows',
    async prepare(ctx) {
      const m = await project(ctx);
      await openDialog(ctx);
      const { page } = ctx;
      await page.getByTestId('teach-target-tick').first().check().catch(() => undefined);
      await page.getByTestId('teach-row').first().waitFor({ timeout: 8000 }).catch(() => undefined);
      await settle(page);
      const rows = await page.getByTestId('teach-row').count();
      return { shown: (await page.getByTestId('teach-rows').count()) === 1 && rows >= 1, modal: true, detail: { rows, source: m.titles[0] } };
    },
    leave: closeDialog,
  },
  {
    id: 'toast-in-teach',
    async prepare(ctx) {
      await openDialog(ctx);
      const { page } = ctx;
      await page.getByTestId('teach-target-tick').first().check().catch(() => undefined);
      await page.getByTestId('teach-row').first().waitFor({ timeout: 8000 }).catch(() => undefined);
      await page.getByTestId('teach-apply').click().catch(() => undefined);
      await page.locator('[data-testid=toasts]').getByRole('button', { name: /ביטול|Undo/ }).waitFor({ timeout: 10000 }).catch(() => undefined);
      await settle(page);
      const undo = await page.locator('[data-testid=toasts]').getByRole('button', { name: /ביטול|Undo/ }).count();
      return { shown: undo >= 1, modal: false, detail: { undo } };
    },
    async leave(ctx) {
      await ctx.page.keyboard.press('Control+z').catch(() => undefined);
      const m = await project(ctx);
      await ctx.page.goto(m.home);
      await ctx.page.getByTestId('timecode').waitFor({ timeout: 30000 }).catch(() => undefined);
      if ((await ctx.page.evaluate(() => document.documentElement.lang)) !== ctx.lang) await ctx.page.locator('[data-testid=lang-toggle]').click().catch(() => undefined);
      made.delete(ctx.page);
    },
  },
];
export const teachA11yScenarios: TeachA11yScenario[] = scenarios;
