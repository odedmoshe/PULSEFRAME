/** «פרסום» rendered as static markup (W3): the form is drawn from core PUBLISH_RULES, the cards and their floors, ids, rtl isolation, no secret shown. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PUBLISH_RULES, PUBLISH_TERMS, type DestinationState, type PublishIssue } from '@pulseframe/core';
import { FolderCard, YoutubeCard } from './PublishConnections.tsx';
import { PublishForm, TermRows } from './PublishForm.tsx';
import { PUBLISH_TESTIDS as TID } from './publish.testids.ts';
import { emptyForm } from './publish.logic.ts';

const form = (over = {}) => ({ ...emptyForm('סרט משפחתי'), ...over });
const draw = (dest: 'youtube' | 'folder', lang: 'he' | 'en', f = form(), issues: Record<string, PublishIssue[]> = {}) => renderToStaticMarkup(createElement(PublishForm, { lang, dest, form: f, onChange: () => undefined, issues, disabled: false }));
const ids = (html: string): string[] => [...html.matchAll(/data-testid="([^"]+)"/g)].map((m) => m[1]!);

describe('the form is drawn from PUBLISH_RULES', () => {
  it('YouTube: one field per row of the descriptor, in order, each with its fixed id; counters for title, description and tags', () => {
    const html = draw('youtube', 'he');
    for (const f of PUBLISH_RULES.youtube.fields) if (f.id !== 'publishAt') expect(ids(html), f.id).toContain(TID.field(f.id));
    expect(ids(html)).toContain(TID.field('publishAt')); // the default visibility is private, so the schedule is offered
    for (const id of ['title', 'description', 'tags']) expect(ids(html), id).toContain(TID.counter(id));
    expect(html).toContain('0 מתוך 5000 בתים'); expect(html).toContain('10 מתוך 100 תווים');
  });
  it('the folder form has only the title and the description; no counter for a description without a limit', () => {
    const html = draw('folder', 'he');
    expect(ids(html)).toContain(TID.field('title')); expect(ids(html)).toContain(TID.field('description'));
    expect(ids(html)).not.toContain(TID.field('madeForKids')); expect(ids(html)).not.toContain(TID.counter('description'));
  });
  it('made-for-kids and the synthetic-media question are unanswered until chosen: no radio is checked, and the radar\'s sentence is shown', () => {
    const html = draw('youtube', 'he');
    const kids = html.slice(html.indexOf(`data-testid="${TID.field('madeForKids')}"`));
    expect(kids.slice(0, kids.indexOf('</div>'))).not.toContain('checked');
    expect(html).toContain('לא נענה');
    expect(html).toContain(PUBLISH_TERMS['youtube.synthetic_disclosure']!.he);
    expect(draw('youtube', 'he', form({ madeForKids: false }))).toContain('data-value="no"');
  });
  it('the private default is said beside the choice until another is chosen; a schedule is not offered for another visibility', () => {
    expect(draw('youtube', 'he')).toContain('ברירת המחדל היא «פרטי»');
    const pub = draw('youtube', 'he', form({ visibility: 'public', visibilityTouched: true }));
    expect(pub).not.toContain('ברירת המחדל היא'); expect(ids(pub)).not.toContain(TID.field('publishAt')); expect(pub).toContain('תזמון אפשרי רק כשהנראות היא «פרטי»');
  });
  it('an issue is written under its own field, with its numbers, and the field points at it', () => {
    const i: PublishIssue = { code: 'title_too_long', field: 'title', numbers: { chars: 101, max: 100 }, message: '' };
    const html = draw('youtube', 'he', form({ title: 'א'.repeat(101) }), { title: [i] });
    expect(html).toContain('בכותרת 101 תווים; היעד מקבל עד 100'); expect(html).toContain('aria-invalid="true"'); expect(html).toContain('data-over="true"');
  });
  it('English twin: the same ids and the same structure', () => {
    expect(ids(draw('youtube', 'en'))).toEqual(ids(draw('youtube', 'he')));
    expect(draw('youtube', 'en')).toContain('0 of 5000 bytes');
  });
});

describe('term rows', () => {
  it('a quotation is shown in English with its translation marked, a link with rel and the day read; the unread page says so', () => {
    const he = renderToStaticMarkup(createElement(TermRows, { lang: 'he', ids: ['youtube.quota', 'youtube.api_terms_unread'], testId: TID.terms }));
    expect(he).toContain(PUBLISH_TERMS['youtube.quota']!.quote); expect(he).toContain('(תרגום)'); expect(he).toContain('rel="noopener noreferrer"'); expect(he).toContain('target="_blank"');
    expect(he).toContain('2026-11-26'); expect(he).toContain('הדף לא נקרא'); expect(he).toContain(`data-testid="${TID.terms}"`);
    expect(renderToStaticMarkup(createElement(TermRows, { lang: 'en', ids: ['youtube.quota'] }))).not.toContain('(translation)');
  });
});

const yt = (over: Partial<DestinationState> = {}): DestinationState => ({ destination: 'youtube', state: 'needs_client', clientSet: false, signedInAt: null, ...over });
const card = (lang: 'he' | 'en', owner: boolean, s: DestinationState) => renderToStaticMarkup(createElement(YoutubeCard, { lang, owner, s, onState: () => undefined }));
describe('Settings › «חיבורים»: the YouTube card', () => {
  it('the owner sees the client inputs (the secret is a password field, autocomplete off) and the guide and «מה נשלח»; nothing else', () => {
    const html = card('he', true, yt());
    expect(html).toContain(`data-testid="${TID.clientId}"`); expect(html).toContain(`data-testid="${TID.clientSecret}"`); expect(html).toContain(`data-testid="${TID.saveClient}"`);
    expect(html).toMatch(/type="password"[^>]*data-testid="publish-connect-client-secret"|data-testid="publish-connect-client-secret"[^>]*type="password"/);
    expect(html).toContain('autoComplete="off"'); expect(html).toContain('צריך פעם אחת'); expect(html).toContain('מה נשלח ל־YouTube');
    expect(html).not.toContain(`data-testid="${TID.signIn}"`); // no client yet: nothing to sign in with
    expect(html).toContain('עוד לא נשמר לקוח Google');
  });
  it('another session sees the state line and no input', () => {
    const html = card('he', false, yt({ clientSet: true }));
    expect(html).toContain('המצב מוצג כאן'); expect(html).not.toContain('<input'); expect(html).not.toContain(`data-testid="${TID.saveClient}"`);
  });
  it('a stored client offers the sign-in; once signed in the card shows the 7-day line as an ESTIMATE, «ניתוק», and the Testing rule', () => {
    const html = card('he', true, yt({ state: 'ready', clientSet: true, signedInAt: '2026-12-01T10:00:00Z', signInExpiresEstimate: '2026-12-08T10:00:00Z' }));
    expect(html).toContain(`data-testid="${TID.signIn}"`); expect(html).toContain(`data-testid="${TID.signOut}"`); expect(html).toContain(`data-testid="${TID.forgetClient}"`);
    expect(html).toContain('הערכה:'); expect(html).toContain('החיבור פעיל מאז'); expect(html).toContain('7 ימים');
  });
  it('wording: «החיבור הצליח», never «מחובר»; the English twin has the same ids', () => {
    const he = card('he', true, yt({ state: 'ready', clientSet: true, signedInAt: '2026-12-01T10:00:00Z' }));
    expect(he).not.toMatch(/מחובר[ ת<.]/);
    expect(ids(card('en', true, yt({ clientSet: true })))).toEqual(ids(card('he', true, yt({ clientSet: true }))));
  });
});
describe('Settings › «חיבורים»: the folder card', () => {
  it('shows the path in a left-to-right isolate, and the input with its save button', () => {
    const html = renderToStaticMarkup(createElement(FolderCard, { lang: 'he', s: { folder: '/home/me/Videos' }, onSettings: () => undefined }));
    expect(html).toContain('<bdi dir="ltr" class="pf-pub-path">/home/me/Videos</bdi>'); expect(html).toContain(`data-testid="${TID.folderInput}"`); expect(html).toContain(`data-testid="${TID.folderSave}"`);
    expect(renderToStaticMarkup(createElement(FolderCard, { lang: 'he', s: { folder: null }, onSettings: () => undefined }))).toContain('עוד לא הוגדרה תיקייה');
  });
});
