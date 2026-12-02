/**
 * Every job type has a declared start-up recovery (jobRecovery.ts), and the generic pass ends rows no recovery owns
 * (whole-system audit 2026-12-02, round 2).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JOB_RECOVERY } from './jobRecovery.ts';
import { startServer } from './index.ts';

const SRC = path.dirname(fileURLToPath(import.meta.url));
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' || e.name === 'testdata' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [path.join(d, e.name)] : []));

/** The job types the server source creates: string literals and constants (resolved from core and the server's own consts). */
function createdTypes(): Set<string> {
  const files = walk(SRC);
  const coreDir = path.resolve(SRC, '../../../packages/core/src');
  const consts = new Map<string, string>();
  for (const f of [...files, ...walk(coreDir)]) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\b([A-Z][A-Z0-9_]*)\s*=\s*'([a-z][a-z0-9_.-]*)'/g)) if (!consts.has(m[1]!)) consts.set(m[1]!, m[2]!);
  // speech.ts declares several on one line: const DOWNLOAD = '…', TRANSCRIBE = '…', NARRATE = '…'
  const types = new Set<string>();
  for (const f of files) {
    if (f.endsWith(`${path.sep}store.ts`)) continue; // the definition itself
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/createJob\([^,]+,\s*([^,]+?)\s*,/g)) {
      const arg = m[1]!.trim();
      const lit = /^'([^']+)'$/.exec(arg);
      if (lit) { types.add(lit[1]!); continue; }
      const v = consts.get(arg);
      if (!v) throw new Error(`${path.relative(SRC, f)}: createJob with a type this guard cannot resolve (${arg}); use a string literal or a constant`);
      types.add(v);
    }
  }
  return types;
}

describe('job recovery after a restart', () => {
  it('every job type the server creates declares what a restart does to it', () => {
    const types = createdTypes();
    expect(types.size).toBeGreaterThan(20);
    const missing = [...types].filter((t) => !JOB_RECOVERY[t]).sort();
    expect(missing, 'add these job types to JOB_RECOVERY (jobRecovery.ts) with their recovery').toEqual([]);
    const stale = Object.keys(JOB_RECOVERY).filter((t) => !types.has(t)).sort();
    expect(stale, 'JOB_RECOVERY names types nothing creates any more').toEqual([]);
  });
  it('a running row of a type no recovery owns (a capability model download, an unknown type) ends failed interrupted; cancel-requested ends canceled', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-jobrec-'));
    try {
      let s = await startServer({ port: 0, dataDir: dir });
      const pid = s.store.createProject({ name: 'restart' }).doc.id;
      const dl = s.store.createJob(pid, 'model-download', 'user:local', { capabilityId: 'x' });
      s.store.updateJob(dl.id, { status: 'running', stage: 'downloading' });
      const future = s.store.createJob(pid, 'future.kind', 'user:local', {});
      s.store.updateJob(future.id, { status: 'running' });
      const cancel = s.store.createJob(pid, 'model-download', 'user:local', {});
      s.store.updateJob(cancel.id, { status: 'cancel-requested' });
      const done = s.store.createJob(pid, 'model-download', 'user:local', {});
      s.store.updateJob(done.id, { status: 'succeeded' });
      await s.close();
      s = await startServer({ port: 0, dataDir: dir });
      try {
        for (const id of [dl.id, future.id]) {
          const j = s.store.getJob(id);
          expect(j.status).toBe('failed');
          expect(j.error).toMatchObject({ code: 'interrupted', retryable: true });
          expect((j.error as any).he).toMatch(/השרת נעצר/);
        }
        expect(s.store.getJob(cancel.id).status).toBe('canceled');
        expect(s.store.getJob(done.id).status).toBe('succeeded');
      } finally { await s.close(); }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 120_000);
});
