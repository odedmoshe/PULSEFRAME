/**
 * The accessibility audit scenarios of «עקבו אחרי הדמות» (wave 8 subject, integration): a11y-audit.ts runs them in both languages and in
 * both themes. `subject-row`: the format view's row after a plan (state done) with its result panel open (the line «nobody has looked at
 * it», the list of centred clips with their jump buttons). `subject-keys`: the Inspector list of the format's keys of the selected clip.
 * A scenario PREPARES the page and says whether its state is shown; a11y-audit.ts runs its full heuristic on it. A state that could not be
 * brought up says `shown: false`, which the audit reports as a finding, never as a pass.
 * Synthetic data only: a scratch project of its own with two generated 2-second clips (ffmpeg testsrc2), a hand track on the first (every
 * frame set) and a 9:16 format, plus a still picture clip that the plan centres (still_centred), so the result list has a row. Nobody
 * looked at the framing.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';
import { SUBJECT_TESTIDS as ID } from '../../../apps/web/src/editor/subject/subject.testids.ts';

export interface SubjectA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface SubjectA11yScenario {
  id: string;
  prepare(ctx: SubjectA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: SubjectA11yCtx): Promise<void>;
}

const homes = new WeakMap<Page, { home: string; project: string; clipId: string; variantId: string }>();
const settle = (page: Page) => page.waitForTimeout(250);
const frame = (n: number) => ({ value: String(n), timescale: 30 });

/** The scratch project, opened in the format view with the tracked clip selected (made once per page; reused by the second scenario). */
async function ensure(ctx: SubjectA11yCtx) {
  const { page } = ctx;
  let s = homes.get(page);
  if (!s) {
    const home = page.url();
    const origin = new URL(home).origin;
    const headers = { origin, 'content-type': 'application/json' };
    const post = async (p: string, data: unknown) => { const r = await page.request.post(`${origin}/api/v1${p}`, { headers, data }); if (!r.ok()) throw new Error(`${p} answered ${r.status()}: ${(await r.text()).slice(0, 200)}`); return (await r.json()) as any; };
    const project = (await post('/projects', { name: 'subject-a11y', width: 320, height: 180 })).project.id as string;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-subj-a11y-'));
    const mp4 = path.join(dir, 'a.mp4');
    let clipId = '', variantId = '';
    try {
      execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-frames:v', '60', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', mp4]);
      const up = await page.request.post(`${origin}/api/v1/projects/${project}/assets`, { headers: { origin, 'x-filename': 'a.mp4' }, data: fs.readFileSync(mp4) });
      const assetId = ((await up.json()) as { assetId: string }).assetId;
      const r = await post(`/projects/${project}/transactions`, { ops: [
        { op: 'add_clip', args: { assetId, start: frame(0), duration: frame(60), withLinkedAudio: false } },
        { op: 'add_variant', args: { profileId: 'vertical-9x16' } },
      ] });
      clipId = r.results[0].output.clipId as string;
      variantId = r.results[1].output.variantId as string;
      execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x608060:s=320x180', '-frames:v', '1', path.join(dir, 'p.png')]);
      const pic = await page.request.post(`${origin}/api/v1/projects/${project}/assets`, { headers: { origin, 'x-filename': 'p.png' }, data: fs.readFileSync(path.join(dir, 'p.png')) });
      await post(`/projects/${project}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: ((await pic.json()) as { assetId: string }).assetId, start: frame(60), duration: frame(30) } }] });
      const mt = (await post(`/projects/${project}/transactions`, { ops: [{ op: 'create_motion_track', args: { assetId, kind: 'point', frame: 0, x: 3000, y: 5000, name: 'a11y' } }] })).results[0].output.motionTrackId as string;
      await post(`/projects/${project}/transactions`, { ops: [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: 60 }, (_, k) => ({ frame: k, x: 3000 + k * 60, y: 5000 })) } }] });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    s = { home, project, clipId, variantId };
    homes.set(page, s);
    const u = new URL(home);
    u.searchParams.set('project', project);
    await page.goto(u.toString());
    await page.getByTestId('timecode').waitFor({ timeout: 30000 });
    if ((await page.evaluate(() => document.documentElement.lang)) !== ctx.lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => undefined);
    await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 2, undefined, { timeout: 15000 });
    await page.locator(`[data-testid=format-chip][data-variant-id="${variantId}"]`).click();
    await page.getByTestId('format-badge').waitFor({ timeout: 10000 });
  }
  await page.locator(`.clip[data-clip-id="${s.clipId}"]`).click();
  await settle(page);
  return s;
}

export const subjectA11yScenarios: SubjectA11yScenario[] = [
  {
    id: 'subject-row',
    async prepare(ctx) {
      const { page } = ctx;
      await ensure(ctx);
      await page.getByTestId(ID.row).waitFor({ timeout: 10000 });
      await page.getByTestId(ID.follow).click();
      await page.waitForFunction((id) => document.querySelector(`[data-testid=${id}]`)?.getAttribute('data-state') === 'done', ID.row, { timeout: 20000 }).catch(() => undefined);
      await settle(page);
      const state = await page.getByTestId(ID.row).getAttribute('data-state').catch(() => null);
      const result = await page.getByTestId(ID.result).count();
      const unseen = await page.getByTestId(ID.unseen).count();
      const centred = await page.locator(`[data-testid^="subject-centred-"]`).count();
      return { shown: state === 'done' && result === 1 && unseen === 1, modal: false, detail: { rowState: state, resultPanel: result, unseenLine: unseen, centredRows: centred, fixture: 'synthetic testsrc2 clips, a hand track on the first; nobody looked at the framing' } };
    },
  },
  {
    id: 'subject-keys',
    async prepare(ctx) {
      const { page } = ctx;
      const s = await ensure(ctx);
      // the plan of subject-row wrote the keys; if that scenario did not run, plan here through the same button
      if (!(await page.getByTestId(ID.keys).count())) {
        await page.getByTestId(ID.follow).click().catch(() => undefined);
        await page.waitForFunction((id) => document.querySelector(`[data-testid=${id}]`)?.getAttribute('data-state') === 'done', ID.row, { timeout: 20000 }).catch(() => undefined);
        await page.locator(`.clip[data-clip-id="${s.clipId}"]`).click();
      }
      await page.getByTestId(ID.keys).waitFor({ timeout: 10000 }).catch(() => undefined);
      await page.getByTestId(ID.keys).scrollIntoViewIfNeeded().catch(() => undefined);
      await settle(page);
      const list = await page.getByTestId(ID.keys).count();
      const rows = await page.locator('[data-testid^="subject-key-"]:not([data-testid^="subject-key-delete-"])').count();
      const clear = await page.getByTestId(ID.clear).count();
      return { shown: list === 1 && rows > 0 && clear === 1, modal: false, detail: { list, keyRows: rows, clearButton: clear } };
    },
    async leave(ctx) {
      const s = homes.get(ctx.page);
      if (!s) return;
      await ctx.page.goto(s.home); // the page the audit had before these scenarios
      await ctx.page.getByTestId('timecode').waitFor({ timeout: 30000 }).catch(() => undefined);
      homes.delete(ctx.page);
    },
  },
];
