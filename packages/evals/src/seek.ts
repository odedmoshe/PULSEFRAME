/**
 * One way for every browser proof to move the paused editor to a frame: a click on the ruler where the ruler itself draws that
 * frame, as the owner does. The scale is read from the timeline (`.tl-inner[data-pps]`, the px a second the ruler's ticks are
 * drawn at), never assumed: the editor fits a short film to the ruler when it opens (wave 8D), the timeline scrolls sideways,
 * and the track heads cover its left edge, so a fixed 90 px/s or a fraction of the ruler's width lands on another frame.
 *
 *   seekTo(page, frame)  scrolls the timeline so the frame's x is in view (past the track heads), clicks it with Alt held
 *                        (Alt turns off snapping to edit points, the editor's own way to land exactly), waits until the
 *                        playhead's data-frame equals the frame and throws with both numbers when it does not.
 */
import type { Page } from 'playwright';

export interface Rate { num: number; den: number }
export interface SeekGeometry {
  /** The ruler's px a second (`.tl-inner[data-pps]`). */
  pps: number;
  /** The ruler's left edge in client px (it moves with the timeline's scroll). */
  rulerLeft: number;
  /** The timeline viewport (`.tl-scroll`) in client px and its scroll. */
  viewLeft: number; viewWidth: number; scrollLeft: number; maxScroll: number;
  /** The width of the track heads that cover the viewport's left edge (`--tl-head`). */
  head: number;
}
export interface SeekPlan { x: number; scrollLeft: number }

/**
 * The product takes the NEAREST frame to the pointer (scrub.logic.ts frameAtX: Math.round), so a frame owns the x range
 * [edge - w/2, edge + w/2] around its drawn left edge, w = px a frame. Returns that range (client px) for a frame whose edge is at `x`.
 */
export const frameBox = (x: number, pps: number, rate: Rate): { from: number; to: number; width: number } => {
  const width = (rate.den / rate.num) * pps;
  return { from: x - width / 2, to: x + width / 2, width };
};

/**
 * The click x for a frame edge at `edge`. Where a frame is at least 2 px wide: the whole-pixel x nearest the edge, so the click lands
 * in the middle of the frame's box whether the browser keeps, rounds or truncates a fractional pointer x (an exact fractional x on
 * the box's edge once landed one frame early at 78.5 px/s). Narrower frames cannot be aimed at: the plain edge, and seekTo then
 * steps the remaining frames with the editor's own frame-step key.
 */
export const clickX = (edge: number, pps: number, rate: Rate): number => (frameBox(edge, pps, rate).width >= 2 ? Math.round(edge) : edge);

/** Where to click (client x) for `frame`, and the scroll that puts it in view (unchanged when it already is). Pure. */
export function seekPlan(g: SeekGeometry, frame: number, rate: Rate = { num: 30, den: 1 }): SeekPlan {
  if (!(g.pps > 0)) throw new Error(`seekTo: the timeline has no scale (data-pps = ${g.pps})`);
  const offset = ((frame * rate.den) / rate.num) * g.pps; // px from the ruler's time origin
  const edge = g.rulerLeft + offset;
  const x = clickX(edge, g.pps, rate);
  const from = g.viewLeft + g.head + 2, to = g.viewLeft + g.viewWidth - 2;
  if (x >= from && x <= to) return { x, scrollLeft: g.scrollLeft };
  // put it a quarter into the visible lanes, as the editor does when it follows the playhead
  const want = Math.max(0, Math.min(g.maxScroll, g.scrollLeft + (x - from) - (to - from) / 4));
  return { x: clickX(edge - (want - g.scrollLeft), g.pps, rate), scrollLeft: want };
}

const geometry = (page: Page): Promise<SeekGeometry> => page.evaluate(() => {
  const r = document.querySelector<HTMLElement>('[data-testid=ruler]'), sc = document.querySelector<HTMLElement>('.tl-scroll'), inner = document.querySelector<HTMLElement>('.tl-inner');
  if (!r || !sc || !inner) throw new Error('seekTo: no ruler on the page');
  const v = sc.getBoundingClientRect();
  return { pps: Number(inner.getAttribute('data-pps')), rulerLeft: r.getBoundingClientRect().left, viewLeft: v.left + sc.clientLeft, viewWidth: sc.clientWidth,
    scrollLeft: sc.scrollLeft, maxScroll: sc.scrollWidth - sc.clientWidth, head: parseFloat(getComputedStyle(inner).getPropertyValue('--tl-head')) || 0 };
});

/**
 * A press within this many px of the playhead's line is a grab of the playhead, not a jump (useScrub `jump = false`, scrub.logic GRAB_PX 24,
 * 12 px each side of the line and wider at its cap): the playhead keeps the distance to the pointer and does not move. A frame that close to
 * where the playhead already is (seed 7 of render-fuzz: frame 131 from 128 at 4.2 px a frame) is reached by the frame keys instead.
 */
export const GRAB_REACH_PX = 24;
export const needsStepping = (current: number, frame: number, pps: number, rate: Rate): boolean => current !== frame && Math.abs(frame - current) * frameBox(0, pps, rate).width <= GRAB_REACH_PX;

/** The rows (client y) tried for a press on the ruler, in order: its middle, then just inside its top and bottom edges. Pure. */
export const rowsOf = (rb: { y: number; height: number }): number[] => [rb.y + rb.height / 2, rb.y + 1.5, rb.y + rb.height - 1.5];
/** The first row where the ruler itself is under the pointer (`free[i]` for `rowsOf(rb)[i]`), or null when something covers every row. Pure. */
export const pressRow = (rb: { y: number; height: number }, free: readonly boolean[]): number | null => { const rows = rowsOf(rb); const i = free.findIndex(Boolean); return i >= 0 ? rows[i]! : null; };

