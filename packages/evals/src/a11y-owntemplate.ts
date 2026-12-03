/**
 * The accessibility audit scenarios of «שמירת הסרט כתבנית» (wave 8 owntemplate, W3): `own-template-section` (the drawer with the save
 * button and a saved card), `own-template-dialog` (the save dialog with its preview lists, modal) and `toast-in-own-template-dialog`
 * (a toast raised while the dialog is open: it must sit inside the modal). Each in the language and theme the audit runs it in.
 * a11y-audit.ts (the lead's wiring at integration) runs its full heuristic on each state a scenario prepares.
 *
 * Fixtures: a project of two picture clips made of the audit's barcode video; the template is saved through the real route
 * (POST …/own-templates), so a build without the server part (W2) reports the state as not shown, never as passed.
 */
import type { Page } from 'playwright';
import { OWN_TEMPLATE_TESTIDS as ID } from '../../../apps/web/src/editor/owntemplate/ownTemplate.testids.ts';
import { toastInOpenModal } from './a11y-lib.ts';

export interface OwnTemplateA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface OwnTemplateA11yScenario {
  id: 'own-template-section' | 'own-template-dialog' | 'toast-in-own-template-dialog';
  prepare(ctx: OwnTemplateA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: OwnTemplateA11yCtx): Promise<void>;
}
const rt = (n: number) => ({ value: String(n), timescale: 30 });
interface Made { origin: string; pid: string; saved: boolean; answer: number }
let made: Made | null = null;

async function api(page: Page, method: 'GET' | 'POST', p: string, body?: unknown, raw?: Buffer): Promise<{ status: number; body: any }> {
  const origin = new URL(page.url()).origin;
  const r = await page.context().request.fetch(`${origin}/api/v1${p}`, { method, ...(raw ? { data: raw, headers: { 'x-filename': 'f.mp4' } } : body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return { status: r.status(), body: JSON.parse(text) }; } catch { return { status: r.status(), body: text }; }
}
/** A project of two picture clips and, through the real route, one saved own template. */
async function ensure(ctx: OwnTemplateA11yCtx): Promise<Made> {
  const { page } = ctx;
  const origin = new URL(page.url()).origin;
  if (made && made.origin === origin) return made;
  const d = (await api(page, 'GET', `/projects/${ctx.pid}`)).body.project;
  const a = Object.values(d.assets as Record<string, { id: string; kind: string }>).find((x) => x.kind === 'video')!;
  const bytes = Buffer.from(await (await page.context().request.fetch(`${origin}/api/v1/projects/${ctx.pid}/assets/${a.id}/content`)).body());
  const pid = (await api(page, 'POST', '/projects', { name: 'a11y-owntemplate', width: 640, height: 360 })).body.project.id as string;
  const up = await api(page, 'POST', `/projects/${pid}/assets`, undefined, bytes);
  await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [
    { op: 'add_clip', args: { assetId: up.body.assetId, start: rt(0), duration: rt(60), withLinkedAudio: false } },
    { op: 'add_clip', args: { assetId: up.body.assetId, start: rt(60), duration: rt(60), withLinkedAudio: false } },
  ] });
  const rev = (await api(page, 'GET', `/projects/${pid}`)).body.revision as number;
  const save = await api(page, 'POST', `/projects/${pid}/own-templates`, { lang: ctx.lang, keepWords: false, name: 'a11y', genre: 'montage', expectedRevision: rev });
  made = { origin, pid, saved: save.status === 200, answer: save.status };
  return made;
}
async function openDrawer(ctx: OwnTemplateA11yCtx, pid: string) {
  const { page, lang } = ctx;
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/?project=${pid}`);
  await page.getByTestId('timecode').waitFor();
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => {});
  await page.getByTestId('rail-templates').click(); // the drawer lives in the rail's Templates category
  const toggle = page.getByTestId('templates-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}
async function openDialog(ctx: OwnTemplateA11yCtx, pid: string): Promise<boolean> {
  await openDrawer(ctx, pid);
  await ctx.page.getByTestId(ID.save).click();
  await ctx.page.getByTestId(ID.dialog).waitFor({ timeout: 10000 });
  await ctx.page.getByTestId(ID.name).fill('a11y 2');
  return ctx.page.waitForFunction((id) => document.querySelector(`[data-testid="${id}"] li`) !== null, ID.carried, { timeout: 20000 }).then(() => true, () => false);
}
const closeDialog = async (ctx: OwnTemplateA11yCtx) => {
  if (await ctx.page.getByTestId(ID.dialog).count()) await ctx.page.keyboard.press('Escape');
  await ctx.page.getByTestId(ID.dialog).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
};

export const ownTemplateA11yScenarios: OwnTemplateA11yScenario[] = [
  {
    id: 'own-template-section',
    async prepare(ctx) {
      const m = await ensure(ctx);
      await openDrawer(ctx, m.pid);
      // the own cards come from the drawer's own GET (TemplatesDrawer.tsx): wait for one before counting. Counted straight away the
      // state read cards=0 with the template saved in runs of the full audit under load (sweep 2 and visual r2, 2026-12-02) and
      // passed 10/10 alone.
      if (m.saved) await ctx.page.locator('[data-testid=template-card][data-own=true]').first().waitFor({ timeout: 15000 }).catch(() => undefined);
      const cards = await ctx.page.locator('[data-testid=template-card][data-own=true]').count();
      const badge = await ctx.page.getByTestId(ID.badge).count();
      const del = await ctx.page.getByTestId(ID.del).count();
      return { shown: m.saved && cards >= 1 && badge >= 1 && del >= 1 && (await ctx.page.getByTestId(ID.save).count()) === 1, modal: false, detail: { saveAnswer: m.answer, cards, badge, del } };
    },
  },
  {
    id: 'own-template-dialog',
    async prepare(ctx) {
      const m = await ensure(ctx);
      const lists = await openDialog(ctx, m.pid);
      const modal = (await ctx.page.locator('[role=dialog][aria-modal=true]').count()) >= 1;
      return { shown: lists && modal && (await ctx.page.getByTestId(ID.notCarried).count()) === 1 && (await ctx.page.getByTestId(ID.schematic).count()) >= 1, modal: true, detail: { lists } };
    },
    leave: closeDialog,
  },
  {
    id: 'toast-in-own-template-dialog',
    async prepare(ctx) {
      const m = await ensure(ctx);
      const lists = await openDialog(ctx, m.pid);
      // the editor's own toast path (window.__pfToast, as every toast-in-modal state of the audit): a Ctrl+Z typed in the name field is the
      // field's own undo and raises no notice, so it cannot be the trigger (integration, 2026-12-01: that state was never shown)
      const t = await toastInOpenModal(ctx.page, ctx.lang, ID.dialog);
      return { shown: lists && t.inModal === true, modal: true, detail: { lists, ...t } };
    },
    leave: closeDialog,
  },
];
