/** The pure parts of «פרסום» (W3): the form to the meta, counters, issues and warnings in words, the job event read, failure lines, roving keys. */
import { describe, expect, it } from 'vitest';
import { PUBLISH_ISSUE_CODES, PUBLISH_RULES, PUBLISH_WARNING_CODES, validatePublish } from '@pulseframe/core';
import { applyPlanMeta, byteCount, charCount, counterLine, emptyForm, failureLine, fileIssues, formToMeta, issueLine, issuesByField, localToIso, orderWarnings, parseTags, px, pxMaybe, readPublishEvent, rovingNext, safeHref, stageLine, tagChars, termViews, warningLine } from './publish.logic.ts';

describe('the form and the meta it sends', () => {
  it('yes/no questions start unanswered and stay out of the meta until answered; the visibility is sent only once chosen', () => {
    const f = emptyForm('סרט');
    expect(f.madeForKids).toBeNull(); expect(f.syntheticMedia).toBeNull();
    expect(formToMeta(f)).toEqual({ title: 'סרט' });
    expect(formToMeta({ ...f, madeForKids: false, visibility: 'public', visibilityTouched: true })).toEqual({ title: 'סרט', visibility: 'public', madeForKids: false });
  });
  it('the schedule is sent only with the visibility private, as ISO with a zone', () => {
    const f = { ...emptyForm('x'), publishAtLocal: '2026-12-24T18:00' };
    expect(formToMeta(f).publishAt).toBe(new Date('2026-12-24T18:00').toISOString());
    expect(formToMeta({ ...f, visibility: 'public', visibilityTouched: true }).publishAt).toBeUndefined();
    expect(localToIso('')).toBeUndefined(); expect(localToIso('not a date')).toBeUndefined();
  });
  it('tags split at commas and new lines; empty ones go; the plan fills what is given and leaves the rest', () => {
    expect(parseTags(' a, b ,,\nc،d ')).toEqual(['a', 'b', 'c', 'd']);
    expect(applyPlanMeta(emptyForm('old'), { title: 'new', description: 'credits', tags: ['x', 'y'] })).toMatchObject({ title: 'new', description: 'credits', tagsText: 'x, y' });
    expect(applyPlanMeta(emptyForm('old'), {}).title).toBe('old');
  });
});

describe('counters count what the destination counts', () => {
  it('characters are code points, bytes are UTF-8', () => {
    expect(charCount('a😀ב')).toBe(3); expect(byteCount('אב')).toBe(4); expect(tagChars(['אב', 'c'])).toBe(3);
  });
  it('a counter line carries the number and the destination\'s maximum, and is `over` only past it', () => {
    expect(counterLine('he', 'chars', 41, 100)).toEqual({ text: '41 מתוך 100 תווים', over: false });
    expect(counterLine('en', 'bytes', 5001, 5000)).toEqual({ text: '5001 of 5000 bytes', over: true });
    expect(counterLine('he', 'chars', 5, null).over).toBe(false);
  });
  it('the form agrees with core: a 101-character title and a 5001-byte description are issues, with these numbers', () => {
    const r = validatePublish('youtube', { title: 'א'.repeat(101), description: 'א'.repeat(2501), madeForKids: true }, null, null, 0);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['description_too_long', 'title_too_long']);
    expect(issueLine('he', r.issues.find((i) => i.code === 'title_too_long')!)).toBe('בכותרת 101 תווים; היעד מקבל עד 100. קצרו אותה');
    expect(issueLine('en', r.issues.find((i) => i.code === 'description_too_long')!)).toContain('5002 bytes');
  });
});

