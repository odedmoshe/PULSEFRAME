/**
 * Accessibility states of «מאחורי הדמות» (wave 8 behind; W3 owns this file after the pre-pass): the Place tab block of a title (on and
 * off, the no-subject line), the Mask tab block of a picture, and the drawing mode «סמנו את הדמות» on the monitor with three points
 * placed by keyboard (its live region, Done and Cancel reachable, dir=ltr geometry inside an rtl page). a11y-audit.ts runs each
 * scenario in the dark and the light pass, as it does the stabilisation ones. Pre-pass: no scenarios (nothing is shown until built).
 */
import type { Page } from 'playwright';

export interface BehindA11yCtx { page: Page; lang: 'he' | 'en'; pid: string }
export interface BehindA11yScenario {
  id: string;
  prepare(ctx: BehindA11yCtx): Promise<{ shown: boolean; modal: boolean; detail?: Record<string, unknown> }>;
  leave?(ctx: BehindA11yCtx): Promise<void>;
}
export const behindA11yScenarios: BehindA11yScenario[] = [];
