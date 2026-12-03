/**
 * The subject tools («עקבו אחרי הדמות», «מאחורי הדמות») moved to the inspector; the transport's «⋯» menu leads to them, so they are
 * reachable from the stage while the inspector shows another page or the assistant (visual audit r2 #6, 2026-12-03).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { panelTab } from './Inspector.tsx';
import { STAGE_STRINGS } from './stage.strings.ts';

describe('subject tools from the stage', () => {
  it('the inspector opens the tab that holds them: Place for a title or a drawing, Mask for a picture', () => {
    expect(panelTab('subject', 'text')).toBe('place');
    expect(panelTab('subject', 'drawn')).toBe('place');
    expect(panelTab('subject', 'video')).toBe('mask');
    expect(panelTab('subject', 'none')).toBeNull(); // the format view's row sits above the tabs
  });
  it('the «⋯» menu has the item, named in Hebrew and English, with a testid; it asks for the panel and leaves the assistant', () => {
    expect(STAGE_STRINGS.he.subjectTools).toBe('כלי הדמות בפאנל המאפיינים');
    expect(STAGE_STRINGS.en.subjectTools).toBe('Subject tools in the inspector');
    const src = readFileSync(new URL('./StageHeader.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/testId: 'transport-more-subject'/);
    expect(src).toMatch(/editor\.openPanel\('subject', null\)/);
    const insp = readFileSync(new URL('./Inspector.tsx', import.meta.url), 'utf8');
    expect(insp).toMatch(/subject: '\[data-testid=subject-row\]/);
  });
});
