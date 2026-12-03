/**
 * Arms Playwright's file-chooser interception for a page as soon as the page exists (sweep 3 round 3, 2026-12-02).
 *
 * Measured with a stand-alone script (120 fresh loads of the start hub, Hebrew, 1536×864): the editor called the hidden input's
 * click() on EVERY Enter, Space and mouse press, under transient user activation, with the input connected and enabled. Yet a
 * `page.waitForEvent('filechooser')` registered just before the key press saw no event in 7 of 120 loads, while a listener
 * registered right after the page was created saw 20 of 20. Playwright switches the interception on when the first listener is
 * added, and that switch can lose the race with the key press; the miss is the harness's, not a creator's (a real browser opens
 * its picker from that click). Call this once per page before any "choose a file" step; waitForEvent then always sees the event.
 */
import type { Page } from 'playwright';

export async function armFileChooser(page: Page): Promise<void> {
  page.on('filechooser', () => { /* keeps the interception on for the page's life; each step still waits for its own event */ });
  await page.evaluate(() => 0); // one round trip, so the interception request has reached the browser before the first step
}
