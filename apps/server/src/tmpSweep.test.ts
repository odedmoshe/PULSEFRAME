/** The start-up sweep of <dataDir>/tmp (tmpSweep.ts): old leftovers go, open jobs' files, fresh files and the import queue's own stay. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sweepStaleTmp } from './tmpSweep.ts';
import { startServer } from './index.ts';

const DAY = 24 * 3600_000;
const old = (f: string) => { const t = new Date(Date.now() - 3 * DAY); fs.utimesSync(f, t, t); };

describe('start-up sweep of the temp folder', () => {
  it('removes old leftovers, keeps open jobs\' files, fresh files and the import queue\'s prefixes', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sweep-'));
    try {
      fs.mkdirSync(path.join(d, 'job_dead_1')); fs.writeFileSync(path.join(d, 'job_dead_1', 'mix.wav'), 'x'); old(path.join(d, 'job_dead_1'));
      fs.writeFileSync(path.join(d, 'dv_0011.mp4'), 'x'); old(path.join(d, 'dv_0011.mp4'));
      fs.mkdirSync(path.join(d, 'frames_job_open')); old(path.join(d, 'frames_job_open'));
      fs.writeFileSync(path.join(d, 'src_job_x.part'), 'x'); old(path.join(d, 'src_job_x.part'));
      fs.writeFileSync(path.join(d, 'music_new.wav'), 'x');
      const r = sweepStaleTmp(d, ['job_open']);
      expect(r.removed.sort()).toEqual(['dv_0011.mp4', 'job_dead_1']);
      expect(fs.readdirSync(d).sort()).toEqual(['frames_job_open', 'music_new.wav', 'src_job_x.part']);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
  it('the server sweeps at start-up: an export work folder a killed process left is gone after the next start', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sweep-srv-'));
    try {
      const left = path.join(d, 'tmp', 'job_killed_1');
      fs.mkdirSync(left, { recursive: true }); fs.writeFileSync(path.join(left, 'mix.wav'), Buffer.alloc(1024)); old(left);
      const s = await startServer({ port: 0, dataDir: d });
      try { expect(fs.existsSync(left)).toBe(false); } finally { await s.close(); }
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }, 60_000);
});