describe('issues and warnings in words', () => {
  it('every issue and warning code has a line in both languages, and nothing is left with a hole', () => {
    for (const c of PUBLISH_ISSUE_CODES) for (const lang of ['he', 'en'] as const) { const s = pxMaybe(lang, `publish.issue.${c}`, { chars: 1, max: 2, bytes: 3, px: 4, min: 5 }); expect(s, `${lang} ${c}`).toBeTruthy(); expect(s).not.toMatch(/\{\w+\}/); }
    for (const c of PUBLISH_WARNING_CODES) for (const lang of ['he', 'en'] as const) { const s = pxMaybe(lang, `publish.warn.${c}`, { status: 403 }); expect(s, `${lang} ${c}`).toBeTruthy(); expect(s).not.toMatch(/\{\w+\}/); }
  });
  it('an unknown code falls back to the contract\'s own English sentence', () => {
    expect(issueLine('he', { code: 'x' as never, numbers: {}, message: 'fact' })).toBe('fact');
    expect(warningLine('en', { code: 'x' as never, message: 'said' })).toBe('said');
  });
  it('issues group by field; publish_outward comes first and the default-private line is left to the visibility choice', () => {
    const r = validatePublish('youtube', { title: '' }, { format: 'webm', mimeType: 'video/webm', bytes: 1 }, null, 0);
    const g = issuesByField(r.issues);
    expect(Object.keys(g).sort()).toEqual(['file', 'madeForKids', 'title']);
    expect(fileIssues(r.issues).map((i) => i.code)).toEqual(['format_not_accepted']);
    const ws = orderWarnings([...r.warnings].reverse());
    expect(ws[0]!.code).toBe('publish_outward');
    expect(ws.some((w) => w.code === 'visibility_default_private')).toBe(false);
    expect(r.warnings.some((w) => w.code === 'visibility_default_private')).toBe(true);
  });
});

describe('terms', () => {
  it('YouTube\'s rows come with their link and day; the summary and the unread page are marked as such', () => {
    const rows = termViews('he', PUBLISH_RULES.youtube.terms);
    expect(rows.length).toBe(PUBLISH_RULES.youtube.terms.length);
    expect(rows.find((r) => r.id === 'youtube.synthetic_disclosure')!.summary).toBe(true);
    expect(rows.find((r) => r.id === 'youtube.api_terms_unread')!.notRead).toBe(true);
    expect(rows.find((r) => r.id === 'youtube.quota')!.readOn).toBe('2026-11-26');
    expect(termViews('he', PUBLISH_RULES.folder.terms)).toEqual([]);
  });
  it('a link is built only from an http(s) address', () => {
    expect(safeHref('https://support.google.com/youtube/answer/72431')).toContain('https://');
    expect(safeHref('javascript:alert(1)')).toBeNull(); expect(safeHref('not a url')).toBeNull();
  });
});

