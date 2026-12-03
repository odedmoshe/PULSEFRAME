import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INTERRUPTED_STRINGS, interruptedRows } from './interruptedWork.ts';

describe('a count on the «סקירה» tab for interrupted or failed-retryable work (audit polish #1)', () => {
  it('names itself in words, Hebrew first', () => {
    expect(INTERRUPTED_STRINGS.he.badge(2)).toBe('עבודה שנקטעה: 2');
    expect(INTERRUPTED_STRINGS.en.badge(2)).toBe('Interrupted work: 2');
  });
  it('the list tells the count of its rows; listeners hear changes only', () => {
    let heard = 0;
    const off = interruptedRows.subscribe(() => { heard++; });
    interruptedRows.set(3); interruptedRows.set(3); interruptedRows.set(0);
    expect(heard).toBe(2);
    off();
  });
  it('the inspector shows it on the review tab with an accessible name and a testid (Inspector.tsx, InterruptedWork.tsx)', () => {
    const insp = readFileSync(new URL('./Inspector.tsx', import.meta.url), 'utf8');
    expect(insp).toMatch(/data-testid="inspector-review-interrupted"/);
    expect(insp).toMatch(/aria-label=\{INTERRUPTED_STRINGS\[state\.lang\]\.badge\(interruptedN\)\}/);
    const list = readFileSync(new URL('./InterruptedWork.tsx', import.meta.url), 'utf8');
    expect(list).toMatch(/interruptedRows\.set\(rows\.length\)/);
  });
});
