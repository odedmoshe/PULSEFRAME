/**
 * The size shown before an export (audit 2026-12-03, E2): proof:phase4 planned 22.3 MB for a file of 0.75 MB, because the plan
 * multiplied the picture size by a fixed bits-per-pixel figure and called that an estimate. Now a video's size is estimated only
 * from a measurement: this project's last finished export at the same format, quality, picture size and frame rate (bytes per
 * frame × this export's frames). With no such export there is no number, and the basis says why. The finished jobs below are
 * labelled TEST rows written through the store, as the exporter writes them.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { Exporter } from './export.ts';
import { Store } from './store.ts';

const R = { num: 30, den: 1 };
let dir: string, store: Store, exporter: Exporter, pid = '', other = '';
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-export-estimate-'));
  store = new Store(dir);
  const web = path.join(dir, 'web');
  fs.mkdirSync(web, { recursive: true });
  fs.writeFileSync(path.join(web, 'render.html'), '<!doctype html><title>render</title>');
  exporter = new Exporter(store, null as never, () => 'http://127.0.0.1:1/render.html', web);
  for (const name of ['estimate', 'other']) {
    const id = store.createProject({ name, width: 1920, height: 1080, frameRate: R }).doc.id;
    store.commit({ projectId: id, actor: 'user:owner', ops: [{ op: 'add_text', args: { text: 'כותרת', start: T.ZERO, duration: T.frameTime(600, R) } }] });
    if (name === 'estimate') pid = id; else other = id;
  }
});
afterAll(() => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const plan = (projectId: string, options: Record<string, unknown> = {}) => { const p = store.getProject(projectId); return exporter.plan(p.doc, p.revision, options).manifest; };
/** TEST row: a finished export as the exporter records it (output.options, output.manifest.output, output.bytes). */
function finished(projectId: string, options: Record<string, unknown>, bytes: number, extra: Record<string, unknown> = {}) {
  const m = plan(projectId, options);
  const job = store.createJob(projectId, 'export', 'user:owner', { revision: m.revision, manifest: m, test: 'labelled test row' });
  store.updateJob(job.id, { status: 'succeeded', output: { bytes, options: m.options, manifest: { output: m.output }, ...extra } });
  return { job, m };
}

describe('the size estimate of an export plan', () => {
  it('without a measured export of this project at these settings there is no number, and the basis says so', () => {
    const e = plan(pid).estimate;
    expect(e.bytes).toBeNull();
    expect(e.basis).toMatch(/^not estimated: no export of this project at this format, quality, picture size and frame rate has finished yet/);
    expect(e.basis).not.toMatch(/heuristic|bits-per-pixel/);
  });

  it('after one, the size is that export\'s bytes per frame times this export\'s frames, with its basis', () => {
    const { job } = finished(pid, { range: { startFrame: 0, endFrame: 300 } }, 750_000);
    const whole = plan(pid).estimate; // 600 frames
    expect(whole.bytes).toBe(1_500_000);
    expect(whole.basis).toMatch(/^measured: /);
    expect(whole.from).toEqual({ jobId: job.id, frames: 300, bytes: 750_000 });
    expect(plan(pid, { range: { startFrame: 0, endFrame: 150 } }).estimate.bytes).toBe(375_000);
  });

  it('another quality, format, picture size or project has no basis from it', () => {
    expect(plan(pid, { quality: 'draft' }).estimate.bytes).toBeNull();
    expect(plan(pid, { format: 'webm-vp9-opus' }).estimate.bytes).toBeNull();
    expect(plan(pid, { scale: 0.5 }).estimate.bytes).toBeNull();
    expect(plan(other).estimate.bytes).toBeNull();
  });

  it('the newest finished export is the basis; a failed one, a size-fitted one and one shorter than a second are not', () => {
    finished(pid, { quality: 'standard', range: { startFrame: 0, endFrame: 60 } }, 100_000);
    const last = finished(pid, { quality: 'standard', range: { startFrame: 0, endFrame: 60 } }, 200_000);
    finished(pid, { quality: 'standard', range: { startFrame: 0, endFrame: 60 } }, 999_000, { fit: { targetBytes: 1 } });
    finished(pid, { quality: 'standard', range: { startFrame: 0, endFrame: 10 } }, 5_000_000);
    const failed = store.createJob(pid, 'export', 'user:owner', { test: 'labelled test row' });
    store.updateJob(failed.id, { status: 'failed', output: { bytes: 7, options: plan(pid, { quality: 'standard' }).options, manifest: { output: plan(pid, { quality: 'standard' }).output } } });
    const e = plan(pid, { quality: 'standard' }).estimate;
    expect(e.from?.jobId).toBe(last.job.id);
    expect(e.bytes).toBe(2_000_000);
  });

  it('a WAV stays exact and a still has none', () => {
    expect(plan(pid, { format: 'wav' }).estimate.basis).toBe('exact for 16-bit stereo PCM');
    expect(plan(pid, { format: 'png', frame: 0 }).estimate.bytes).toBeNull();
  });

  it('the room reserved for the work is kept apart from the estimate (never shown as a size)', () => {
    const m = plan(other);
    expect(m.estimate.bytes).toBeNull();
    expect(m.roomBytes).toBeGreaterThan(0);
  });
});
