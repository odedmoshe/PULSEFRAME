/**
 * The accessibility audit scenarios of «הקלטה» (wave 8 capture, integration): the dialog (idle, asking, a problem, the voice-over
 * variant; modal), the 3-2-1 overlay, the recording bar (recording, stopping, voice-over), the line after the stop, and the transport's
 * voice-over button. Each PREPARES the page and says whether the state is shown (never assumed); a11y-audit.ts runs its heuristic on it
 * in both languages and both themes.
 *
 * REAL, said exactly: the audit's own server and the owner's session; the BUILT editor's dialog, engines, uploader and recording routes.
 * STAND-IN, labelled: the screen, camera and microphone are a canvas stream and a WebAudio destination installed in the page (the audit's
 * browser has no media device flags); «asking» holds the camera request open; «problem» throws NotAllowedError from it; «stopping» holds
 * the finish request until the state is measured; the after-stop line answers the finish with an import job id that never appears (the
 * real import still runs), so the line stays while it is measured. The countdown is HELD from the page side (labelled): while it is
 * measured, the page's one-second timers (the countdown's tick) are kept back and run when the state is left — the product reads no
 * test global (lead clean-up 2026-12-02). The voice-over counts its own 3 s before the bar. Each scenario has its own scratch project
 * with a 6 s title (the voice-over plays the film).
 */
import type { Page } from 'playwright';
import { CAPTURE_TESTIDS as TID } from '../../../apps/web/src/editor/capture/capture.testids.ts';

export interface CaptureA11yCtx { page: Page; lang: 'he' | 'en' }
export interface CaptureA11yScenario {
  id: 'capture-dialog' | 'capture-dialog-asking' | 'capture-dialog-problem' | 'capture-dialog-voiceover' | 'capture-countdown' | 'capture-bar' | 'capture-bar-stopping' | 'capture-after' | 'capture-bar-voiceover' | 'capture-voiceover-button';
  prepare(ctx: CaptureA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: CaptureA11yCtx): Promise<void>;
}
const sel = (id: string) => `[data-testid="${id}"]`;

