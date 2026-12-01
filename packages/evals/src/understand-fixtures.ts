/**
 * Synthetic fixtures of «מה יש בקליפ» (wave 8 understand, W2), made by ffmpeg at test and proof time and deleted by the caller:
 * - U1: 640×360, 30 fps, 25 s (750 frames), three flat-colour shots with hard cuts at frames 150 and 270 (blue, green, red: far apart in brightness, so the scene score sees both cuts); the
 *   CHROMA barcode of packages/fixtures film.ts in the top sixth carries (clip << 12 | frame) on every frame (read from the blue
 *   channel), a 4-row neutral gutter below it.
 * - U2: the same pictures with clip 2, the picture starting 0.5 s (15 frames) after the file's start (-itsoffset, as film-a), with a
 *   quiet sound track from 0.
 * - a PNG photo (640×360, blue, barcode clip 3 frame 0) and a sound-only WAV.
 * Every number is fixed here; nothing comes from the code under test.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BARCODE } from '../../fixtures/src/index.ts';
import { FILM_BARCODE, filmBarcodeValue } from '../../fixtures/src/film.ts';

export const UNDERSTAND_FIXTURE = {
  width: 640, height: 360, fps: 30, frames: 750, cuts: [150, 270] as const, colours: ['blue', 'green', 'red'] as const,
  u2OffsetFrames: 15, photoClip: 3,
} as const;
const RGB: Record<string, [number, number, number]> = { blue: [20, 30, 200], red: [220, 40, 40], green: [70, 235, 70] };
/** BT.709 limited-range Y, U, V of an RGB colour. */
function yuv([r, g, b]: [number, number, number]): [number, number, number] {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [Math.round(16 + (219 * y) / 255), Math.round(128 + (224 * (b - y)) / (1.8556 * 255)), Math.round(128 + (224 * (r - y)) / (1.5748 * 255))];
}
const W = UNDERSTAND_FIXTURE.width, H = UNDERSTAND_FIXTURE.height, STRIP = Math.round(H * BARCODE.stripFrac), TOP = STRIP + FILM_BARCODE.gutterRows;
export const colourAt = (frame: number): string => (frame < 150 ? 'blue' : frame < 270 ? 'green' : 'red');

function frameYuv(clip: number, f: number): Buffer {
  const buf = Buffer.alloc((W * H * 3) / 2);
  const Y = buf.subarray(0, W * H), U = buf.subarray(W * H, W * H + (W * H) / 4), V = buf.subarray(W * H + (W * H) / 4);
  const [cy, cu, cv] = yuv(RGB[colourAt(f)]!);
  Y.fill(FILM_BARCODE.y, 0, TOP * W); Y.fill(cy, TOP * W);
  const value = filmBarcodeValue(clip, f), cw = W / 2;
  for (let y = 0; y < H / 2; y++)
    for (let x = 0; x < cw; x++) {
      const o = y * cw + x;
      if (y * 2 < STRIP) { const bit = (value >> (BARCODE.bits - 1 - Math.floor((x * 2) / (W / BARCODE.bits)))) & 1; U[o] = bit ? FILM_BARCODE.one.u : FILM_BARCODE.zero.u; V[o] = bit ? FILM_BARCODE.one.v : FILM_BARCODE.zero.v; }
      else if (y * 2 < TOP) { U[o] = 128; V[o] = 128; }
      else { U[o] = cu; V[o] = cv; }
    }
  return buf;
}
function ffmpeg(args: string[], feed?: (stdin: NodeJS.WritableStream) => Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], { stdio: [feed ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr!.on('data', (d) => { err = (err + d).slice(-800); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}: ${err}`))));
    if (feed) void feed(p.stdin!).then(() => p.stdin!.end(), reject);
  });
}
function wav(seconds: number): Buffer {
  const sr = 48000, n = sr * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let s = 7;
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b.writeInt16LE(((s >> 8) % 600) - 300, 44 + i * 2); }
  return b;
}

/** Writes u1.mp4, u2.mp4, photo.png and sound.wav into `dir` (created). */
export async function makeUnderstandFixtures(dir: string, which: { u1?: boolean; u2?: boolean; photo?: boolean; sound?: boolean } = { u1: true, u2: true, photo: true, sound: true }): Promise<Record<'u1' | 'u2' | 'photo' | 'sound', string>> {
  fs.mkdirSync(dir, { recursive: true });
  const files = { u1: path.join(dir, 'u1.mp4'), u2: path.join(dir, 'u2.mp4'), photo: path.join(dir, 'photo.png'), sound: path.join(dir, 'sound.wav') };
  const clipVideo = (clip: number, out: string) => ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-video_size', `${W}x${H}`, '-framerate', String(UNDERSTAND_FIXTURE.fps), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-threads', '1', '-pix_fmt', 'yuv420p', '-an', '-fflags', '+bitexact', out],
  async (stdin) => { for (let f = 0; f < UNDERSTAND_FIXTURE.frames; f++) if (!stdin.write(frameYuv(clip, f))) await new Promise((r) => stdin.once('drain', r)); });
  if (which.u1) await clipVideo(1, files.u1);
  if (which.u2) {
    const v = path.join(dir, '.u2.video.mp4'), a = path.join(dir, '.u2.wav');
    try {
      await clipVideo(2, v);
      fs.writeFileSync(a, wav(26));
      await ffmpeg(['-itsoffset', String(UNDERSTAND_FIXTURE.u2OffsetFrames / UNDERSTAND_FIXTURE.fps), '-i', v, '-i', a, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-fflags', '+bitexact', files.u2]);
    } finally { fs.rmSync(v, { force: true }); fs.rmSync(a, { force: true }); }
  }
  if (which.photo) {
    const rgb = Buffer.alloc(W * H * 3), value = filmBarcodeValue(UNDERSTAND_FIXTURE.photoClip, 0);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x;
        if (y < STRIP) { const bit = (value >> (BARCODE.bits - 1 - Math.floor(x / (W / BARCODE.bits)))) & 1; rgb.set(bit ? [87, 65, 207] : [152, 63, 42], o * 3); }
        else if (y < TOP) rgb.fill(FILM_BARCODE.grey, o * 3, o * 3 + 3);
        else rgb.set(RGB.blue!, o * 3);
      }
    await ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', `${W}x${H}`, '-i', 'pipe:0', '-frames:v', '1', '-fflags', '+bitexact', files.photo], async (stdin) => { stdin.write(rgb); });
  }
  if (which.sound) fs.writeFileSync(files.sound, wav(4));
  return files;
}
