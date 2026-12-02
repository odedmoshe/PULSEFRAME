/**
 * Accessibility states of «מאחורי הדמות» (wave 8 behind W3): the Place tab block of a title (off, on, and the no-subject line), the Mask
 * tab block of a picture, and the drawing mode «סמנו את הדמות» on the monitor with three points placed by keyboard (its live region,
 * Done and Cancel reachable, dir=ltr geometry inside an rtl page). a11y-audit.ts runs each scenario in the dark and the light pass, as it
 * does the stabilisation ones, and says whether the state is shown. The project is SYNTHETIC (a 640×360 picture made with ffmpeg, a title),
 * made through the same routes the editor uses and left in the audit's own data directory. The blocks are mounted only when the engine
 * is built (BEHIND_GRAPH_BUILT, BEHIND_COVERAGE_BUILT): before that a scenario reports `shown: false` and the audit says so, never a pass.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';
import { BEHIND_TESTIDS as ID } from '../../../apps/web/src/editor/behind/behind.testids.ts';

export interface BehindA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface BehindA11yScenario {
  id: string;
  prepare(ctx: BehindA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: BehindA11yCtx): Promise<void>;
}

const rt = (n: number) => ({ value: String(n), timescale: 30 });
let made: { origin: string; pid: string; pic: string; title: string } | null = null;

async function api(page: Page, method: 'GET' | 'POST', p: string, body?: unknown, raw?: Buffer, filename?: string): Promise<any> {
  const origin = new URL(page.url()).origin;
  const r = await page.context().request.fetch(`${origin}/api/v1${p}`, { method, ...(raw ? { data: raw, headers: { 'x-filename': filename ?? 'f.png' } } : body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return { status: r.status(), body: JSON.parse(text) }; } catch { return { status: r.status(), body: text }; }
}
async function ensure(page: Page): Promise<{ origin: string; pid: string; pic: string; title: string }> {
  const origin = new URL(page.url()).origin;
  if (made && made.origin === origin) return made;
  const file = path.join(os.tmpdir(), `pf-a11y-behind-${process.pid}.png`);
  if (!fs.existsSync(file)) execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:s=640x360', '-frames:v', '1', file]);
  const pid = (await api(page, 'POST', '/projects', { name: 'a11y-behind', width: 640, height: 360 })).body.project.id as string;
  const asset = (await api(page, 'POST', `/projects/${pid}/assets`, undefined, fs.readFileSync(file), 'scene.png')).body.assetId as string;
  const pic = (await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: asset, start: rt(0), duration: rt(150) } }] })).body.results[0].output.clipId as string;
  const title = (await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_text', args: { text: 'יום הולדת', start: rt(0), duration: rt(150) } }] })).body.results[0].output.clipId as string;
  made = { origin, pid, pic, title };
  return made;
}
async function open(ctx: BehindA11yCtx, select: 'pic' | 'title', tab: string, sectionId: string) {
  const { page, lang } = ctx;
  const m = await ensure(page);
  await page.goto(`${m.origin}/?project=${m.pid}`);
  await page.getByTestId('timecode').waitFor();
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => {});
  await page.locator(`.clip[data-clip-id="${m[select]}"]`).click({ position: { x: 4, y: 4 } });
  await page.getByTestId(`insp-tab-${tab}`).click({ timeout: 8000 }).catch(() => {});
  const sec = page.getByTestId(`section-${sectionId}`);
  const there = await sec.waitFor({ timeout: 6000 }).then(() => true, () => false);
  if (there && (await sec.getAttribute('data-open')) !== 'true') await sec.locator('.pf-section-toggle').click();
  return { m, there };
}
const tx = (page: Page, pid: string, ops: unknown[]) => api(page, 'POST', `/projects/${pid}/transactions`, { ops });
const ELLIPSE = { source: 'shape', shape: 'ellipse', x: 0, y: 0, width: 0.3, height: 0.5, motionTrackId: null, feather: 0 };
/** Put the project in one state through the owner's own operations (the same routes the editor uses). */
async function setState(page: Page, m: { pid: string; pic: string; title: string }, o: { subject: boolean; behind: boolean }) {
  await tx(page, m.pid, [{ op: 'set_clip_subject', args: { clipId: m.pic, subject: o.subject ? ELLIPSE : null } }]);
  await tx(page, m.pid, [{ op: 'set_clip_behind', args: { clipIds: [m.title], behind: o.behind } }]);
}

