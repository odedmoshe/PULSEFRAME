/**
 * The AI hub's privacy line (journey audit 2026-12-02). It said «הכול רץ במחשב שלך; הסרטון לא נשלח החוצה» / "Everything runs on your
 * computer; the video is not sent out" above a panel that offers a cloud picture service (Google Gemini) and next to the assistant's
 * setup, which sends the timeline to the provider chosen there. The line must not promise what the same screen contradicts.
 */
import { describe, expect, it } from 'vitest';
import { HUB_STRINGS } from './aiHub.strings.ts';

describe('the AI hub privacy line', () => {
  it('does not claim that everything stays on the computer (the hub also offers cloud services)', () => {
    expect(HUB_STRINGS.he.privacy).not.toMatch(/הכול רץ במחשב|לא נשלח החוצה/);
    expect(HUB_STRINGS.en.privacy).not.toMatch(/Everything runs|not sent out/i);
  });
  it('says both halves in each language: local tools run here, a cloud service is named and receives only what is sent to it', () => {
    expect(HUB_STRINGS.he.privacy).toMatch(/במחשב/);
    expect(HUB_STRINGS.he.privacy).toMatch(/ענן/);
    expect(HUB_STRINGS.en.privacy).toMatch(/this computer/);
    expect(HUB_STRINGS.en.privacy).toMatch(/cloud/);
  });
  it('addresses the reader in the plural, with no singular possessive (house wording rule)', () => {
    expect(HUB_STRINGS.he.privacy).not.toMatch(/שלך|אתה/);
  });
});
