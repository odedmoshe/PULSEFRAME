/**
 * The words of a failed job's error (journey audit 2026-12-02, round 3): the i18n table by code first; when the code is not there,
 * the row's own error.he / error.en (jobs ended `interrupted` after a restart carry them); then the refusal wording of the message;
 * then the message. Retry is offered only where the job's type can be started again (POST /jobs/:id/retry: exports and imports).
 */
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@pulseframe/i18n';
import { jobErrorText, jobCanRetry } from './jobError.ts';

describe('jobErrorText', () => {
  it('a row ended interrupted: its own Hebrew and English', () => {
    const e = { code: 'interrupted', message: 'the server stopped while this job was open…', he: 'השרת נעצר בזמן שהעבודה הזאת הייתה פתוחה, והיא לא הושלמה. אפשר להפעיל אותה שוב.', en: 'The server stopped while this job was open, and it was not finished. You can start it again.', retryable: true };
    expect(jobErrorText('he', e)).toBe(e.he);
    expect(jobErrorText('en', e)).toBe(e.en);
  });
  it('a known code uses the table; an export whose browser lease was lost is worded', () => {
    expect(jobErrorText('he', { code: 'disk_full', message: 'x' })).toBe((dictionaries.he as Record<string, string>)['error.code.disk_full']);
    expect(jobErrorText('he', { code: 'lease_lost', message: 'the server restarted while a browser tab owned this export; start a new export' })).toMatch(/אפשר להתחיל שוב/);
    expect(jobErrorText('en', { code: 'lease_lost', message: 'x' })).toMatch(/start it again/i);
  });
  it('else the refusal wording of the message, else the message', () => {
    expect(jobErrorText('he', { code: 'export_failed', message: 'render page failed: page.evaluate: Target closed' })).toMatch(/הדפדפן הפנימי/);
    expect(jobErrorText('en', { code: 'zzz', message: 'something odd' })).toBe('something odd');
  });
  it('retry is offered for exports, imports and model downloads that say they can be retried', () => {
    expect(jobCanRetry({ type: 'export', status: 'failed', error: { code: 'interrupted', retryable: true } })).toBe(true);
    expect(jobCanRetry({ type: 'import', status: 'failed', error: { code: 'x', retryable: true } })).toBe(true);
    // updated 2026-12-02 (follow-up round P1, a stale expectation, not a loosened check): the retry route now starts model downloads again
    expect(jobCanRetry({ type: 'model-download', status: 'failed', error: { code: 'interrupted', retryable: true } })).toBe(true);
    expect(jobCanRetry({ type: 'generate.run', status: 'failed', error: { code: 'interrupted', retryable: true } })).toBe(false);
    expect(jobCanRetry({ type: 'export', status: 'failed', error: { code: 'x', retryable: false } })).toBe(false);
  });
});