describe('the job event', () => {
  it('reads the stage from a name, the stage JSON as a string or an object; nothing is guessed from other text', () => {
    expect(readPublishEvent({ status: 'running', stage: 'uploading' }).progress).toEqual({ stage: 'uploading', bytes: 0, total: null, remoteId: null });
    expect(readPublishEvent({ status: 'running', stage: JSON.stringify({ stage: 'uploading', bytes: 50, total: 200, remoteId: null }) }).progress).toMatchObject({ bytes: 50, total: 200 });
    expect(readPublishEvent({ status: 'running', stage: { stage: 'copying', bytes: 1, total: 2, remoteId: null } }).progress?.stage).toBe('copying');
    expect(readPublishEvent({ status: 'running', stage: 'some other words' }).progress).toBeNull();
    expect(readPublishEvent({ status: 'queued' }).phase).toBe('waiting');
  });
  it('a finished job gives the result; a failed one gives its row; a canceled one says so', () => {
    const ok = readPublishEvent({ status: 'succeeded', output: { destination: 'youtube', remoteId: 'abc', url: 'https://youtu.be/abc', visibility: 'private', publishAt: null, thumbnail: 'none', warnings: [] } });
    expect(ok.phase).toBe('done'); expect(ok.result?.destination).toBe('youtube');
    const bad = readPublishEvent({ status: 'failed', error: { code: 'destination_quota', message: 'm', hint: 'h' } });
    expect(bad.phase).toBe('failed'); expect(bad.error).toMatchObject({ code: 'destination_quota', hint: 'h' });
    expect(readPublishEvent({ status: 'canceled' }).phase).toBe('canceled');
    expect(readPublishEvent({ status: 'succeeded', output: { nothing: 1 } }).result).toBeNull();
  });
  it('the stage line shows a percent only when the total is known', () => {
    expect(stageLine('he', { stage: 'uploading', bytes: 50, total: 200, remoteId: null })).toEqual({ text: 'מעלים… 25%', pct: 25 });
    expect(stageLine('en', { stage: 'uploading', bytes: 50, total: null, remoteId: null }).pct).toBeNull();
    expect(stageLine('he', null).text).toBe(px('he', 'publish.progress.waiting'));
  });
  it('a failure line is the table\'s Hebrew with its next step; a number the row does not carry is dropped, the server\'s sentence kept', () => {
    expect(failureLine('he', { code: 'destination_quota', message: 'q' })).toEqual({ text: px('he', 'publish.fail.destination_quota'), detail: null });
    const r = failureLine('he', { code: 'destination_rejected', message: 'YouTube refused the upload (status 400: x)' });
    expect(r.text).not.toMatch(/\{/); expect(r.detail).toContain('status 400');
    expect(failureLine('he', { code: 'destination_rejected', message: 'm', details: { status: 400 } }).text).toContain('400');
    expect(failureLine('en', { code: 'brand_new', message: 'raw' })).toEqual({ text: px('en', 'publish.fail.unknown'), detail: 'raw' });
  });
  it('a row without details.status (or seconds, id, name) still reads as a whole Hebrew sentence: the fact\'s part is left out, no empty brackets', () => {
    const r = failureLine('he', { code: 'destination_rejected', message: 'YouTube refused the upload (status 0: the answer carried no upload session address)' });
    expect(r.text).toBe('YouTube דחתה את ההעלאה. קראו את הסיבה, תקנו ופרסמו שוב');
    expect(r.detail).toContain('no upload session address');
    expect(failureLine('he', { code: 'destination_rejected', message: 'm', details: { status: 0 } }).text).not.toMatch(/קוד|\(\)/);
    expect(failureLine('he', { code: 'destination_rejected', message: 'm', details: { status: 403 } }).text).toBe('YouTube דחתה את ההעלאה (קוד 403). קראו את הסיבה, תקנו ופרסמו שוב');
    expect(failureLine('he', { code: 'upload_stalled', message: 'm' })).toEqual({ text: 'ההעלאה נתקעה: לא עברו בתים. נסו שוב; ההעלאה ממשיכה מהמקום שנעצרה', detail: null });
    expect(failureLine('he', { code: 'upload_stalled', message: 'm', details: { seconds: 300 } }).text).toContain('במשך 300 שניות');
    expect(failureLine('he', { code: 'publish_unverified', message: 'm', details: { remoteId: 'abc123' } }).text).toContain('הסרטון abc123 עם');
    expect(failureLine('he', { code: 'publish_unverified', message: 'm' }).text).toContain('את הסרטון עם');
    expect(failureLine('he', { code: 'copy_mismatch', message: 'm' }).text).toMatch(/^ההעתק לא זהה/);
    for (const t of ['destination_rejected', 'upload_stalled', 'publish_unverified', 'copy_mismatch'].map((code) => failureLine('he', { code, message: 'm' }).text)) expect(t).not.toMatch(/[[\]{}]|\(\)|\s\./);
  });
});

describe('chips move by arrow keys (roving tabindex)', () => {
  it('follows the reading order of the page and wraps', () => {
    expect(rovingNext(2, 0, 'ArrowLeft', true)).toBe(1); expect(rovingNext(2, 0, 'ArrowRight', true)).toBe(1);
    expect(rovingNext(3, 0, 'ArrowRight', false)).toBe(1); expect(rovingNext(3, 0, 'ArrowLeft', false)).toBe(2);
    expect(rovingNext(3, 1, 'Home', false)).toBe(0); expect(rovingNext(3, 1, 'End', false)).toBe(2);
    expect(rovingNext(3, 1, 'a', false)).toBeNull(); expect(rovingNext(0, 0, 'ArrowRight', false)).toBeNull();
  });
});