export const behindA11yScenarios: BehindA11yScenario[] = [
  {
    id: 'behind-place-off',
    async prepare(ctx) {
      const m = await ensure(ctx.page);
      await setState(ctx.page, m, { subject: false, behind: false }).catch(() => undefined);
      const { there } = await open(ctx, 'title', 'place', 'behind');
      const t = ctx.page.getByTestId(ID.toggle);
      return { shown: there && (await t.count()) === 1 && (await t.getAttribute('aria-pressed')) === 'false', modal: false, detail: { block: 'Place tab, behind off' } };
    },
  },
  {
    id: 'behind-place-no-subject',
    async prepare(ctx) {
      const m = await ensure(ctx.page);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_subject', args: { clipId: m.pic, subject: null } }]).catch(() => undefined);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_behind', args: { clipIds: [m.title], behind: true } }]);
      const { there } = await open(ctx, 'title', 'place', 'behind');
      const line = ctx.page.locator(`[data-testid=${ID.state}][data-state=no-subject]`);
      return { shown: there && (await line.count()) === 1 && (await ctx.page.getByTestId(ID.markOpen).count()) === 1, modal: false, detail: { block: 'Place tab, behind on, no subject marked: the no-subject line and «סמנו את הדמות»' } };
    },
  },
  {
    id: 'behind-place-on',
    async prepare(ctx) {
      const m = await ensure(ctx.page);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_subject', args: { clipId: m.pic, subject: ELLIPSE } }]);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_behind', args: { clipIds: [m.title], behind: true } }]);
      const { there } = await open(ctx, 'title', 'place', 'behind');
      const t = ctx.page.getByTestId(ID.toggle);
      return { shown: there && (await t.getAttribute('aria-pressed')) === 'true' && (await ctx.page.getByTestId(ID.honesty).count()) >= 1, modal: false, detail: { block: 'Place tab, behind on, subject marked' } };
    },
  },
  {
    id: 'behind-mask',
    async prepare(ctx) {
      const m = await ensure(ctx.page);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_subject', args: { clipId: m.pic, subject: ELLIPSE } }]);
      const { there } = await open(ctx, 'pic', 'mask', 'subject');
      return { shown: there && (await ctx.page.getByTestId(ID.subjectSection).count()) === 1 && (await ctx.page.getByTestId(ID.moves).count()) === 1, modal: false, detail: { block: 'Mask tab, «הדמות בתמונה», with a shape' } };
    },
  },
  {
    id: 'behind-picker-three-points',
    async prepare(ctx) {
      const m = await ensure(ctx.page);
      await tx(ctx.page, m.pid, [{ op: 'set_clip_subject', args: { clipId: m.pic, subject: null } }]).catch(() => undefined);
      const { there } = await open(ctx, 'pic', 'mask', 'subject');
      if (!there) return { shown: false, modal: false, detail: { block: 'the Mask block is not mounted (the engine is not built)' } };
      await ctx.page.getByTestId(ID.subjectRedraw).click();
      await ctx.page.getByTestId(ID.picker).waitFor({ timeout: 6000 });
      await ctx.page.locator(`[data-testid=${ID.pickerShape}][data-shape=polygon]`).click();
      await ctx.page.getByTestId(ID.picker).focus();
      for (let i = 0; i < 3; i++) { for (let k = 0; k < 8; k++) await ctx.page.keyboard.press(i === 1 ? 'ArrowRight' : 'ArrowDown'); await ctx.page.keyboard.press('Space'); }
      const live = ((await ctx.page.getByTestId(ID.pickerLive).textContent()) ?? '').trim();
      const n = await ctx.page.getByTestId(ID.pickerPoint).count();
      return { shown: n === 3 && /3/.test(live) && (await ctx.page.getByTestId(ID.pickerDone).count()) === 1 && (await ctx.page.getByTestId(ID.pickerCancel).count()) === 1, modal: false, detail: { block: 'drawing mode, polygon, three points by keyboard', points: n, live } };
    },
    async leave(ctx) {
      if ((await ctx.page.getByTestId(ID.picker).count()) > 0) await ctx.page.getByTestId(ID.pickerCancel).click().catch(() => {});
    },
  },
];
