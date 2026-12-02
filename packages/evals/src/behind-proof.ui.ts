/**
 * proof:behind, the editor part (wave 8 behind W3): U1 and U2 of behind-proof.ts, in headless Chromium against the REAL server and the
 * BUILT web app (`pnpm build` first), on the synthetic F1 scene of behind-proof.render.ts (made at run time, deleted at exit).
 * Written against the contracts before W1 and W2 were in this worktree: NOT RUN by its author. Nothing here looks or listens: it counts
 * history events, elements and bytes.
 *   U1  keyboard only: select the title, Place tab → «מאחורי הדמות» → «סמנו את הדמות», arrows + Space × 4 + Enter: exactly ONE history
 *       entry, subject on the picture and `behind` on the title; the dashed outline element is present with the honesty line; and, from a
 *       second start, Escape before Enter commits nothing.
 *   U2  the paused editor preview equals the server's still byte for byte at three frames, and the exported frame is within the
 *       render-fuzz bound (mean difference ≤ 6 of 255) of its still.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { BEHIND_SENTENCES, findClip } from '@pulseframe/core';
import { BEHIND_TESTIDS as ID } from '../../../apps/web/src/editor/behind/behind.testids.ts';
import { seekTo } from './seek.ts';
import { behindProofKit as K } from './behind-proof.render.ts';
import type { BehindProofPart } from './behind-proof.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const guard = async (fn: () => Promise<true | string>): Promise<true | string> => { try { return await fn(); } catch (e) { return `did not run: ${e instanceof Error ? e.message : String(e)}`.slice(0, 600); } };
const events = async (c: Awaited<ReturnType<typeof K.setup>>, pid: string) => ((await K.must(c, 'GET', `/projects/${pid}/history?since=0`)).events as unknown[]).length;

async function openEditor(c: Awaited<ReturnType<typeof K.setup>>, pid: string, selectClip: string) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f');
  await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); } catch { /* storage unavailable */ } });
  const page = await ctx.newPage();
  await page.goto(`${c.ownerUrl}&project=${pid}`);
  await page.getByTestId('timecode').waitFor({ timeout: 30_000 });
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'he') await page.locator('[data-testid=lang-toggle]').click();
  await page.waitForFunction(() => document.querySelectorAll('.clip').length >= 2, undefined, { timeout: 15_000 });
  await page.locator(`.clip[data-clip-id="${selectClip}"]`).click();
  return { page, close: () => browser.close() };
}
/** Tab to the control with the keyboard only: Tab until it holds the focus (at most 200 presses). */
async function tabTo(page: Page, testId: string) {
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate((id) => (document.activeElement as HTMLElement | null)?.dataset.testid === id, testId)) return true;
    await page.keyboard.press('Tab');
  }
  return false;
}

