/**
 * The accessibility audit scenarios of «מנועים» (wave 8 engines): Settings › «מנועים» (the engines the server reports and what each
 * one says about itself) and the run dialog opened from the media drawer's «מנועים» button (recipe tiles, fields, «הרצה»). REAL: the
 * audit's own server; no engine is installed there, so the rows say what an absent engine says (detail.rows). The result card needs a
 * finished run and is not shown here. Each scenario PREPARES the page and says whether the state is shown; a11y-audit.ts runs its
 * full heuristic on it (modal: the dialog).
 */
import type { Page } from 'playwright';
import { ENGINES_TESTIDS as ID } from '../../../apps/web/src/editor/engines/engines.testids.ts';

export interface EnginesA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface EnginesA11yScenario {
  id: string;
  prepare(ctx: EnginesA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: EnginesA11yCtx): Promise<void>;
}

export const enginesA11yScenarios: EnginesA11yScenario[] = [
  {
    id: 'engines-settings',
    async prepare({ page }) {
      await page.getByTestId('rail-settings').click({ timeout: 8000 });
      await page.getByTestId('settings-dialog').waitFor({ timeout: 8000 });
      await page.getByTestId(ID.settings).waitFor({ timeout: 10000 }).catch(() => undefined);
      await page.waitForTimeout(500);
      await page.getByTestId(ID.settings).scrollIntoViewIfNeeded().catch(() => undefined);
      const rows = await page.locator('[data-testid^="engines-row-"]:not([data-testid^="engines-row-state-"])').count();
      const inside = await page.evaluate(() => !!document.activeElement && !!document.querySelector('[data-testid=settings-dialog]')?.contains(document.activeElement));
      return { shown: (await page.getByTestId(ID.settings).count()) === 1, modal: true, detail: { rows, access: (await page.getByTestId(ID.access).count()) === 1, startsInside: inside } };
    },
    async leave({ page }) {
      await page.keyboard.press('Escape');
      await page.getByTestId('settings-dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    },
  },
  {
    id: 'engines-run-dialog',
    async prepare({ page }) {
      if (!(await page.getByTestId(ID.entry).count())) await page.getByTestId('rail-media').click({ timeout: 8000 });
      await page.getByTestId(ID.entry).click({ timeout: 8000 });
      await page.getByTestId(ID.dialog).waitFor({ timeout: 8000 });
      await page.waitForTimeout(800);
      const tiles = await page.locator('[data-testid^="engines-recipe-"]').count();
      const inside = await page.evaluate(() => !!document.activeElement && !!document.querySelector('[data-testid=engines-dialog]')?.contains(document.activeElement));
      return { shown: (await page.getByTestId(ID.dialog).count()) === 1, modal: true, detail: { recipeTiles: tiles, startsInside: inside } };
    },
    async leave({ page }) {
      await page.keyboard.press('Escape');
      await page.getByTestId(ID.dialog).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
      if (await page.getByTestId(ID.dialog).count()) await page.getByTestId(ID.dismiss).click({ timeout: 3000 }).catch(() => undefined);
    },
  },
];
