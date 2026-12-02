/**
 * Windows readiness of backups (whole-system audit 2026-12-02): the destination test is case-insensitive with Windows paths
 * (path.win32 injected; nothing here runs on Windows), and the settings file is still written when the rename over it is
 * refused (a scanner holds backup.json open: EPERM every time, fsMove.ts copies into place).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { BackupSettingsFile, destInsideData } from './backup.ts';
import { moveIo } from './fsMove.ts';

const realSleep = moveIo.sleep;
moveIo.sleep = () => {}; // no real waits between the injected refusals
afterAll(() => { moveIo.sleep = realSleep; });

const realRename = fs.renameSync;
afterEach(() => { (fs as { renameSync: typeof fs.renameSync }).renameSync = realRename; });

describe('backup on Windows paths', () => {
  it('a destination inside the data folder is caught whatever its letter case and slashes', () => {
    const w = path.win32;
    expect(destInsideData('D:\\PULSEFRAME-Tools\\app\\.data', 'd:\\pulseframe-tools\\APP\\.DATA\\backups', w)).toBe(true);
    expect(destInsideData('D:\\PULSEFRAME-Tools\\app\\.data', 'D:/PULSEFRAME-Tools/app/.data', w)).toBe(true);
    expect(destInsideData('D:\\PULSEFRAME-Tools\\app\\.data', 'E:\\PULSEFRAME-Backups', w)).toBe(false);
    expect(destInsideData('D:\\PULSEFRAME-Tools\\app\\.data', 'D:\\PULSEFRAME-Tools\\app\\.data-backups', w)).toBe(false);
    expect(destInsideData('D:\\app\\.data', 'D:\\app\\.data\\..foo', w)).toBe(true);
    expect(destInsideData('/srv/data', '/srv/data/b', path.posix)).toBe(true);
    expect(destInsideData('/srv/data', '/srv/Data/b', path.posix)).toBe(false);
  });
  it('backup.json is written although the rename over it is refused every time', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-bkwin-'));
    try {
      const f = new BackupSettingsFile(d);
      f.write({ dir: 'E:\\PULSEFRAME-Backups', schedule: 'daily' });
      (fs as { renameSync: typeof fs.renameSync }).renameSync = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
      f.write({ dir: 'E:\\PULSEFRAME-Backups', schedule: 'weekly' });
      (fs as { renameSync: typeof fs.renameSync }).renameSync = realRename;
      expect(f.read().schedule).toBe('weekly');
      expect(fs.readdirSync(d).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});
