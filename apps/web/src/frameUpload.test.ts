import { describe, expect, it } from 'vitest';
import { FrameUploader, framesPerBatch } from './frameUpload.ts';

/** A labelled stand-in for the server: records what arrives and lets the test decide when each POST is answered. */
function fakeServer() {
  const got: { first: number; bytes: Uint8Array }[] = [];
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
  let inFlight = 0, maxInFlight = 0;
  const post = async (first: number, body: Blob) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const bytes = new Uint8Array(await body.arrayBuffer());
    got.push({ first, bytes });
    try { await new Promise<void>((resolve, reject) => pending.push({ resolve, reject })); } finally { inFlight--; }
  };
  return { got, pending, post, inFlight: () => inFlight, maxInFlight: () => maxInFlight };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const frame = (k: number, bytes: number) => new Uint8Array(bytes).fill(k + 1);
/** Settles once `p` settles or after a few turns of the event loop: true when it settled. */
async function settles(p: Promise<unknown>) {
  let done = false;
  p.then(() => (done = true), () => (done = true));
  for (let i = 0; i < 5; i++) await tick();
  return done;
}

describe('the render page frame transport (audit 2026-12-03, E1)', () => {
  it('batches of about 24 MB: 3 frames at 1080p, 16 at most, never none', () => {
    expect(framesPerBatch(1920 * 1080 * 4)).toBe(3);
    expect(framesPerBatch(16)).toBe(16);
    expect(framesPerBatch(64 << 20)).toBe(1);
  });

  it('drawing goes on while one batch is in flight: the next frames are taken before the server answers', async () => {
    const s = fakeServer();
    const u = new FrameUploader(4, 2, s.post);
    await u.push(frame(0, 4));
    // the second frame fills the batch; the POST starts and the page is NOT held until the server answers
    expect(await settles(u.push(frame(1, 4)))).toBe(true);
    expect(s.inFlight()).toBe(1);
    // the next batch is filled while the first is still in flight
    expect(await settles(u.push(frame(2, 4)))).toBe(true);
  });

  it('never more than one batch in flight: a second full batch waits for the first answer (memory stays bounded)', async () => {
    const s = fakeServer();
    const u = new FrameUploader(4, 2, s.post);
    await u.push(frame(0, 4));
    await u.push(frame(1, 4));
    await u.push(frame(2, 4));
    const full = u.push(frame(3, 4)); // batch 2 is full while batch 1 is unanswered
    expect(await settles(full)).toBe(false);
    expect(s.maxInFlight()).toBe(1);
    s.pending.shift()!.resolve();
    expect(await settles(full)).toBe(true);
    expect(s.maxInFlight()).toBe(1);
    const end = u.finish();
    for (let i = 0; i < 5; i++) { await tick(); s.pending.shift()?.resolve(); }
    await end;
    expect(s.maxInFlight()).toBe(1);
  });

  it('the server receives every frame once, in order, with its own bytes, at the right stream position', async () => {
    const s = fakeServer();
    const auto = async (first: number, body: Blob) => { const p = s.post(first, body); await tick(); s.pending.shift()!.resolve(); await p; };
    const u = new FrameUploader(3, 4, auto);
    for (let k = 0; k < 10; k++) {
      const f = frame(k, 3);
      await u.push(f);
      f.fill(0xee); // the page reuses its readback memory: what was pushed must already be the server's copy
    }
    await u.finish();
    expect(s.got.map((g) => g.first)).toEqual([0, 4, 8]);
    const all = Array.from(s.got.flatMap((g) => Array.from(g.bytes)));
    expect(all).toEqual(Array.from({ length: 10 }, (_, k) => [k + 1, k + 1, k + 1]).flat());
  });

  it('a failed transfer stops the export at the next frame, with the server\'s reason, and finish() reports it too', async () => {
    const s = fakeServer();
    const u = new FrameUploader(4, 1, s.post);
    await u.push(frame(0, 4));
    s.pending.shift()!.reject(new Error('frame upload failed: HTTP 409 render_session_closed'));
    await tick();
    await expect(u.push(frame(1, 4))).rejects.toThrow(/409 render_session_closed/);
    await expect(u.finish()).rejects.toThrow(/409 render_session_closed/);
  });

  it('finish() resolves only once the last batch was answered', async () => {
    const s = fakeServer();
    const u = new FrameUploader(4, 4, s.post);
    await u.push(frame(0, 4));
    const end = u.finish();
    expect(await settles(end)).toBe(false);
    s.pending.shift()!.resolve();
    expect(await settles(end)).toBe(true);
    expect(s.got).toHaveLength(1);
  });

  it('a wrong frame size is refused', async () => {
    const u = new FrameUploader(4, 2, async () => {});
    await expect(u.push(new Uint8Array(3))).rejects.toThrow(/3 bytes, expected 4/);
  });
});
