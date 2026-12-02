/**
 * The accessibility audit scenarios of two scope surfaces that had none (leftovers of 2026-12-02):
 *  - the effect clip head's «על מה האפקט חל» block (wave 6 fxscope; AdjustmentClip.target, set_adjustment_target): on everything below
 *    (the default, its note), limited to one clip (the picker), and limited to a clip that is gone (the line that says so);
 *  - a chosen caption's style scope (owner 2026-12-01; set_caption_cue_style): «הכתובית הזו» with its line, «כל הכתוביות במסלול»
 *    with its line, and the notice of a caption that has a style of its own.
 * Each PREPARES the page and says whether the state is shown (never assumed); a11y-audit.ts runs its heuristic on it in both languages
 * and both themes. Each scenario makes its own scratch project through the REST transactions route (the same registered ops the editor
 * commits); only titles and caption cues, so no media is needed. The states come from the BUILT editor.
 */
import type { Page } from 'playwright';

export interface ScopeA11yCtx { page: Page; lang: 'he' | 'en' }
export interface ScopeA11yScenario {
  id: 'fx-target-all' | 'fx-target-clip' | 'fx-target-missing' | 'caption-scope-cue' | 'caption-scope-track' | 'caption-own-style';
  prepare(ctx: ScopeA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: ScopeA11yCtx): Promise<void>;
}

