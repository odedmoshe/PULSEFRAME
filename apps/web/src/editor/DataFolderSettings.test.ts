/**
 * The data folder row of Settings › storage (P2 of the 2026-12-02 follow-up round). Reports are LABELLED STAND-INS of
 * GET /api/v1/storage/data-folder answers; the laptop row is the owner's layout (data folder on NTFS D:).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataFolderReport } from '../api.ts';
import { DataFolderView } from './DataFolderSettings.tsx';
import { DATA_FOLDER_STRINGS } from './dataFolder.strings.ts';

const laptop: DataFolderReport = {
  path: 'D:\\PULSEFRAME-Tools\\app\\.data', freeBytes: 120 * 1024 ** 3, volume: { how: 'windows-driveinfo', fileSystem: 'NTFS', verdict: 'ok' },
  tmp: { bytes: 3 * 1024 ** 3 }, exports: { files: 12, bytes: 8 * 1024 ** 3 },
  plan: { olderThanDays: 30, tmpMinAgeMs: 6 * 3600_000, tmp: { names: ['job_a_1'], bytes: 2 * 1024 ** 3 }, exports: { names: ['job_b.mp4', 'job_c.mp4'], bytes: 5 * 1024 ** 3 } },
};
const view = (lang: 'he' | 'en', r: DataFolderReport, o: Partial<{ tmp: boolean; exports: boolean; done: string | null }> = {}) => renderToStaticMarkup(createElement(DataFolderView, {
  lang, r, age: 30, onAge: () => {}, tmp: o.tmp ?? true, onTmp: () => {}, exports: o.exports ?? true, onExports: () => {}, busy: false, done: o.done ?? null, onClean: () => {},
}));

describe('DataFolderView', () => {
  it('the laptop row: path, free space, temp and export sizes, the plan in words before the clean, no warning on NTFS', () => {
    const h = view('he', laptop);
    expect(h).toContain('data-testid="data-folder"');
    expect(h).toContain('D:\\PULSEFRAME-Tools\\app\\.data');
    expect(h).toContain('120.0 GB');
    expect(h).toContain('3.0 GB');
    expect(h).toContain('8.0 GB');
    expect(h).toContain(DATA_FOLDER_STRINGS.he.plan(3, 7 * 1024 ** 3));
    expect(h).toContain(DATA_FOLDER_STRINGS.he.fsKind('NTFS'));
    expect(h).not.toContain('data-testid="data-folder-warning"');
    expect(h).toContain('data-testid="data-folder-clean"');
  });
  it('the plan follows the choice: only exports, nothing, and the clean button is off with nothing to clean', () => {
    expect(view('en', laptop, { tmp: false })).toContain(DATA_FOLDER_STRINGS.en.plan(2, 5 * 1024 ** 3));
    const none = view('en', laptop, { tmp: false, exports: false });
    expect(none).toContain(DATA_FOLDER_STRINGS.en.plan(0, 0));
    expect(none).toMatch(/data-testid="data-folder-clean"[^>]*disabled|disabled[^>]*data-testid="data-folder-clean"/);
  });
  it('an exFAT data folder and a network folder are warned about in words; an unknown file system says it cannot tell', () => {
    const ex = view('he', { ...laptop, path: 'E:\\data', volume: { how: 'windows-driveinfo', fileSystem: 'exFAT', verdict: 'warn', reason: 'no_journal' } });
    expect(ex).toContain('data-testid="data-folder-warning"');
    expect(ex).toContain('role="alert"');
    expect(ex).toContain(DATA_FOLDER_STRINGS.he.warn.no_journal);
    expect(view('en', { ...laptop, volume: { how: 'unc', fileSystem: null, verdict: 'warn', reason: 'network' } })).toContain(DATA_FOLDER_STRINGS.en.warn.network);
    expect(view('en', { ...laptop, volume: { how: 'none', fileSystem: null, verdict: 'unknown' } })).toContain(DATA_FOLDER_STRINGS.en.fsUnknown);
  });
  it('after the clean: what was freed, as a status', () => {
    const h = view('he', laptop, { done: DATA_FOLDER_STRINGS.he.done(7 * 1024 ** 3, 127 * 1024 ** 3) });
    expect(h).toContain('role="status"');
    expect(h).toContain('7.0 GB');
  });
});