export interface SeekResult { frame: number; shown: number; pps: number; x: number; via: 'mouse' | 'pointer-event' | 'keys' }

/**
 * Seeks the editor to `frame` through the ruler (see the file note). Throws `seekTo: asked frame A, the playhead shows B …` when
 * the playhead does not reach it within `timeout` ms.
 */
export async function seekTo(page: Page, frame: number, opts: { rate?: Rate; timeout?: number } = {}): Promise<SeekResult> {
  const rate = opts.rate ?? { num: 30, den: 1 };
  await page.getByTestId('ruler').waitFor({ timeout: opts.timeout ?? 30_000 });
  let g = await geometry(page);
  const now = Number(await page.getByTestId('playhead').getAttribute('data-frame'));
  if (needsStepping(now, frame, g.pps, rate)) {
    for (let i = 0; i < Math.abs(frame - now); i++) await page.keyboard.press(frame > now ? 'ArrowRight' : 'ArrowLeft');
    const ok = await page.waitForFunction((f) => document.querySelector('[data-testid=playhead]')?.getAttribute('data-frame') === String(f), frame, { timeout: opts.timeout ?? 5000 }).then(() => true, () => false);
    const shown = Number(await page.getByTestId('playhead').getAttribute('data-frame'));
    if (!ok) throw new Error(`seekTo: asked frame ${frame}, the playhead shows ${shown} (ruler at ${g.pps} px/s, stepped ${frame - now} frames with the arrow keys from ${now}: too near the playhead to click)`);
    return { frame, shown, pps: g.pps, x: NaN, via: 'keys' };
  }
  let plan = seekPlan(g, frame, rate);
  if (plan.scrollLeft !== g.scrollLeft) {
    await page.evaluate((left) => { document.querySelector<HTMLElement>('.tl-scroll')!.scrollLeft = left; }, plan.scrollLeft);
    await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => r(true))));
    g = await geometry(page);
    plan = seekPlan(g, frame, rate);
  }
  const rb = (await page.getByTestId('ruler').boundingBox())!;
  // the press must land on the ruler itself: a marker on the ruler is a button that goes to ITS frame (seed 7 of render-fuzz: a
  // marker's label at frame 128 covered the x of frame 131), and it leaves the ruler's top and bottom rows free (timeline.css
  // .user-marker inset-block 3px), so the first row where nothing covers the ruler is taken
  const y = pressRow(rb, await page.evaluate(([x, ys]) => (ys as number[]).map((yy) => { const r = document.querySelector('[data-testid=ruler]'); const e = document.elementFromPoint(x as number, yy); return !!r && e === r; }), [plan.x, rowsOf(rb)] as const));
  // a real click when the ruler is what is under that point; otherwise (a sheet or popover over the timeline) the same press is
  // sent to the ruler as a pointer event, which the editor takes as a press on the ruler (scrub.logic.ts pressStartsScrub)
  const onRuler = y !== null;
  const under = await page.evaluate(([x, yy]) => { const e = document.elementFromPoint(x!, yy!) as HTMLElement | null; return e ? `${e.tagName.toLowerCase()}${e.className ? '.' + String(e.className).replace(/ /g, '.') : ''}${e.dataset.testid ? `[${e.dataset.testid}]` : ''}` : 'nothing'; }, [plan.x, y ?? rb.y + rb.height / 2]);
  let via: SeekResult['via'] = 'mouse';
  if (onRuler) {
    await page.keyboard.down('Alt');
    try { await page.mouse.click(plan.x, y!); } finally { await page.keyboard.up('Alt'); }
  } else {
    via = 'pointer-event';
    await page.evaluate(([x, yy]) => {
      const el = document.querySelector('[data-testid=ruler]')!;
      const init = { clientX: x, clientY: yy, bubbles: true, altKey: true, button: 0, isPrimary: true, pointerType: 'mouse' };
      el.dispatchEvent(new PointerEvent('pointerdown', init)); el.dispatchEvent(new PointerEvent('pointerup', init));
    }, [plan.x, rb.y + rb.height / 2]);
  }
  const reached = await page.waitForFunction((f) => document.querySelector('[data-testid=playhead]')?.getAttribute('data-frame') === String(f), frame, { timeout: opts.timeout ?? 5000 }).then(() => true, () => false);
  let shown = Number(await page.getByTestId('playhead').getAttribute('data-frame'));
  // a miss of a frame or two (frames under 2 px cannot be aimed at): the editor's frame-step keys, as the owner would
  if (!reached && Math.abs(shown - frame) <= 2 && shown !== frame) {
    for (let i = 0; i < Math.abs(frame - shown); i++) await page.keyboard.press(frame > shown ? 'ArrowRight' : 'ArrowLeft');
    await page.waitForFunction((f) => document.querySelector('[data-testid=playhead]')?.getAttribute('data-frame') === String(f), frame, { timeout: 2000 }).catch(() => {});
    shown = Number(await page.getByTestId('playhead').getAttribute('data-frame'));
    if (shown === frame) return { frame, shown, pps: g.pps, x: plan.x, via };
  }
  if (!reached) throw new Error(`seekTo: asked frame ${frame}, the playhead shows ${shown} (ruler at ${g.pps} px/s, clicked x ${Math.round(plan.x - g.rulerLeft)} px from its origin, via ${via}, from frame ${now}, under the pointer: ${under})`);
  return { frame, shown, pps: g.pps, x: plan.x, via };
}
