/**
 * Refusals a creator meets on the first transition (journey audit 2026-12-02): two clips placed whole, one after the other, and a
 * transition dropped on the cut. The Hebrew refusal said what was missing but not what to do (house rule: every refusal pairs the
 * reason with the next step; the server's English hint never reaches the error bar).
 */
import { describe, expect, it } from 'vitest';
import { translateRefusal } from './refusals.ts';

describe('transition refusals carry the next step', () => {
  it('no source after the previous clip: says to shorten the end of the previous clip by the missing frames, or to pick a shorter transition', () => {
    const he = translateRefusal('he', 'the previous clip has only 0 unused source frames after its end; the transition needs 15')!;
    expect(he).toMatch(/נשארו רק 0 פריימים/);
    expect(he).toMatch(/קצרו את סוף הקליף הקודם ב־15 פריימים לפחות/);
    expect(he).toMatch(/מעבר קצר יותר/);
    const some = translateRefusal('he', 'the previous clip has only 6 unused source frames after its end; the transition needs 15')!;
    expect(some).toMatch(/ב־9 פריימים לפחות/);
  });
  it('the same with a velocity ramp', () => {
    const he = translateRefusal('he', 'the previous clip has only 4 unused source frames after its end; the transition at velocity ×2 needs 30')!;
    expect(he).toMatch(/קצרו את סוף הקליף הקודם ב־26 פריימים לפחות, או בחרו מהירות נמוכה יותר או מעבר קצר יותר/);
  });
});

describe('a render page that died under an export (journey audit round 2)', () => {
  const raw = 'render page failed: page.evaluate: Target page, context or browser has been closed';
  it('is worded in Hebrew and English with the next step, never shown raw', () => {
    const he = translateRefusal('he', raw)!;
    expect(he).toMatch(/הדפדפן הפנימי/);
    expect(he).toMatch(/נסו שוב/);
    expect(he).not.toMatch(/page\.evaluate|Target page/);
    const en = translateRefusal('en', raw)!;
    expect(en).toMatch(/try again/i);
    expect(en).not.toMatch(/page\.evaluate|Target page/);
    // with page errors appended, as RenderHost writes them
    expect(translateRefusal('he', `${raw} | page errors: TypeError: x`)).toBe(he);
  });
});

describe('English refusals a creator meets carry a next step (journey audit round 2)', () => {
  const cases: [string, RegExp][] = [
    ['range overlaps clip clp_1 on track trk_video', /free place|another track/],
    ['track trk_video is locked', /Unlock/],
    ['closing the gap would put clip clp_1 over clip clp_2 on track trk_audio', /Shift\+Delete/],
    ['closing the gap would place clip clp_1 before 0', /Shift\+Delete/],
    ['the previous clip has only 0 unused source frames after its end; the transition needs 15', /shorten the end of the previous clip by at least 15 frames/],
    ['the previous clip has only 4 unused source frames after its end; the transition at velocity ×2 needs 30', /at least 26 frames.*lower speed/],
    ['trim would leave an empty clip', /Trim less/],
    ['not enough source material after the clip end', /source file/],
    ['remove the transition at this clip first', /Remove the transition/],
    ['there is already a marker on this frame', /another frame/],
    ['fades must be non-negative and fit inside the clip', /shorter/],
    ['the file could not be read as video, sound or a picture', /another file|export it again/],
  ];
  for (const [raw, next] of cases) it(raw, () => {
    const en = translateRefusal('en', raw);
    expect(en, raw).toBeDefined();
    expect(en!).toMatch(next);
    expect(en!).not.toMatch(/clp_|trk_|delete_clip|trackId/);
  });
});

describe('the Hebrew overlap refusal carries its next step (journey audit round 3: a nudge into the next clip)', () => {
  it('says where to put it instead', () => {
    const he = translateRefusal('he', 'range overlaps clip clp_1 on track trk_video')!;
    expect(he).toMatch(/^הטווח תפוס על ידי קליפ אחר באותה רצועה/);
    expect(he).toMatch(/מקום פנוי|רצועה אחרת/);
  });
});

describe('retime_transcript_phrase refusals are worded in both languages with the next step', () => {
  it('Hebrew and English', () => {
    for (const side of ['before', 'after']) {
      expect(translateRefusal('he', `the phrase would overlap the phrase ${side} it`)).toMatch(/אפשר/);
      expect(translateRefusal('en', `the phrase would overlap the phrase ${side} it`)).toMatch(/first\.$/);
    }
    expect(translateRefusal('he', 'the phrase would reach outside the file')).toMatch(/אפשר/);
  });
});