async function api(page: Page, method: 'GET' | 'POST', p: string, body?: unknown): Promise<any> {
  const origin = new URL(page.url()).origin;
  const r = await page.context().request.fetch(`${origin}/api/v1${p}`, { method, ...(body !== undefined ? { data: body, headers: { 'content-type': 'application/json' } } : {}) });
  const text = await r.text();
  try { return JSON.parse(text); } catch { return text; }
}
/** A scratch project with a 6 s title, open in the editor in the run's language, stand-in devices installed. */
async function freshEditor(ctx: CaptureA11yCtx): Promise<string> {
  const { page, lang } = ctx;
  const pid = (await api(page, 'POST', '/projects', { name: 'a11y-capture', width: 640, height: 360, frameRate: { num: 30, den: 1 } })).project.id as string;
  await api(page, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_text', args: { text: lang === 'he' ? 'קריינות' : 'Narration', start: { value: '0', timescale: 1 }, duration: { value: '6', timescale: 1 } } }] });
  await page.goto(`${new URL(page.url()).origin}/?project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 20000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) await page.locator('[data-testid=lang-toggle]').click().catch(() => {});
  await page.evaluate(() => {
    // STAND-IN devices (labelled): a solid canvas for the screen and the camera, a WebAudio destination for the microphone
    const mk = (color: string) => { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const g = cv.getContext('2d')!; const draw = () => { g.fillStyle = color; g.fillRect(0, 0, 320, 180); requestAnimationFrame(draw); }; draw(); return cv.captureStream(30); };
    const md = navigator.mediaDevices as MediaDevices & { __standIn?: boolean };
    const w = window as unknown as { __a11yAc?: AudioContext; __a11yHold?: boolean; __a11yDeny?: boolean };
    md.getDisplayMedia = async () => mk('#204060');
    md.getUserMedia = async (c?: MediaStreamConstraints) => {
      if (w.__a11yDeny) throw new DOMException('denied by the audit stand-in', 'NotAllowedError');
      if (w.__a11yHold) return new Promise<MediaStream>(() => {});
      if (c?.video) return mk('#406020');
      const ac = (w.__a11yAc ??= new AudioContext()); await ac.resume().catch(() => undefined);
      const dest = ac.createMediaStreamDestination(); const o = ac.createOscillator(); o.frequency.value = 220; const gn = ac.createGain(); gn.gain.value = 0.05; o.connect(gn).connect(dest); o.start();
      return dest.stream;
    };
  });
  return pid;
}
/**
 * STAND-IN (labelled): hold the page's one-second timers (the countdown ticks with setTimeout(step, 1000)) while the overlay is measured;
 * `release` puts the originals back and runs what was held at once (a cancelled countdown's tick sees its cancel and does nothing).
 */
const holdSecondTimers = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __a11yHeldTimers?: { orig: typeof setTimeout; origClear: typeof clearTimeout; held: Map<number, () => void> } };
  if (w.__a11yHeldTimers) return;
  const orig = window.setTimeout, origClear = window.clearTimeout, held = new Map<number, () => void>();
  let next = -1;
  w.__a11yHeldTimers = { orig, origClear, held };
  window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) => {
    if (ms !== 1000 || typeof fn !== 'function') return orig(fn, ms, ...a);
    const id = next--; held.set(id, () => (fn as (...x: unknown[]) => void)(...a)); return id;
  }) as typeof setTimeout;
  window.clearTimeout = ((id?: number) => { if (typeof id === 'number' && held.delete(id)) return; origClear(id); }) as typeof clearTimeout;
});
const releaseSecondTimers = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __a11yHeldTimers?: { orig: typeof setTimeout; origClear: typeof clearTimeout; held: Map<number, () => void> } };
  const h = w.__a11yHeldTimers; if (!h) return;
  window.setTimeout = h.orig; window.clearTimeout = h.origClear; delete w.__a11yHeldTimers;
  for (const f of h.held.values()) h.orig(f, 0);
}).catch(() => undefined);
/** The open event, asked again until the dialog shows (the host ignores it until the document has loaded). */
const openDialog = async (page: Page, kind: 'record' | 'voice-over' = 'record') => {
  for (let i = 0; i < 40 && !(await page.locator(sel(TID.dialog)).count()); i++) { await page.evaluate((k) => globalThis.dispatchEvent(new CustomEvent('pf-capture-open', { detail: k })), kind); await page.waitForTimeout(250); }
  await page.locator(sel(TID.dialog)).waitFor({ timeout: 8000 }); await page.waitForTimeout(200);
};
const choose = async (page: Page, o: { mode: 'screen' | 'camera' | 'screen-camera'; mic: boolean; countdown: boolean }) => {
  await page.locator(sel(TID.mode(o.mode))).click();
  const sw = async (id: string, want: boolean) => { const el = page.locator(sel(id)); if ((await el.getAttribute('aria-checked')) !== String(want)) await el.click(); };
  await sw(TID.microphone, o.mic); await sw(TID.countdownSwitch, o.countdown);
};
const visible = (page: Page, s: string) => page.locator(s).first().isVisible().catch(() => false);
const escape = async (page: Page) => { await page.keyboard.press('Escape').catch(() => undefined); await page.waitForTimeout(300); };
/** A camera take on the stand-in, recording: the bar on screen. */
async function recording(ctx: CaptureA11yCtx): Promise<boolean> {
  await freshEditor(ctx);
  await openDialog(ctx.page);
  await choose(ctx.page, { mode: 'camera', mic: false, countdown: false });
  await ctx.page.locator(sel(TID.start)).click();
  return ctx.page.locator(sel(TID.bar)).waitFor({ timeout: 20000 }).then(() => true, () => false);
}
const discardTake = async (page: Page) => { if (await visible(page, sel(TID.discard))) await page.locator(sel(TID.discard)).click().catch(() => undefined); await page.waitForTimeout(500); };
let heldFinish: (() => Promise<void>) | null = null;

export const captureA11yScenarios: CaptureA11yScenario[] = [
  {
    id: 'capture-dialog',
    async prepare(ctx) { await freshEditor(ctx); await openDialog(ctx.page); const cards = await ctx.page.locator(`${sel(TID.dialog)} [data-testid^="capture-mode-"]`).count(); return { shown: cards === 3 && (await visible(ctx.page, sel(TID.start))), modal: true, detail: { cards } }; },
    leave: async ({ page }) => escape(page),
  },
  {
    id: 'capture-dialog-asking',
    async prepare(ctx) {
      await freshEditor(ctx);
      await ctx.page.evaluate(() => { (window as unknown as { __a11yHold: boolean }).__a11yHold = true; });
      await openDialog(ctx.page);
      await choose(ctx.page, { mode: 'camera', mic: false, countdown: false });
      await ctx.page.locator(sel(TID.start)).click();
      const shown = await ctx.page.locator(`${sel(TID.dialog)} .pf-cap-body[data-state=asking]`).waitFor({ timeout: 8000 }).then(() => true, () => false);
      return { shown, modal: true };
    },
    leave: async ({ page }) => escape(page),
  },
  {
    id: 'capture-dialog-problem',
    async prepare(ctx) {
      await freshEditor(ctx);
      await ctx.page.evaluate(() => { (window as unknown as { __a11yDeny: boolean }).__a11yDeny = true; });
      await openDialog(ctx.page);
      await choose(ctx.page, { mode: 'camera', mic: false, countdown: false });
      await ctx.page.locator(sel(TID.start)).click();
      const shown = await ctx.page.locator(`${sel(TID.problem)}:not([hidden])`).waitFor({ timeout: 8000 }).then(() => true, () => false);
      return { shown, modal: true, detail: { problem: (await ctx.page.locator(sel(TID.problem)).innerText().catch(() => '')).slice(0, 120) } };
    },
    leave: async ({ page }) => escape(page),
  },
  {
    id: 'capture-dialog-voiceover',
    async prepare(ctx) { await freshEditor(ctx); await openDialog(ctx.page, 'voice-over'); const radios = await ctx.page.locator(`${sel(TID.dialog)} [data-testid^="capture-mode-"]`).count(); return { shown: radios === 0 && (await visible(ctx.page, `${sel(TID.dialog)} [role=switch]`)), modal: true }; },
    leave: async ({ page }) => escape(page),
  },
  {
    id: 'capture-countdown',
    async prepare(ctx) {
      await freshEditor(ctx);
      await openDialog(ctx.page);
      await choose(ctx.page, { mode: 'camera', mic: false, countdown: true });
      await holdSecondTimers(ctx.page);
      await ctx.page.locator(sel(TID.start)).click();
      const shown = await ctx.page.locator(sel(TID.countdown)).waitFor({ timeout: 15000 }).then(() => true, () => false);
      return { shown, modal: false, detail: { left: await ctx.page.locator(sel(TID.countdown)).getAttribute('data-left').catch(() => null) } };
    },
    leave: async ({ page }) => { await escape(page); await releaseSecondTimers(page); await page.locator(sel(TID.countdown)).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined); },
  },
  {
    id: 'capture-bar',
    async prepare(ctx) { const shown = await recording(ctx); await ctx.page.waitForTimeout(1200); return { shown, modal: false }; },
    leave: async ({ page }) => discardTake(page),
  },
  {
    id: 'capture-bar-stopping',
    async prepare(ctx) {
      const up = await recording(ctx);
      const held: (() => void)[] = [];
      await ctx.page.route('**/api/v1/recordings/*/finish', async (route) => { await new Promise<void>((r) => held.push(r)); await route.continue().catch(() => undefined); });
      heldFinish = async () => { for (const r of held.splice(0)) r(); await ctx.page.unroute('**/api/v1/recordings/*/finish').catch(() => undefined); };
      await ctx.page.waitForTimeout(1200);
      if (up) await ctx.page.locator(sel(TID.stop)).click();
      const shown = up && (await ctx.page.locator('.pf-cap-after[data-state=stopping]').waitFor({ timeout: 10000 }).then(() => true, () => false));
      return { shown, modal: false };
    },
    leave: async ({ page }) => { await heldFinish?.(); heldFinish = null; await page.waitForTimeout(800); },
  },
  {
    id: 'capture-after',
    async prepare(ctx) {
      const up = await recording(ctx);
      // STAND-IN answer: the real finish runs; its import job id is replaced by one that never appears, so the line stays while measured
      await ctx.page.route('**/api/v1/recordings/*/finish', async (route) => {
        const r = await route.fetch();
        const body = (await r.json().catch(() => null)) as { importJob?: { jobId: string } } | null;
        if (body?.importJob) body.importJob = { ...body.importJob, jobId: 'imp_a11y_stand_in' };
        await route.fulfill({ response: r, json: body ?? {} });
      });
      await ctx.page.waitForTimeout(1200);
      if (up) await ctx.page.locator(sel(TID.stop)).click();
      const shown = up && (await ctx.page.locator('.pf-cap-after[data-state=waiting]').waitFor({ timeout: 20000 }).then(() => true, () => false));
      return { shown, modal: false, detail: { line: (await ctx.page.locator('.pf-cap-after').first().innerText().catch(() => '')).slice(0, 160) } };
    },
    leave: async ({ page }) => { await page.unroute('**/api/v1/recordings/*/finish').catch(() => undefined); await page.reload(); await page.getByTestId('timecode').waitFor({ timeout: 20000 }).catch(() => undefined); },
  },
  {
    id: 'capture-bar-voiceover',
    async prepare(ctx) {
      await freshEditor(ctx); // the voice-over counts its own 3 s, then the bar
      await openDialog(ctx.page, 'voice-over');
      await ctx.page.locator(sel(TID.start)).click();
      const up = await Promise.race([
        ctx.page.locator(`${sel(TID.bar)}[data-variant=voice-over]`).waitFor({ timeout: 20000 }).then(() => 'bar'),
        ctx.page.locator(`${sel(TID.problem)}:not([hidden])`).waitFor({ timeout: 20000 }).then(() => 'problem'),
      ]).catch(() => 'nothing');
      await ctx.page.waitForTimeout(800);
      return { shown: up === 'bar' && (await visible(ctx.page, sel(TID.filmWhile))), modal: false, detail: { up, problem: up === 'problem' ? (await ctx.page.locator(sel(TID.problem)).innerText().catch(() => '')).slice(0, 120) : undefined } };
    },
    leave: async ({ page }) => { await discardTake(page); await escape(page); },
  },
  {
    id: 'capture-voiceover-button',
    async prepare(ctx) {
      await freshEditor(ctx);
      const b = ctx.page.locator(sel(TID.voiceOverButton));
      // the button is disabled, with its reason, until the project has loaded (VoiceOverButton.tsx): the state is read once it has. Read
      // straight after the timecode it was disabled in one run of the full audit under load (2026-12-02) and passed 10/10 alone.
      await ctx.page.waitForFunction((s) => { const el = document.querySelector<HTMLButtonElement>(s); return !!el && !el.disabled; }, sel(TID.voiceOverButton), { timeout: 15000 }).catch(() => undefined);
      await b.focus().catch(() => undefined);
      return { shown: (await b.count()) === 1 && (await b.isEnabled()), modal: false };
    },
  },
];