const checks: Record<string, () => Promise<true | string>> = {
  U1: () => guard(async () => {
    const c = await K.setup();
    const s = await K.sceneF1(c, 'u1', { subject: null, behind: false });
    const e = await openEditor(c, s.pid, s.title);
    try {
      const { page } = e;
      await page.getByTestId('insp-tab-place').click();
      const sec = page.getByTestId('section-behind');
      await sec.waitFor({ timeout: 8000 });
      if ((await sec.getAttribute('data-open')) !== 'true') await sec.locator('.pf-section-toggle').click();
      const before = await events(c, s.pid);
      const placePoints = async (n: number) => {
        await page.getByTestId(ID.picker).waitFor({ timeout: 8000 });
        for (let i = 0; i < n; i++) { for (let k = 0; k < 6; k++) await page.keyboard.press(i % 2 ? 'ArrowRight' : 'ArrowDown'); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Space'); }
      };
      // 1: Escape before Enter commits nothing
      if (!(await tabTo(page, ID.markOpen))) return 'the keyboard did not reach «סמנו את הדמות» in the Place block';
      await page.keyboard.press('Enter');
      await placePoints(3);
      await page.keyboard.press('Escape');
      await sleep(400);
      const afterEsc = await events(c, s.pid);
      const gone = (await page.getByTestId(ID.picker).count()) === 0;
      if (afterEsc !== before || !gone) return `Escape: ${afterEsc - before} history entries were added, the drawing mode is ${gone ? 'closed' : 'still open'}`;
      // 2: four points and Enter: one entry
      if (!(await tabTo(page, ID.markOpen))) return 'the keyboard did not reach «סמנו את הדמות» a second time';
      await page.keyboard.press('Enter');
      await placePoints(4);
      const live = ((await page.getByTestId(ID.pickerLive).textContent()) ?? '').trim();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('[data-testid=behind-picker]').length === 0, undefined, { timeout: 8000 });
      await sleep(600);
      const after = await events(c, s.pid);
      const d = await K.getDoc(c, s.pid);
      const pic = findClip(d, s.pic)?.clip as { subject?: { shape: string; points?: unknown[] } } | undefined, t = findClip(d, s.title)?.clip as { behind?: boolean } | undefined;
      const outline = await page.getByTestId(ID.outline).count();
      const honesty = ((await page.getByTestId(ID.honesty).first().textContent().catch(() => '')) ?? '').includes(BEHIND_SENTENCES.edges.he);
      const bad: string[] = [];
      if (after - before !== 1) bad.push(`${after - before} history entries (want exactly 1)`);
      if (pic?.subject?.shape !== 'polygon' || pic.subject.points?.length !== 4) bad.push(`the picture's subject is ${JSON.stringify(pic?.subject)?.slice(0, 120)}`);
      if (t?.behind !== true) bad.push('the title has no behind');
      if (outline < 1) bad.push('no dashed outline element');
      if (!honesty) bad.push('the honesty line is not shown');
      if (!/4/.test(live)) bad.push(`the live region said «${live}»`);
      return bad.length === 0 ? true : bad.join('; ');
    } finally { await e.close(); }
  }),
  U2: () => guard(async () => {
    const c = await K.setup();
    const s = await K.sceneF1(c, 'u2');
    const e = await openEditor(c, s.pid, s.title);
    try {
      const { page } = e;
      const bad: string[] = [];
      for (const frame of [5, 25, 50]) {
        await seekTo(page, frame);
        const shown = await page.evaluate(async () => {
          const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
          const read = () => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
          let last = read();
          for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 400));
            const now = read();
            let same = now.length === last.length;
            for (let j = 0; same && j < now.length; j++) if (now[j] !== last[j]) same = false;
            if (cv.dataset.quality === 'full' && same) return { ok: true, w: cv.width, h: cv.height, rgb: Array.from(now), frame: Number(cv.dataset.frame ?? -1) };
            last = now;
          }
          return { ok: false, w: cv.width, h: cv.height, rgb: [] as number[], frame: -1 };
        });
        if (!shown.ok) { bad.push(`frame ${frame}: the stage did not settle at full quality within 16 s`); continue; }
        const st = await K.still(c, s.pid, shown.frame >= 0 ? shown.frame : frame);
        if (st.w !== shown.w || st.h !== shown.h) { bad.push(`frame ${frame}: ${shown.w}x${shown.h} on the stage, ${st.w}x${st.h} in the still`); continue; }
        let diff = 0;
        for (let i = 0; i < st.w * st.h; i++) if (st.rgb[i * 3] !== shown.rgb[i * 4] || st.rgb[i * 3 + 1] !== shown.rgb[i * 4 + 1] || st.rgb[i * 3 + 2] !== shown.rgb[i * 4 + 2]) diff++;
        if (diff) bad.push(`frame ${frame}: ${diff} pixels differ between the paused preview and the still`);
      }
      // the exported frame against its still (the render-fuzz bound: mean absolute difference ≤ 6 of 255)
      const job = await K.call(c, 'POST', `/projects/${s.pid}/exports`, {});
      if (job.status !== 202) return `export refused: ${JSON.stringify(job.body).slice(0, 200)}`;
      let j: any;
      for (let i = 0; i < 1200; i++) { j = (await K.call(c, 'GET', `/jobs/${job.body.jobId}`)).body; if (['succeeded', 'failed', 'canceled'].includes(j.status)) break; await sleep(250); }
      if (j.status !== 'succeeded') return `the export ${j.status}: ${JSON.stringify(j.error)?.slice(0, 200)}`;
      const out = path.join(c.art, 'u2-export.mp4');
      fs.writeFileSync(out, (await K.call(c, 'GET', `/jobs/${job.body.jobId}/output`)).body as Buffer);
      const means: number[] = [];
      for (const frame of [5, 25, 50]) {
        const st = await K.still(c, s.pid, frame);
        const ex = K.ff(['-i', out, '-vf', `select=eq(n\\,${frame})`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
        let sum = 0;
        for (let i = 0; i < st.rgb.length; i++) sum += Math.abs(st.rgb[i]! - ex[i]!);
        means.push(Number((sum / st.rgb.length).toFixed(2)));
      }
      if (means.some((m) => !(m <= 6))) bad.push(`exported frames differ from their stills by a mean of ${means.join(', ')} of 255 (limit 6)`);
      if (bad.length === 0) console.log(`  U2 sample: paused preview = still at frames 5, 25, 50 (0 pixels differ); exported frame mean |Δ| ${means.join(', ')} of 255 (limit 6)`);
      return bad.length === 0 ? true : bad.join('; ');
    } finally { await e.close(); }
  }),
};

export const BEHIND_PROOF_UI: BehindProofPart = { built: true, checks };
