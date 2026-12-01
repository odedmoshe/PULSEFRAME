/**
 * The accessibility audit scenario of «מה יש בקליפ» (wave 8 understand): the panel in the source viewer of a media card, in whatever
 * state this audit's own server gives it (no describing model is set up here, so it is the honest setup state with its next step;
 * detail.panelState says which). REAL: the audit's own server and the owner's own session; nothing is stubbed and nobody looked at
 * the clip. The scenario PREPARES the page and says whether the state is shown; a11y-audit.ts then runs its full heuristic on it.
 */
import type { Page } from 'playwright';
import { UNDERSTAND_TESTIDS as ID } from '../../../apps/web/src/editor/understand/understand.testids.ts';

export interface UnderstandA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface UnderstandA11yScenario {
  id: string;
  prepare(ctx: UnderstandA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: UnderstandA11yCtx): Promise<void>;
}

export const understandA11yScenarios: UnderstandA11yScenario[] = [
  {
    id: 'understand-panel',
    async prepare({ page }) {
      if (!(await page.getByTestId('source-viewer').count())) {
        if (!(await page.locator('[data-testid^="more-"]').count())) await page.getByTestId('rail-media').click({ timeout: 8000 });
        const more = page.locator('[data-testid^="more-"]').first();
        await more.waitFor({ timeout: 15000 });
        const assetId = ((await more.getAttribute('data-testid')) ?? '').replace('more-', '');
        await more.click();
        await page.getByTestId(`view-${assetId}`).click({ timeout: 8000 });
        await page.getByTestId('source-viewer').waitFor({ timeout: 10000 });
      }
      await page.getByTestId(ID.panel).waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      const panelState = await page.getByTestId(ID.panel).getAttribute('data-state').catch(() => null);
      const live = await page.getByTestId(ID.panel).locator('[aria-live], [role="status"], [role="alert"]').count();
      await page.getByTestId(ID.panel).scrollIntoViewIfNeeded().catch(() => undefined);
      return { shown: (await page.getByTestId(ID.state).count()) === 1 && live === 1, modal: false, detail: { panelState, liveRegions: live, setupLine: (await page.getByTestId(ID.setup).count()) === 1 } };
    },
    async leave({ page }) {
      if (await page.getByTestId('source-viewer').count()) { await page.keyboard.press('Escape'); await page.getByTestId('source-viewer').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined); }
    },
  },
];