const rt = (n: number) => ({ value: String(n), timescale: 30 });
async function api(page: Page, method: 'GET' | 'POST', p: string, body?: unknown): Promise<{ status: number; body: any }> {
  const origin = new URL(page.url()).origin;
  const r = await page.context().request.fetch(`${origin}/api/v1${p}`, { method, ...(body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return { status: r.status(), body: JSON.parse(text) }; } catch { return { status: r.status(), body: text }; }
}
async function tx(page: Page, pid: string, ops: unknown[]): Promise<any[]> {
  const r = await api(page, 'POST', `/projects/${pid}/transactions`, { ops });
  if (r.status >= 300) throw new Error(`a11y-scope: transaction refused (${r.status}): ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body.results as any[];
}
async function openProject(ctx: ScopeA11yCtx, pid: string): Promise<void> {
  const { page, lang } = ctx;
  await page.goto(`${new URL(page.url()).origin}/?project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 20000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => {});
}
const visible = (page: Page, testId: string) => page.getByTestId(testId).first().isVisible().catch(() => false);

/** A scratch project with two 4 s titles one after the other and an effect clip over the first; `target` is applied when given. */
async function fxProject(ctx: ScopeA11yCtx, target: 'none' | 'clip' | 'gone'): Promise<{ pid: string; adjId: string }> {
  const { page, lang } = ctx;
  const pid = (await api(page, 'POST', '/projects', { name: `a11y-fx-target-${target}`, width: 640, height: 360 })).body.project.id as string;
  const words = lang === 'he' ? ['פתיחה', 'סיום'] : ['Opening', 'Ending'];
  const [a] = await tx(page, pid, [{ op: 'add_text', args: { text: words[0], start: rt(0), duration: rt(120) } }]);
  await tx(page, pid, [{ op: 'add_text', args: { text: words[1], start: rt(120), duration: rt(120) } }]);
  const textId = a.output.clipId as string;
  const [adj] = await tx(page, pid, [{ op: 'add_adjustment', args: { span: { start: rt(0), duration: rt(120) }, effects: [{ type: 'color.invert' }] } }]);
  const adjId = adj.output.clipId as string;
  if (target !== 'none') await tx(page, pid, [{ op: 'set_adjustment_target', args: { clipId: adjId, target: { clipId: textId } } }]);
  if (target === 'gone') await tx(page, pid, [{ op: 'delete_clip', args: { clipId: textId } }]);
  return { pid, adjId };
}
async function openFxHead(ctx: ScopeA11yCtx, target: 'none' | 'clip' | 'gone'): Promise<boolean> {
  const m = await fxProject(ctx, target);
  await openProject(ctx, m.pid);
  await ctx.page.locator(`.clip[data-clip-id="${m.adjId}"]`).click({ position: { x: 4, y: 4 } });
  return ctx.page.getByTestId('fx-target').waitFor({ timeout: 8000 }).then(() => true, () => false);
}
const checked = (page: Page, testId: string) => page.getByTestId(testId).isChecked().catch(() => false);

/** A scratch project with a manual caption track and two cues; the second cue is chosen and its style tab shown. */
async function openCaptionStyle(ctx: ScopeA11yCtx, ownColor: boolean): Promise<boolean> {
  const { page, lang } = ctx;
  const pid = (await api(page, 'POST', '/projects', { name: 'a11y-caption-scope', width: 640, height: 360 })).body.project.id as string;
  const [trk] = await tx(page, pid, [{ op: 'add_caption_track', args: { mode: 'manual' } }]);
  const trackId = trk.output.trackId as string;
  const words = lang === 'he' ? ['שלום לכולם', 'זה הטיול שלנו'] : ['Hello everyone', 'This is our trip'];
  await tx(page, pid, [{ op: 'add_cue', args: { trackId, start: rt(0), duration: rt(60), text: words[0] } }]);
  const [c2] = await tx(page, pid, [{ op: 'add_cue', args: { trackId, start: rt(60), duration: rt(60), text: words[1] } }]);
  const cueId = c2.output.clipId as string;
  if (ownColor) await tx(page, pid, [{ op: 'set_caption_cue_style', args: { trackId, cueId, style: { color: '#FFCC00' } } }]);
  await openProject(ctx, pid);
  await page.locator(`.clip[data-clip-id="${cueId}"]`).click({ position: { x: 4, y: 4 } });
  // the audit opens the inspector on its «הכול» page ('all'), where the caption controls are the page's, not the chosen caption's:
  // open the chosen object's own page (as caption-select.ui.ts does), then its style tab
  if (await visible(page, 'inspector-tab-clip')) await page.getByTestId('inspector-tab-clip').click().catch(() => {});
  if (await visible(page, 'insp-tab-style')) await page.getByTestId('insp-tab-style').click().catch(() => {});
  return page.getByTestId('caption-scope-line').waitFor({ timeout: 8000 }).then(() => true, () => false);
}
const scopeOf = (page: Page) => page.getByTestId('caption-scope-choice').getAttribute('data-scope', { timeout: 3000 }).catch(() => null);
const lineText = async (page: Page) => (await page.getByTestId('caption-scope-line').innerText().catch(() => '')).slice(0, 160);

export const scopeA11yScenarios: ScopeA11yScenario[] = [
  {
    id: 'fx-target-all',
    async prepare(ctx) {
      const up = await openFxHead(ctx, 'none');
      const shown = up && (await checked(ctx.page, 'fx-target-all')) && (await visible(ctx.page, 'fx-target-note'));
      return { shown, modal: false };
    },
  },
  {
    id: 'fx-target-clip',
    async prepare(ctx) {
      const up = await openFxHead(ctx, 'clip');
      const shown = up && (await checked(ctx.page, 'fx-target-clip')) && (await visible(ctx.page, 'fx-target-pick')) && (await visible(ctx.page, 'fx-target-note'));
      return { shown, modal: false, detail: { options: await ctx.page.getByTestId('fx-target-pick').locator('option').count().catch(() => 0) } };
    },
  },
  {
    id: 'fx-target-missing',
    async prepare(ctx) {
      const up = await openFxHead(ctx, 'gone');
      const shown = up && (await checked(ctx.page, 'fx-target-clip')) && (await visible(ctx.page, 'fx-target-missing'));
      return { shown, modal: false, detail: { line: (await ctx.page.getByTestId('fx-target-missing').innerText().catch(() => '')).slice(0, 160) } };
    },
  },
  {
    id: 'caption-scope-cue',
    async prepare(ctx) {
      const up = await openCaptionStyle(ctx, false);
      const scope = await scopeOf(ctx.page);
      return { shown: up && scope === 'cue', modal: false, detail: { scope, line: await lineText(ctx.page) } };
    },
  },
  {
    id: 'caption-scope-track',
    async prepare(ctx) {
      const up = await openCaptionStyle(ctx, false);
      if (up) await ctx.page.getByTestId('caption-scope-track').click().catch(() => {});
      await ctx.page.waitForTimeout(200);
      const scope = await scopeOf(ctx.page);
      return { shown: up && scope === 'track', modal: false, detail: { scope, line: await lineText(ctx.page) } };
    },
  },
  {
    id: 'caption-own-style',
    async prepare(ctx) {
      const up = await openCaptionStyle(ctx, true);
      const shown = up && (await visible(ctx.page, 'caption-own-style')) && (await visible(ctx.page, 'caption-apply-all')) && (await visible(ctx.page, 'caption-reset-cue'));
      return { shown, modal: false, detail: { fields: await ctx.page.getByTestId('caption-own-style').getAttribute('data-fields').catch(() => null) } };
    },
  },
];
