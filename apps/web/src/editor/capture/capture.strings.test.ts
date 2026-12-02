/** «הקלטה» layout strings (lead seed; W3 owns and extends): both languages have the same keys; nothing calls a take good or in sync; no gendered Hebrew imperative. */
import { describe, expect, it } from 'vitest';
import { captureStrings, type CaptureStrings } from './capture.strings.ts';

const flat = (S: CaptureStrings): string[] => Object.values(S).flatMap((v) => (typeof v === 'string' ? [v] : typeof v === 'function' ? [String((v as (n: number) => string)(30))] : Object.values(v as Record<string, string>)));
const shape = (S: CaptureStrings) => Object.fromEntries(Object.entries(S).map(([k, v]) => [k, typeof v === 'object' ? Object.keys(v).sort() : typeof v]));
describe('capture strings (seed)', () => {
  it('he and en have the same keys', () => { expect(shape(captureStrings('en'))).toEqual(shape(captureStrings('he'))); });
  it('nothing is called good, perfect or in sync; the Hebrew never says «השהיה» (pause is cut) or a gendered imperative', () => {
    for (const s of flat(captureStrings('he'))) { expect(s).not.toMatch(/מסונכרן|מושלם|השהיה/); expect(s).not.toMatch(/\bבחר\b|\bלחץ\b|\bהקלט\b/); }
    for (const s of flat(captureStrings('en'))) expect(s).not.toMatch(/\bin sync\b|\bperfect\b|\bpause\b/i);
  });
  it('the menu item is the decided Hebrew', () => { expect(captureStrings('he').menuItem).toBe('הקלטה…'); });
});
