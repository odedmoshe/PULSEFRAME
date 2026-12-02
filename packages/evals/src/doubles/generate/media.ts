/**
 * Synthetic pictures for `double: gemini-gen` and proof:generate (wave 8 generate, W2), made at test or proof time by ffmpeg and
 * deleted by the caller. Nothing here is a real photograph or a generated picture: a 512×288 PNG whose 4×4 grid of cells (128×72
 * each) carries a 16-bit number, cell k (row-major) white when bit k is set and black when not, so each candidate the double returns
 * can be told apart after it went through the server (codeOf reads the number back by sampling each cell's centre).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CODE_W = 512;
export const CODE_H = 288;
const CELL_W = CODE_W / 4, CELL_H = CODE_H / 4;
const ff = (args: string[]): Buffer => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 });

/** A 512×288 PNG carrying `code` (0–65535) in its 4×4 colour grid. `dir` is a scratch folder the caller deletes (a temp one when absent). */
export function codedPng(code: number, dir?: string): Buffer {
  if (!Number.isInteger(code) || code < 0 || code > 0xffff) throw new RangeError('code is a whole number 0–65535');
  const own = !dir;
  const d = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gen-media-'));
  try {
    const boxes: string[] = [];
    for (let k = 0; k < 16; k++) if (code & (1 << k)) boxes.push(`drawbox=x=${(k % 4) * CELL_W}:y=${Math.floor(k / 4) * CELL_H}:w=${CELL_W}:h=${CELL_H}:color=white:t=fill`);
    const out = path.join(d, `code-${code}.png`);
    ff(['-f', 'lavfi', '-i', `color=c=black:s=${CODE_W}x${CODE_H}`, ...(boxes.length ? ['-vf', boxes.join(',')] : []), '-frames:v', '1', out]);
    return fs.readFileSync(out);
  } finally { if (own) fs.rmSync(d, { recursive: true, force: true }); }
}

/** The number a coded picture carries (any size: it is scaled to 512×288 first), or null when a cell is neither clearly white nor black. */
export function codeOf(picture: Buffer): number | null {
  return codeOfGray(execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-i', 'pipe:0', '-vf', `scale=${CODE_W}:${CODE_H}:flags=neighbor`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { input: picture, maxBuffer: 16 * 1024 * 1024 }));
}
function codeOfGray(g: Buffer): number | null {
  if (g.length < CODE_W * CODE_H) return null;
  let n = 0;
  for (let k = 0; k < 16; k++) {
    const x = (k % 4) * CELL_W + CELL_W / 2, y = Math.floor(k / 4) * CELL_H + CELL_H / 2;
    const v = g[y * CODE_W + x]!;
    if (v > 200) n |= 1 << k; else if (v > 55) return null;
  }
  return n;
}

/** The labelled lying outputs of check G10: text served as a PNG, a zero-byte picture, a PNG cut in half. */
export function lyingPictures(good: Buffer): { textAsPng: Buffer; zeroBytes: Buffer; truncated: Buffer } {
  return { textAsPng: Buffer.from('this is text, not a picture (double: gemini-gen)\n'), zeroBytes: Buffer.alloc(0), truncated: good.subarray(0, Math.floor(good.length / 2)) };
}
