/**
 * Wave 8 skills, verify C9: `<dataDir>/skills.json` (the saved skills «מיומנויות») and every unreadable store the server set aside
 * (`skills.unreadable-<n>.json`) ARE backed up, copied every time (a rewrite of the same length reaches the next backup), and a skill
 * file deleted at the source is removed from the destination. Before step 3f the backup copied neither.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { SKILLS_FILE, skillsUnreadableFile } from '@pulseframe/core';
import { backupDataDir, NEVER_BACKED_UP } from './backup.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };
function dataDir(): string {
  const d = tmp('pf-bk-skills-');
  const db = new Database(path.join(d, 'pulseframe.sqlite'));
  db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY)');
  db.close();
  return d;
}

describe('backup step 3f: the saved skills (C9)', () => {
  it('copies skills.json and a set-aside unreadable store every time, 0600, and drops copies whose source is gone', async () => {
    const src = dataDir(), dest = path.join(tmp('pf-bk-skills-dest-'), 'copy');
    expect(SKILLS_FILE).toBe('skills.json');
    expect(NEVER_BACKED_UP as readonly string[]).not.toContain(SKILLS_FILE);
    const file = path.join(src, SKILLS_FILE), aside = path.join(src, skillsUnreadableFile(1));
    fs.writeFileSync(file, JSON.stringify({ version: 1, skills: [{ id: 'skl_aaaaaaaa' }] }), { mode: 0o600 });
    fs.writeFileSync(aside, '{"version":1,"skil');
    await backupDataDir(src, dest);
    expect(fs.readFileSync(path.join(dest, SKILLS_FILE), 'utf8')).toBe(fs.readFileSync(file, 'utf8'));
    expect(fs.readFileSync(path.join(dest, skillsUnreadableFile(1)), 'utf8')).toBe('{"version":1,"skil');
    if (process.platform !== 'win32') expect(fs.statSync(path.join(dest, SKILLS_FILE)).mode & 0o777).toBe(0o600);
    const next = JSON.stringify({ version: 1, skills: [{ id: 'skl_bbbbbbbb' }] });
    expect(next.length).toBe(fs.statSync(file).size);
    fs.writeFileSync(file, next);
    fs.rmSync(aside);
    await backupDataDir(src, dest);
    expect(fs.readFileSync(path.join(dest, SKILLS_FILE), 'utf8')).toBe(next);
    expect(fs.existsSync(path.join(dest, skillsUnreadableFile(1)))).toBe(false);
    fs.rmSync(file);
    await backupDataDir(src, dest);
    expect(fs.existsSync(path.join(dest, SKILLS_FILE))).toBe(false);
    expect(fs.readdirSync(dest).filter((n) => n.endsWith('.part'))).toEqual([]);
  });
});
