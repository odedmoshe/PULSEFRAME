import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BackupStatus } from '../api.ts';
import { BackupSettingsView } from './BackupSettings.tsx';
import { backupFailureText, BACKUP_STRINGS, formatSize } from './backupSettings.strings.ts';

const base: BackupStatus = { enabled: true, everyHours: 24, keep: 7, lastAt: 1, lastOk: true, lastError: null, nextAt: null, snapshots: 2, running: false, dir: 'E:\\PULSEFRAME-Backups', dirSource: 'settings', schedule: 'daily', lastOkAt: 1_780_000_000_000, lastBytes: 5 * 1024 ** 2, lastErrorCode: null, waiting: false };
const view = (lang: 'he' | 'en', st: BackupStatus) => renderToStaticMarkup(createElement(BackupSettingsView, { lang, st, folder: st.dir ?? '', onFolder: () => {}, keep: '7', onKeep: () => {}, busy: false, note: null, onSave: () => {}, onSchedule: () => {}, onNow: () => {} }));

describe('BackupSettingsView', () => {
  it('shows the folder, the schedule, the last good time and size, and «גיבוי עכשיו»', () => {
    const h = view('he', base);
    expect(h).toContain('E:\\PULSEFRAME-Backups');
    expect(h).toContain('גיבוי עכשיו');
    expect(h).toContain('5.0 MB');
    expect(h).toContain('כל יום');
    expect(h).not.toContain('data-testid="backup-settings-failed"');
  });
  it('a failed backup is a visible warning in words, never the raw error or a code', () => {
    const h = view('he', { ...base, lastOk: false, lastError: "ENOENT: no such file or directory, mkdir 'E:\\x'", lastErrorCode: 'folder_missing' });
    expect(h).toContain('role="alert"');
    expect(h).toContain(BACKUP_STRINGS.he.err.folder_missing);
    expect(h).not.toContain('ENOENT');
    expect(h).toContain(base.lastOkAt ? 'data-testid="backup-settings-last"' : '');
  });
  it('waiting for an export is said, and with no folder the owner is told what to do', () => {
    expect(view('he', { ...base, running: true, waiting: true })).toContain('ממתינים לסיום הייצוא');
    expect(view('en', { ...base, dir: null, dirSource: 'none', schedule: 'off', lastOkAt: null, lastBytes: null })).toContain('No folder chosen yet');
  });
  it('every failure code has Hebrew and English words, and sizes read in KB, MB, GB', () => {
    for (const code of ['folder_missing', 'no_space', 'no_permission', 'damaged', 'other'])
      for (const lang of ['he', 'en'] as const) expect(backupFailureText(lang, code).length).toBeGreaterThan(30);
    expect([formatSize(2048), formatSize(3 * 1024 ** 2), formatSize(2 * 1024 ** 3)]).toEqual(['2 KB', '3.0 MB', '2.0 GB']);
  });
});

describe('BackupSettingsView schedule choice', () => {
  it('is the design-system segmented control: the chosen option is a seg button (is-on), never a primary Button whose ink the global aria-pressed rule overrode (1.23:1 light, 1.42:1 dark)', () => {
    const h = view('en', base);
    const group = h.slice(h.indexOf('pf-seg'), h.indexOf('backup-schedule-weekly'));
    expect(group).toContain('pf-seg-btn is-on');
    expect(h).toContain('data-testid="backup-schedule-daily"');
    expect(h).not.toMatch(/pf-btn-primary[^>]*backup-schedule/);
    expect(h).not.toMatch(/backup-schedule[^>]*pf-btn-primary/);
  });
  it('prints the dates in the interface language, not the system locale (visual audit 2026-12-02: «12/2/2026, 6:12 PM» in Hebrew)', () => {
    expect(view('he', base)).toContain(new Date(base.lastOkAt!).toLocaleString('he-IL'));
    expect(view('en', base)).toContain(new Date(base.lastOkAt!).toLocaleString('en-GB'));
  });
});
