/**
 * Checking a returned candidate of «יצירה» (wave 8 generate; plan §3.7 step 4 as corrected by verify C12). BUILDER W1. FACTS only, each
 * with its reason: a file of 0 bytes; a file above the task's byte cap (GEN_LIMITS.maxOutputBytes, output_too_large); first bytes that
 * are not of the task's kind (sniffMedia, so text served as image/png fails); a probe (describeMedia) that does not read it as the task's
 * kind, or says it needs a conversion; a picture that does not decode (ffmpeg with -xerror, one frame); a side below 16 px. Nothing here
 * judges how a picture looks. A still (long side ≤ 512 px, JPEG) is made for the strip; a failed still is a warning, never a failure.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GEN_LIMITS, GEN_TASK_KIND, type GenTask } from '@pulseframe/core';
import { sniffMedia } from '../connectors/fetch.ts';
import { describeMedia, NeedsConform, type MediaMeta } from '../ingest.ts';

/** The smallest side a candidate may have (a fact: smaller is not a picture the editor places). */
export const GEN_MIN_SIDE = 16;
/** The long side of the strip's still. */
export const GEN_STILL_SIDE = 512;

export type CandidateCheck =
  | { ok: true; mimeType: string; w: number; h: number; meta: MediaMeta }
  | { ok: false; code: 'output_invalid' | 'output_too_large'; reason: string };

function run(program: string, args: string[], signal?: AbortSignal): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(program, args, { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', (b: Buffer) => { stderr += b.toString(); if (stderr.length > 16384) stderr = stderr.slice(-16384); });
    const abort = () => { try { p.kill('SIGKILL'); } catch { /* gone */ } };
    signal?.addEventListener('abort', abort, { once: true });
    p.once('error', (e) => { signal?.removeEventListener('abort', abort); resolve({ code: null, stderr: e.message }); });
    p.once('close', (code) => { signal?.removeEventListener('abort', abort); resolve({ code, stderr }); });
  });
}
const lastLine = (s: string) => s.trim().split('\n').pop()?.slice(0, 200) ?? '';
const tmpFile = (dir: string, ext: string) => { fs.mkdirSync(dir, { recursive: true }); return path.join(dir, `gen_${randomBytes(6).toString('hex')}.${ext}`); };

/** The checks of one returned file for `task` (the bytes are already in memory, read capped by the collector). */
export async function checkCandidate(bytes: Buffer, task: GenTask, o: { tmpDir: string; signal?: AbortSignal; ffmpeg?: string }): Promise<CandidateCheck> {
  const kind = GEN_TASK_KIND[task];
  const cap = GEN_LIMITS.maxOutputBytes[kind];
  if (bytes.length === 0) return { ok: false, code: 'output_invalid', reason: 'the returned file is empty (0 bytes)' };
  if (bytes.length > cap) return { ok: false, code: 'output_too_large', reason: `the returned file is ${bytes.length} bytes; a ${kind} is accepted up to ${cap} bytes` };
  const sniffed = sniffMedia(bytes);
  if (sniffed !== kind) return { ok: false, code: 'output_invalid', reason: `its first bytes are not a ${kind} (they read as ${sniffed ?? 'no known media'})` };
  const file = tmpFile(o.tmpDir, 'bin');
  try {
    fs.writeFileSync(file, bytes, { mode: 0o600 });
    let meta: MediaMeta;
    try { meta = await describeMedia(file); } catch (e) {
      if (e instanceof NeedsConform) return { ok: false, code: 'output_invalid', reason: `the ${kind} needs a conversion this version does not make for generated files (${e.reasons.join(', ')})` };
      return { ok: false, code: 'output_invalid', reason: `the probe could not read it as a ${kind}: ${(e as Error).message.slice(0, 200)}` };
    }
    if (meta.kind !== kind) return { ok: false, code: 'output_invalid', reason: `the probe reads it as ${meta.kind}, not a ${kind}` };
    const w = meta.image?.width ?? meta.video?.width ?? 0, h = meta.image?.height ?? meta.video?.height ?? 0;
    const d = await run(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-xerror', '-protocol_whitelist', 'file', '-i', file, '-frames:v', '1', '-f', 'null', '-'], o.signal);
    if (d.code !== 0 || d.stderr.trim()) return { ok: false, code: 'output_invalid', reason: `it does not decode: ${lastLine(d.stderr) || `ffmpeg exit ${d.code}`}` };
    if (w < GEN_MIN_SIDE || h < GEN_MIN_SIDE) return { ok: false, code: 'output_invalid', reason: `it is ${w}×${h} px; a side below ${GEN_MIN_SIDE} px is not a picture the editor places` };
    return { ok: true, mimeType: meta.mimeType, w, h, meta };
  } finally { fs.rmSync(file, { force: true }); }
}

/** A JPEG still of a checked picture (long side ≤ GEN_STILL_SIDE), or null when it could not be made. */
export async function stillOf(bytes: Buffer, o: { tmpDir: string; signal?: AbortSignal; ffmpeg?: string }): Promise<Buffer | null> {
  const src = tmpFile(o.tmpDir, 'bin'), out = tmpFile(o.tmpDir, 'jpg');
  try {
    fs.writeFileSync(src, bytes, { mode: 0o600 });
    const r = await run(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', src, '-frames:v', '1',
      '-vf', `scale=w=${GEN_STILL_SIDE}:h=${GEN_STILL_SIDE}:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuvj420p`, '-q:v', '4', out], o.signal);
    return r.code === 0 && fs.existsSync(out) ? fs.readFileSync(out) : null;
  } finally { fs.rmSync(src, { force: true }); fs.rmSync(out, { force: true }); }
}

/** A picture sent for an edit whose long side is above GEN_LIMITS.maxInputLongSide, scaled down to it as PNG; null when it fits. */
export async function fitInputPicture(file: string, w: number, h: number, o: { tmpDir: string; ffmpeg?: string }): Promise<{ bytes: Buffer; w: number; h: number } | null> {
  const max = GEN_LIMITS.maxInputLongSide;
  if (Math.max(w, h) <= max) return null;
  const nw = w >= h ? max : Math.max(1, Math.round((w * max) / h)), nh = w >= h ? Math.max(1, Math.round((h * max) / w)) : max;
  const out = tmpFile(o.tmpDir, 'png');
  try {
    const r = await run(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', file, '-frames:v', '1', '-vf', `scale=${nw}:${nh}:flags=lanczos`, '-c:v', 'png', out]);
    if (r.code !== 0 || !fs.existsSync(out)) throw new Error(`the picture could not be scaled to ${nw}×${nh}: ${lastLine(r.stderr)}`);
    return { bytes: fs.readFileSync(out), w: nw, h: nh };
  } finally { fs.rmSync(out, { force: true }); }
}
