/**
 * The accessibility audit scenarios of «מנועים» (wave 8 engines): Settings › «מנועים» (the engines the server reports and what each
 * one says about itself) and the run dialog opened from the media drawer's «מנועים» button (recipe tiles, fields, «הרצה»). REAL: the
 * audit's own server; no engine is installed there, so the rows say what an absent engine says (detail.rows). The result card
 * (engines-result-card) needs a finished run: the owner's credential submits one through REST on the audit's own server — the
 * waveform recipe over the audit's typed two-second test tone, run by this machine's ffmpeg (the engine every track proof uses; no
 * provider and no network) — and the dialog opens it from «הרצות אחרונות», where the page's event stream put it. Without `api` or
 * without ffmpeg the state reports not shown (the guard in a11y-audit.ts records the reason). Each scenario PREPARES the page and
 * says whether the state is shown; a11y-audit.ts runs its full heuristic on it (modal: the dialog).
 */
import type { Page } from 'playwright';
import { ENGINES_TESTIDS as ID } from '../../../apps/web/src/editor/engines/engines.testids.ts';

/** `api`: the owner's REST calls on the audit's server (status and JSON body); needed by engines-result-card only. */
export interface EnginesA11yCtx { page: Page; lang: 'he' | 'en'; pid: string; api?: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }> }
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
  {
    id: 'engines-result-card',
    async prepare({ page, pid, api }) {
      if (!api) throw new Error('no owner credential given to the scenario');
      const doc = (await api('GET', `/projects/${pid}`)).body?.project as { assets?: Record<string, { kind: string; name?: string }> } | undefined;
      const sound = Object.entries(doc?.assets ?? {}).find(([, a]) => a.kind === 'audio')?.[0];
      if (!sound) throw new Error('the audit project holds no sound file for the waveform recipe');
      // submitted after the page is open, so its event stream reports the run into «הרצות אחרונות» (noteEngineJob)
      const sub = await api('POST', `/projects/${pid}/engines/runs`, { recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: sound } } });
      if (sub.status !== 202) throw new Error(`the run was not accepted: ${sub.status} ${JSON.stringify(sub.body).slice(0, 300)}`);
      const jobId = sub.body.jobId as string;
      const end = Date.now() + 120_000;
      let status = '';
      while (Date.now() < end) {
        status = (await api('GET', `/projects/${pid}/engines/runs/${jobId}`)).body?.status ?? '';
        if (status === 'succeeded' || status === 'failed' || status === 'canceled') break;
        await page.waitForTimeout(250);
      }
      if (status !== 'succeeded') throw new Error(`the waveform run ended ${status || 'without an answer'} (is ffmpeg on this machine?)`);
      if (!(await page.getByTestId(ID.entry).count())) await page.getByTestId('rail-media').click({ timeout: 8000 });
      await page.getByTestId(ID.entry).click({ timeout: 8000 });
      await page.getByTestId(ID.dialog).waitFor({ timeout: 8000 });
      const row = page.getByTestId(ID.recentRow(jobId));
      await row.waitFor({ timeout: 10000 });
      // a row the event stream has not marked finished yet opens as progress and turns into the card when the report says succeeded
      await row.getByRole('button').click({ timeout: 8000 });
      await page.getByTestId(ID.result).waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      const stills = await page.locator('[data-testid^="engines-still-"]').count();
      const inside = await page.evaluate(() => !!document.activeElement && !!document.querySelector('[data-testid=engines-dialog]')?.contains(document.activeElement));
      return { shown: (await page.getByTestId(ID.result).count()) === 1 && (await page.getByTestId(ID.place).count()) === 1, modal: true, detail: { jobId, stills, checks: await page.getByTestId(ID.checks).count(), startsInside: inside, engine: 'ffmpeg (this machine; waveform recipe over a typed test tone)' } };
    },
    async leave({ page }) {
      if (await page.getByTestId(ID.dismiss).count()) await page.getByTestId(ID.dismiss).click({ timeout: 3000 }).catch(() => undefined);
      await page.keyboard.press('Escape');
      await page.getByTestId(ID.dialog).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    },
  },
];
