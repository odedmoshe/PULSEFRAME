import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BackupScheduler, BackupSettingsFile, effectiveBackup, listSnapshots } from './backup.ts';
import { startServer } from './index.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('backup folder, schedule and keep-last chosen in Settings', () => {
  it('the owner chooses a folder; daily is the default; it runs, shows time and size, survives a restart, is never in the backup, and an agent cannot change it by a read-only credential', async () => {
    const src = tmp('pf-bks-src-'), dest = path.join(tmp('pf-bks-dest-'), 'E-drive');
    const a = await startServer({ port: 0, dataDir: src, backupDir: null });
    const agent = { authorization: `Bearer ${a.auth.tokens.observer}`, connection: 'close' };
    const owner = { origin: a.url, connection: 'close', 'content-type': 'application/json', cookie: (await fetch(`${a.url}/api/v1/session`, { headers: { origin: a.url, 'x-pf-owner-key': a.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]! };
    const put = (h: Record<string, string>, b: unknown) => fetch(`${a.url}/api/v1/backup/settings`, { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify(b) });
    try {
      expect(await (await fetch(`${a.url}/api/v1/backup`, { headers: agent })).json()).toMatchObject({ enabled: false, dir: null, schedule: 'daily', keep: 7 });
      expect((await put(agent, { dir: dest })).status).toBe(403);
      expect((await put({}, { dir: dest })).status).toBe(401);
      expect((await put(owner, { dir: 'relative/folder' })).status).toBe(400);
      expect((await put(owner, { dir: path.join(src, 'inside') })).status).toBe(400); // outside the data folder
      const r = await put(owner, { dir: dest });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ enabled: true, dir: path.resolve(dest), dirSource: 'settings', schedule: 'daily', everyHours: 24, keep: 7 });
      let st: any = a.backup.status();
      for (let i = 0; i < 100 && !(st.lastOkAt && !st.running); i++) { await sleep(100); st = a.backup.status(); }
      expect(st).toMatchObject({ lastOk: true, lastErrorCode: null, snapshots: 1 });
      expect(st.lastBytes).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(dest, 'backup.json'))).toBe(false); // the folder choice is machine state, never in a backup
      expect(await (await put(owner, { schedule: 'weekly', keep: 3 })).json()).toMatchObject({ schedule: 'weekly', everyHours: 168, keep: 3 });
      expect(await (await put(owner, { schedule: 'off' })).json()).toMatchObject({ enabled: false, schedule: 'off', dir: path.resolve(dest) });
      // a failed run is told in a code, with the last good time kept
      await put(owner, { schedule: 'daily' });
      fs.rmSync(dest, { recursive: true, force: true }); fs.writeFileSync(dest, 'a file where the folder should be');
      const failed = await fetch(`${a.url}/api/v1/backup`, { method: 'POST', headers: owner });
      expect(failed.status).toBe(500);
      expect(await failed.json()).toMatchObject({ lastOk: false, lastErrorCode: 'folder_missing', lastOkAt: st.lastOkAt });
    } finally { await a.close(); }
    fs.rmSync(dest, { force: true });
    // after a restart the choice and the last good time are still there
    const b = await startServer({ port: 0, dataDir: src, backupDir: null });
    try { expect(b.backup.status()).toMatchObject({ dir: path.resolve(dest), schedule: 'daily', keep: 3, lastOk: false }); expect(b.backup.status().lastOkAt).not.toBeNull(); } finally { await b.close(); }
  });

  it('a backup waits while an export runs, then runs; and the settings file falls back to the environment', async () => {
    const src = tmp('pf-bkw-src-'), dest = tmp('pf-bkw-dest-');
    const a = await startServer({ port: 0, dataDir: src, backupDir: null });
    await a.close();
    let busy = true;
    const s = new BackupScheduler(src, dest, 24, 2, () => {}, { settings: new BackupSettingsFile(src), cfg: { backupDir: dest, backupEveryHours: 24, backupKeep: 2 }, isBusy: () => busy, pollMs: 20 });
    const run = s.runNow();
    await sleep(150);
    expect(s.status()).toMatchObject({ waiting: true, running: true });
    expect(listSnapshots(dest)).toEqual([]); // nothing written while the export runs
    busy = false;
    await run;
    expect(listSnapshots(dest).length).toBe(1);
    expect(s.status()).toMatchObject({ waiting: false, lastOk: true });
    expect(effectiveBackup({}, { backupDir: dest, backupEveryHours: 24, backupKeep: 7 })).toMatchObject({ dir: dest, schedule: 'daily', dirSource: 'env' });
    expect(effectiveBackup({ dir: null }, { backupDir: dest, backupEveryHours: 24, backupKeep: 7 })).toMatchObject({ dir: null });
  });
});
