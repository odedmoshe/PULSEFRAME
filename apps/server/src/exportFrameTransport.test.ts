/**
 * The single-pass export's frame intake (audit 2026-12-03, E1): in sweep 1 the page's `upload` stage was most of a 1080p export,
 * because each POST was answered only after the encoder had taken its bytes, so the next batch's transfer never overlapped the
 * encoder. Now the page is answered once its batch is handed to the encoder, and the NEXT batch waits for that one to be taken:
 * at most one batch queued, order and bytes unchanged, an encoder that stopped still refuses frames with render_session_closed.
 * The encoder here is a labelled STAND-IN (a writable whose callbacks the test releases), never ffmpeg.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { Exporter } from './export.ts';
import { Store } from './store.ts';

const R = { num: 30, den: 1 };
const W = 4, H = 2, FB = W * H * 4;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-frame-transport-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const web = path.join(dir, 'web');
fs.mkdirSync(web, { recursive: true });
fs.writeFileSync(path.join(web, 'render.html'), '<!doctype html><title>stand-in</title>'); // never loaded

/** STAND-IN encoder: a child-process-shaped object whose stdin takes bytes only when the test says so. */
function standInEncoder() {
  const got: Buffer[] = [];
  const waiting: (() => void)[] = [];
  const proc = new EventEmitter() as EventEmitter & { stdin: Writable; exitCode: number | null; signalCode: string | null; killed: boolean };
  proc.stdin = new Writable({ highWaterMark: FB, write(chunk: Buffer, _enc, cb) { got.push(Buffer.from(chunk)); waiting.push(() => cb()); } });
  proc.exitCode = null; proc.signalCode = null; proc.killed = false;
  const takeAll = async () => { for (let i = 0; i < 20; i++) { while (waiting.length) waiting.shift()!(); await new Promise((r) => setImmediate(r)); } };
  const die = () => { proc.exitCode = 1; proc.stdin.destroy(); proc.emit('close', 1); };
  return { proc, got, takeAll, die };
}
const turns = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
async function settled(p: Promise<unknown>) {
  let done = false;
  p.then(() => (done = true), () => (done = true));
  await turns();
  return done;
}
const batch = (first: number, frames: number) => { const b = new Uint8Array(FB * frames); for (let k = 0; k < frames; k++) b.fill(first + k + 1, k * FB, (k + 1) * FB); return b; };

function session(frames: number) {
  const store = new Store(path.join(dir, `d${Math.random().toString(36).slice(2)}`));
  const pid = store.createProject({ name: 't', width: 64, height: 36, frameRate: R }).doc.id;
  store.commit({ projectId: pid, actor: 'user:owner', ops: [{ op: 'add_text', args: { text: 'כותרת', start: T.ZERO, duration: T.frameTime(frames, R) } }] });
  const ex = new Exporter(store, null as never, () => 'http://127.0.0.1:1/render.html', web);
  const opened = ex.open(store.getProject(pid).doc, 1, null, { width: W, height: H, firstFrame: 0, frames });
  const enc = standInEncoder();
  opened.session.sink = enc.proc as never;
  return { ex, token: opened.token, s: opened.session, enc };
}

describe('the single-pass export frame intake', () => {
  it('answers the page once its batch is handed to the encoder, so the next batch can travel while the encoder works', async () => {
    const { ex, token, enc } = session(6);
    // the encoder has NOT taken the bytes yet; the page is answered anyway
    expect(await settled(ex.acceptFrames(token, 0, batch(0, 2)))).toBe(true);
    // the next batch arrives while the first is still with the encoder: it waits until the first was taken (one batch queued at most)
    const second = ex.acceptFrames(token, 2, batch(2, 2));
    expect(await settled(second)).toBe(false);
    await enc.takeAll();
    expect(await settled(second)).toBe(true);
  });

  it('the encoder receives every frame once, in order, with its own bytes; framesTaken waits for the last batch', async () => {
    const { ex, token, s, enc } = session(6);
    const feed = (async () => { await ex.acceptFrames(token, 0, batch(0, 2)); await ex.acceptFrames(token, 2, batch(2, 3)); await ex.acceptFrames(token, 5, batch(5, 1)); })();
    const pump = (async () => { for (let i = 0; i < 10; i++) await enc.takeAll(); })();
    await feed;
    const last = ex.framesTaken(s);
    await pump;
    await last;
    const all = Buffer.concat(enc.got);
    expect(all.length).toBe(6 * FB);
    for (let k = 0; k < 6; k++) expect(all.subarray(k * FB, (k + 1) * FB).every((b) => b === k + 1)).toBe(true);
    expect(s.nextFrame).toBe(6);
  });

  it('an encoder that stops while a batch waits makes the next POST and framesTaken fail with render_session_closed', async () => {
    const { ex, token, s, enc } = session(6);
    await ex.acceptFrames(token, 0, batch(0, 2));
    enc.die();
    await expect(ex.acceptFrames(token, 2, batch(2, 2))).rejects.toMatchObject({ code: 'render_session_closed' });
    await expect(ex.framesTaken(s)).rejects.toMatchObject({ code: 'render_session_closed' });
  });

  it('still refuses frames out of order or beyond the snapshot', async () => {
    const { ex, token, enc } = session(3);
    void enc;
    await expect(ex.acceptFrames(token, 1, batch(1, 1))).rejects.toMatchObject({ code: 'frame_out_of_order' });
    await expect(ex.acceptFrames(token, 0, batch(0, 4))).rejects.toMatchObject({ code: 'too_many_frames' });
  });
});
