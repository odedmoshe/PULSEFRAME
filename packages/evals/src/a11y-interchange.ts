/**
 * The accessibility audit states of «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» (wave 8 interchange; integration). As a11y-teach.ts:
 * each scenario PREPARES the page and says whether the state is shown (and that it is modal); a11y-audit.ts runs its full heuristic on
 * it in both languages and both themes. A state that could not be brought up says `shown: false` (a finding), never a pass.
 *  - handoff-open: File › «ייצוא לתוכנת עריכה אחרת…» with the server's answer in, «מה עובר ומה לא» listed;
 *  - import-plan: File › «ייבוא ציר זמן…» with the page's own project exported as .otio and planned back (media bound by content);
 *  - import-missing: the same dialog with a small hand-written .otio whose file is not in the project (a row «חסר», the select).
 * Everything is read through the page's own owner session; nothing is imported (the plan is read-only).
 */
import type { Page } from 'playwright';
import { INTERCHANGE_TESTIDS as TID } from '../../../apps/web/src/editor/interchange/interchange.testids.ts';

export interface InterchangeA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface InterchangeA11yScenario {
  id: string;
  prepare(ctx: InterchangeA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: InterchangeA11yCtx): Promise<void>;
}

const settle = (page: Page) => page.waitForTimeout(250);
const openFromMenu = async (page: Page, item: string, dialog: string) => {
  await page.getByTestId('file-menu').click().catch(() => undefined);
  await page.getByTestId(item).click({ timeout: 5000 }).catch(() => undefined);
  await page.getByTestId(dialog).waitFor({ timeout: 8000 }).catch(() => undefined);
};
const close = (dialog: string) => async (ctx: InterchangeA11yCtx) => {
  await ctx.page.keyboard.press('Escape');
  await ctx.page.getByTestId(dialog).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
};
/** The page's project as .otio, through the page's own session (a read). */
async function exportedOtio(ctx: InterchangeA11yCtx): Promise<string> {
  const origin = new URL(ctx.page.url()).origin;
  const r = await ctx.page.request.get(`${origin}/api/v1/projects/${ctx.pid}/timeline-export?format=otio`, { headers: { origin } });
  if (!r.ok()) throw new Error(`timeline-export answered ${r.status()}`);
  return ((await r.json()) as { text: string }).text;
}
/** A hand-written OTIO timeline with one clip whose file is not in any project (labelled stand-in). */
const MISSING_OTIO = JSON.stringify({
  OTIO_SCHEMA: 'Timeline.1', name: 'from another editor', global_start_time: null, metadata: {},
  tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', source_range: null, effects: [], markers: [], enabled: true, metadata: {}, children: [{
    OTIO_SCHEMA: 'Track.1', name: 'V1', kind: 'Video', source_range: null, effects: [], markers: [], enabled: true, metadata: {}, children: [{
      OTIO_SCHEMA: 'Clip.2', name: 'interview', enabled: true, effects: [], markers: [], metadata: {},
      source_range: { OTIO_SCHEMA: 'TimeRange.1', start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 25.0, value: 0.0 }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 25.0, value: 50.0 } },
      media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name: 'interview-cam-b.mov', target_url: 'interview-cam-b.mov', available_range: null, metadata: {} } },
      active_media_reference_key: 'DEFAULT_MEDIA',
    }],
  }] },
});
const planWith = async (ctx: InterchangeA11yCtx, name: string, text: string) => {
  const { page } = ctx;
  await openFromMenu(page, TID.menuImport, TID.importDialog);
  await page.getByTestId(TID.file).setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') }).catch(() => undefined);
  await page.getByTestId(TID.summary).waitFor({ timeout: 15000 }).catch(() => undefined);
  await settle(page);
  const hows = await page.locator(`[data-testid^="${TID.media}-"][data-how]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-how'))).catch(() => [] as (string | null)[]);
  return { summary: (await page.getByTestId(TID.summary).count()) === 1, hows };
};

const scenarios: InterchangeA11yScenario[] = [
  {
    id: 'handoff-open',
    async prepare(ctx) {
      const { page } = ctx;
      await openFromMenu(page, TID.menuExport, TID.exportDialog);
      await page.getByTestId(TID.notes).waitFor({ timeout: 15000 }).catch(() => undefined);
      await settle(page);
      const cards = await page.getByTestId(TID.formats).locator('[role=radio]').count();
      const notes = (await page.getByTestId(TID.notes).count()) === 1;
      return { shown: (await page.getByTestId(TID.exportDialog).count()) === 1 && notes && cards === 2, modal: true, detail: { cards, notes } };
    },
    leave: close(TID.exportDialog),
  },
  {
    id: 'import-plan',
    async prepare(ctx) {
      const r = await planWith(ctx, 'this project.otio', await exportedOtio(ctx));
      return { shown: r.summary && r.hows.length >= 1, modal: true, detail: { hows: r.hows } };
    },
    leave: close(TID.importDialog),
  },
  {
    id: 'import-missing',
    async prepare(ctx) {
      const r = await planWith(ctx, 'from another editor.otio', MISSING_OTIO);
      return { shown: r.summary && r.hows.includes('none'), modal: true, detail: { hows: r.hows } };
    },
    leave: close(TID.importDialog),
  },
];
export const interchangeA11yScenarios: InterchangeA11yScenario[] = scenarios;
