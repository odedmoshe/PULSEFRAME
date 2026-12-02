/**
 * «עבודה שנקטעה» (P1 of the 2026-12-02 follow-up round): which rows the list shows, their words in Hebrew and English, and
 * «שוב» only where the server says the type starts again. The rows are LABELLED STAND-INS of GET /api/v1/jobs answers.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RecentJob } from '../api.ts';
import { InterruptedWorkView } from './InterruptedWork.tsx';
import { againFailedText, INTERRUPTED_STRINGS, interruptedCount, interruptedText, interruptedWork } from './interruptedWork.ts';
import { pagesFor } from './inspector.model.ts';
import { jobCanRetry } from './jobError.ts';

const INTERRUPTED = { code: 'interrupted', message: 'the server stopped…', he: 'השרת נעצר בזמן שהעבודה הזאת הייתה פתוחה, והיא לא הושלמה. אפשר להפעיל אותה שוב.', en: 'The server stopped while this job was open, and it was not finished. You can start it again.', retryable: true };
const row = (o: Partial<RecentJob>): RecentJob => ({ id: 'job_1', projectId: 'p', projectName: 'p', type: 'model-download', status: 'failed', stage: null, attempt: 1, createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:01:00Z', error: INTERRUPTED, again: true, retriedBy: null, ...o });

describe('interruptedWork', () => {
  it('keeps failed rows that were interrupted or say they can be retried, and nothing already retried, hidden, an import or not failed', () => {
    const rows = [
      row({ id: 'a' }),
      row({ id: 'b', type: 'generate.run', again: false, error: { code: 'submission_unknown', message: 'x', retryable: true } }),
      row({ id: 'c', retriedBy: 'job_9', again: false }),
      row({ id: 'd', type: 'import' }),
      row({ id: 'e', status: 'succeeded', error: null }),
      row({ id: 'f', error: { code: 'bad_input', message: 'x', retryable: false } }),
      row({ id: 'g', error: { ...INTERRUPTED, dismissed: true } }),
      row({ id: 'h' }),
    ];
    expect(interruptedWork(rows, new Set(['h'])).map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('words: the kind of work and why it stopped, in both languages', () => {
    expect(interruptedText('he', row({}))).toEqual({ what: 'הורדת קובצי מודל', why: INTERRUPTED.he });
    expect(interruptedText('en', row({}))).toEqual({ what: 'Model file download', why: INTERRUPTED.en });
    expect(interruptedText('en', row({ type: 'zzz' })).what).toBe('Job');
  });
  it('a model download that says it can be retried is now retryable in the export sheet\'s rule too', () => {
    expect(jobCanRetry({ type: 'model-download', status: 'failed', error: INTERRUPTED })).toBe(true);
    expect(jobCanRetry({ type: 'speech-model-download', status: 'failed', error: INTERRUPTED })).toBe(true);
    expect(jobCanRetry({ type: 'generate.run', status: 'failed', error: INTERRUPTED })).toBe(false);
  });
});

describe('InterruptedWorkView', () => {
  const view = (lang: 'he' | 'en', rows: RecentJob[], note: string | null = null) => renderToStaticMarkup(createElement(InterruptedWorkView, { lang, rows, busy: null, note, onAgain: () => {}, onHide: () => {} }));
  it('nothing to show renders nothing', () => { expect(view('he', [])).toBe(''); });
  it('each row in words, «שוב» only where the server starts it again, keyboard buttons with testids', () => {
    const h = view('he', [row({ id: 'a' }), row({ id: 'b', type: 'generate.run', again: false, error: { code: 'submission_unknown', message: 'x', retryable: true } })]);
    expect(h).toContain('data-testid="interrupted-work"');
    expect(h).toContain(INTERRUPTED_STRINGS.he.title);
    expect(h).toContain(INTERRUPTED.he);
    expect((h.match(/data-testid="interrupted-again"/g) ?? []).length).toBe(1);
    expect(h).toContain('<button type="button"');
    expect(h).toContain(INTERRUPTED_STRINGS.he.notAgain);
    expect(h).not.toContain('submission_unknown'); // never a code or the raw message
    expect(h).not.toContain('the server stopped');
    const e = view('en', [row({ id: 'a' })], INTERRUPTED_STRINGS.en.started);
    expect(e).toContain('>Again<');
    expect(e).toContain('role="status"');
  });
});

describe('interruptedCount: the «סקירה» page is offered while interrupted work waits (browser pass finding)', () => {
  it('notifies on change only, and a pro workspace then offers the review page', () => {
    let calls = 0;
    const off = interruptedCount.subscribe(() => { calls++; });
    interruptedCount.set(2); interruptedCount.set(2); interruptedCount.set(0);
    off();
    expect(calls).toBe(2);
    expect(pagesFor('pro', { custom: [], waiting: 0, flat: false })).not.toContain('review');
    expect(pagesFor('pro', { custom: [], waiting: 0 + 1, flat: false })).toContain('review');
  });
});

describe('againFailedText: a refused «שוב» is said in the interface language, never the server\'s English (browser pass finding)', () => {
  it('a refusal the tables do not know reads the Hebrew next step, not «capability … is not in the reviewed registry»', () => {
    const e = { code: 'capability_not_found', message: 'capability stand-in.missing is not in the reviewed registry — Call list_capabilities.' };
    const he = againFailedText('he', e);
    expect(he).not.toMatch(/registry|capability/);
    expect(he).toMatch(/[\u0590-\u05FF]/);
    expect(againFailedText('en', e)).toBe(e.message);
    expect(againFailedText('he', { code: 'disk_full', message: 'x' })).toMatch(/[\u0590-\u05FF]/);
  });
});
