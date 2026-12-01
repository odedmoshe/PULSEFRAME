/**
 * Key frames of «מה יש בקליפ» (wave 8 understand, W2; verify C4). Decoded from the editing proxy when it maps frames 1:1 to the
 * original (tracking.ts frameSource), else from the stored original; photos from the original (one frame, index 0).
 * - The frame index is the decode index n (the project's convention; the sampler's keys are decode indices).
 * - One ffmpeg per chunk of at most UNDERSTAND_LIMITS.keyframeChunk targets: `select='eq(n,k0)+…'`, `-fps_mode passthrough`,
 *   `scale=<768 on the long side>:flags=bilinear,format=yuvj420p -c:v mjpeg -q:v 3 -f image2pipe` on stdout (never written to disk),
 *   `-protocol_whitelist file` (no network). JPEGs on one pipe have no fixed size: the reader splits them on SOI … EOI (segments are
 *   walked by their lengths up to SOS, then the entropy-coded data is scanned for FF D9, which cannot occur inside it).
 * - Delivered ≠ asked → that chunk is decode_failed (nothing guessed: which frame is missing cannot be known).
 */
import { spawn } from 'node:child_process';
import { UNDERSTAND_LIMITS } from '@pulseframe/core';

/** The ffmpeg arguments of one chunk (exported for the test of the decided command line). */
export function keyframeArgs(file: string, targets: readonly number[], longSide: number = UNDERSTAND_LIMITS.longSide): string[] {
  const select = targets.map((k) => `eq(n\\,${k})`).join('+');
  const scale = `scale='if(gte(iw,ih),${longSide},-2)':'if(gte(iw,ih),-2,${longSide})':flags=bilinear`;
  return ['-hide_banner', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', `select='${select}',${scale},format=yuvj420p`, '-fps_mode', 'passthrough', '-frames:v', String(targets.length),
    '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', 'pipe:1'];
}

/**
 * Split a byte stream of concatenated JPEGs. Returns the complete images and the bytes left over (an incomplete last image).
 * Throws on bytes that do not start an image (a broken stream).
 */
export function splitJpegs(buf: Buffer): { images: Buffer[]; rest: Buffer } {
  const images: Buffer[] = [];
  let start = 0;
  outer: while (start < buf.length) {
    if (buf.length - start < 4) break;
    if (buf[start] !== 0xff || buf[start + 1] !== 0xd8) throw new Error('the decoder wrote bytes that are not a JPEG');
    let o = start + 2;
    // marker segments up to SOS
    for (;;) {
      if (o + 4 > buf.length) break outer;
      if (buf[o] !== 0xff) throw new Error('a JPEG segment does not start with a marker');
      const m = buf[o + 1]!;
      if (m === 0xff) { o++; continue; } // fill byte
      if (m === 0xd9) { images.push(buf.subarray(start, o + 2)); start = o + 2; continue outer; }
      const len = buf.readUInt16BE(o + 2);
      o += 2 + len;
      if (m === 0xda) break;
    }
    // entropy-coded data: FF is followed by 00 (stuffing) or D0–D7 (restart); FF D9 ends the image
    for (;;) {
      if (o + 2 > buf.length) break outer;
      if (buf[o] === 0xff && buf[o + 1] === 0xd9) { images.push(buf.subarray(start, o + 2)); start = o + 2; continue outer; }
      o++;
    }
  }
  return { images, rest: buf.subarray(start) };
}

export type KeyframeChunk = { ok: true; frames: Map<number, Uint8Array> } | { ok: false; why: 'decode_failed'; detail: string };

/** The JPEGs of `targets` (distinct decode indices, ascending), decoded in ONE ffmpeg (the caller keeps a chunk ≤ keyframeChunk). */
export function decodeKeyframes(file: string, targets: readonly number[], signal: AbortSignal, longSide: number = UNDERSTAND_LIMITS.longSide): Promise<KeyframeChunk> {
  if (targets.length > UNDERSTAND_LIMITS.keyframeChunk) throw new RangeError(`at most ${UNDERSTAND_LIMITS.keyframeChunk} key frames per decode`);
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error('aborted'));
    const p = spawn('ffmpeg', keyframeArgs(file, targets, longSide), { stdio: ['ignore', 'pipe', 'pipe'] });
    let buf: Buffer = Buffer.alloc(0), err = '', broken: string | null = null;
    const images: Buffer[] = [];
    const kill = () => { try { p.kill('SIGKILL'); } catch { /* gone */ } };
    signal.addEventListener('abort', kill, { once: true });
    p.stdout.on('data', (d: Buffer) => {
      if (broken) return;
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      try { const s = splitJpegs(buf); for (const im of s.images) images.push(Buffer.from(im)); buf = Buffer.from(s.rest); }
      catch (e) { broken = (e as Error).message; kill(); }
      if (images.length > targets.length) { broken = `ffmpeg delivered more than the ${targets.length} frames asked`; kill(); }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-1000); });
    p.on('error', (e) => { signal.removeEventListener('abort', kill); reject(e); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', kill);
      if (signal.aborted) return reject(signal.reason ?? new Error('aborted'));
      if (broken) return resolve({ ok: false, why: 'decode_failed', detail: broken });
      if (code !== 0) return resolve({ ok: false, why: 'decode_failed', detail: `ffmpeg exited ${code}: ${err.trim().slice(-300)}` });
      if (images.length !== targets.length || buf.length) return resolve({ ok: false, why: 'decode_failed', detail: `ffmpeg delivered ${images.length} of the ${targets.length} frames asked` });
      resolve({ ok: true, frames: new Map(targets.map((k, i) => [k, new Uint8Array(images[i]!)])) });
    });
  });
}

/** Width and height from a baseline/progressive JPEG's SOF segment. */
export function jpegSize(jpeg: Uint8Array): { w: number; h: number } {
  let o = 2;
  while (o + 9 < jpeg.length) {
    if (jpeg[o] !== 0xff) { o++; continue; }
    const m = jpeg[o + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (jpeg[o + 5]! << 8) | jpeg[o + 6]!, w: (jpeg[o + 7]! << 8) | jpeg[o + 8]! };
    o += 2 + ((jpeg[o + 2]! << 8) | jpeg[o + 3]!);
  }
  throw new Error('no SOF segment in the JPEG');
}
