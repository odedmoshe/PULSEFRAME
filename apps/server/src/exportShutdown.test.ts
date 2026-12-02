/**
 * An export interrupted by the server stopping must finish after the next start, not fail (journey audit 2026-12-02, round 2).
 * Seen in the real build: a server killed mid-export came back, resumed the job as attempt 2, and when that server was then
 * stopped normally (SIGTERM) its render host closed the browser under the running render; the job was written 'failed' with
 * "render page failed: … Target page, context or browser has been closed", so the next start had nothing to resume.
 * Here: a STAND-IN render host (labelled, test only) whose browser dies when the server closes; then a fresh exporter on the
 * same data with a stand-in host that delivers blank frames; the real encoder (ffmpeg) writes the file.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { Exporter } from './export.ts';
import { Store } from './store.ts';

const R = { num: 30, den: 1 };
const W = 64, H = 36, FRAMES = 12;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-export-shutdown-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const web = path.join(dir, 'web');
fs.mkdirSync(path.join(web, 'assets'), { recursive: true });
fs.writeFileSync(path.join(web, 'assets', 'heebo-hebrew-700-normal.woff2'), 'stand-in');
fs.writeFileSync(path.join(web, 'render.html'), '<!doctype html><title>stand-in</title>'); // never loaded: the stand-in hosts render

/** STAND-IN render host 1: the render never ends by itself; closing the host (the server stopping) kills its browser. */
class DyingHost {
  private die?: (e: Error) => void;
  private onStart: () => void = () => {};
  readonly started: Promise<void>;
  constructor() { this.started = new Promise<void>((r) => { this.onStart = r; }); }
  renderAll(_url: string, onAbort?: (abort: () => void) => void): Promise<never> {
    return new Promise((_, reject) => {
      this.die = (e) => reject(e);
      onAbort?.(() => reject(new Error('aborted')));
      this.onStart();
    });
  }
  async close() { this.die?.(new Error('page.evaluate: Target page, context or browser has been closed')); }
}
/** STAND-IN render host 2: delivers every frame (blank RGBA) through the exporter, as the render page would. */
class FrameHost {
  exporter!: Exporter;
  async renderAll(url: string) {
    const token = url.split('#token=')[1]!;
    for (let i = 0; i < FRAMES; i++) await this.exporter.acceptFrames(token, i, new Uint8Array(W * H * 4));
    return { frames: FRAMES, stageMs: { draw: 0, readback: 0, upload: 0 } };
  }
  async close() {}
}

describe('an export interrupted by a server stop', () => {
  it('stays open when the server stops under it, and the next start finishes it', async () => {
    const store1 = new Store(dir);
    const pid = store1.createProject({ name: 'stop', width: W, height: H, frameRate: R }).doc.id;
    store1.commit({ projectId: pid, actor: 'user:owner', ops: [{ op: 'add_text', args: { text: 'כותרת', start: T.ZERO, duration: T.frameTime(FRAMES, R) } }] });
    const host1 = new DyingHost();
    const ex1 = new Exporter(store1, host1 as never, () => 'http://stand-in/render.html', web);
    const job = ex1.start(pid, 'user:owner', { format: 'mp4-h264-aac' });
    await host1.started;
    // the server's close(): the exporter is told first, then the render host goes (index.ts close order)
    await ex1.stop();
    await host1.close();
    await (ex1 as unknown as { queue: Promise<void> }).queue;
    const after = store1.getJob(job.id);
    expect(after.status).not.toBe('failed');
    expect(after.error ?? null).toBeNull();
    store1.close();

    // the next start: recovery re-queues it and a working render host finishes it
    const store2 = new Store(dir);
    const recovered = store2.recoverJobs('export');
    expect(recovered.map((j) => j.id)).toEqual([job.id]);
    const host2 = new FrameHost();
    const ex2 = new Exporter(store2, host2 as never, () => 'http://stand-in/render.html', web);
    host2.exporter = ex2;
    for (const j of recovered) ex2.enqueue(j);
    await (ex2 as unknown as { queue: Promise<void> }).queue;
    const done = store2.getJob(job.id);
    expect(done.error ?? null).toBeNull();
    expect(done.status).toBe('succeeded');
    expect(done.attempt).toBe(2);
    expect(fs.existsSync(path.join(store2.outDir, (done.output as { file: string }).file))).toBe(true);
    store2.close();
  }, 60_000);
});
