/**
 * Checking a finished run's outputs («מנועים», wave 8 engines W1; contract.ts RULES, verify C12, C13, "most likely to go wrong" 1).
 * FACTS fail the run: a declared output missing, unreadable or not of its declared kind, a transparent output that is fully transparent
 * (max alpha ≤ 2 of 255 in every frame), a frame count other than expect.frames, transparency other than expect.alpha, a length more
 * than one frame from the input named by sameLengthAs, an output that needed conforming and could not be conformed. WARNINGS (with
 * their numbers; the run succeeds): an opaque picture black in every frame (max luma ≤ 2 of 255), sound whose peak is at or below
 * ENGINE_SILENCE_DBFS, flashing above 3 a second (over black and, with alpha, over white; the export's flash analyser), files nobody
 * declared, an output that was conformed. The full decode is ONE ffmpeg pass per picture output (luma and alpha maxima by signalstats,
 * the decoded frame count, a small RGBA copy for the flash analyser), timed apart from the run (checkSeconds).
 * Heuristics, labelled: the black and transparent thresholds (2 of 255) and the silence threshold.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@pulseframe/time';
import { ENGINE_LIMITS, engineOutputFile, type EngineOutput } from '@pulseframe/core';
import { FrameFlashCheck } from '../flashCheck.ts';
import { alphaDecoderArgs, ConformError, conformRecord, conformVideo, prepareWithoutConform, type MediaMeta } from '../ingest.ts';
import { ApiError } from '../store.ts';
import { analysisSize } from '../made/encode.ts';

/** HEURISTIC: a picture whose brightest pixel (full-range luma) is at most this is "black in every frame" (warning, C12). */
export const ENGINE_BLACK_MAX_LUMA = 2;
/** FACT threshold (as made): a transparent output whose most opaque pixel is at most this is "fully transparent". */
export const ENGINE_EMPTY_MAX_ALPHA = 2;
/** HEURISTIC: sound whose peak is at or below this many dBFS is "silent" (digital silence reads −inf). */
export const ENGINE_SILENCE_DBFS = -90;
/** Flashes a second above which a warning is given (WCAG 2.3.1 general threshold, as the export and made clips). */
export const ENGINE_FLASH_PER_SECOND = 3;

export type FailureKey = 'outputMissing' | 'outputInvalid' | 'outputEmpty' | 'frameCount' | 'alphaMismatch' | 'sameLength' | 'needsConform';
export type WarningKey = 'black' | 'silent' | 'flash' | 'extraFiles' | 'conformed';
export interface CheckFailure { key: FailureKey; args: unknown[]; detail?: string }
export interface CheckWarning { key: WarningKey; args: unknown[] }
export interface CheckedOutput {
  name: string; kind: EngineOutput['kind']; ext: string;
  /** the file to store (the conformed copy when one was made) and its type */ file: string; mime: string;
  meta?: MediaMeta;
  /** the original output when a conformed copy is the file (stored too; the asset's conform record names it) */
  conform?: { originalFile: string; record: (originalHash: string, originalSize: number) => NonNullable<import('@pulseframe/core').Asset['conform']> };
  /** measured numbers (kept in the report whatever the verdict) */ checks: Record<string, unknown>;
  /** first, middle, last frame as PNG files (picture outputs) */ stills: string[];
}

/** One ffmpeg run with an argument array; stdout handed to `onStdout`, stderr kept (last 64 KB). */
function ff(program: string, args: string[], o: { cwd: string; signal?: AbortSignal; onStdout?: (b: Buffer) => void }): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(program, args, { cwd: o.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    p.stdout.on('data', (b: Buffer) => o.onStdout?.(b));
    p.stderr.on('data', (b: Buffer) => { stderr += b.toString(); if (stderr.length > 65536) stderr = stderr.slice(-65536); });
    const abort = () => { try { p.kill('SIGKILL'); } catch { /* gone */ } };
    o.signal?.addEventListener('abort', abort, { once: true });
    p.once('error', (e) => { o.signal?.removeEventListener('abort', abort); resolve({ code: null, stderr: e.message }); });
    p.once('close', (code) => { o.signal?.removeEventListener('abort', abort); resolve({ code, stderr }); });
  });
}
const maxOf = (text: string): number => { let m = -1; for (const x of text.matchAll(/=(\d+(?:\.\d+)?)\s*$/gm)) m = Math.max(m, Number(x[1])); return m; };

export interface PictureAnalysis { frames: number; maxLuma: number; maxAlpha: number; flash: { black: number; white: number } }
/**
 * One decode of a picture file: the frame count, the brightest full-range luma and the most opaque alpha over all frames, and the most
 * flashes a second over the area (over black and over white). VP8/VP9 are read with libvpx so alpha is kept (verify C2b).
 */
export async function analysePicture(file: string, o: { codec: string; width: number; height: number; rate: T.Rate; workDir: string; ffmpeg?: string; signal?: AbortSignal }): Promise<PictureAnalysis | { error: string }> {
  const a = analysisSize(o.width, o.height);
  const tag = `pf-check-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const lumaFile = `${tag}-luma.txt`, alphaFile = `${tag}-alpha.txt`;
  const graph = `[0:v:0]format=yuva444p,split=3[g][a][f];[g]format=gray,signalstats,metadata=mode=print:key=lavfi.signalstats.YMAX:file=${lumaFile}[go];`
    + `[a]alphaextract,signalstats,metadata=mode=print:key=lavfi.signalstats.YMAX:file=${alphaFile}[ao];[f]scale=${a.width}:${a.height}:flags=area,format=rgba[fo]`;
  const black = new FrameFlashCheck(a.width, a.height, o.rate), white = new FrameFlashCheck(a.width, a.height, o.rate);
  const size = a.width * a.height * 4;
  const overBlack = Buffer.alloc(size), overWhite = Buffer.alloc(size);
  let parts: Buffer[] = [], have = 0;
  const frame = (f: Buffer) => {
    for (let i = 0; i < f.length; i += 4) {
      const al = f[i + 3]!; const k = al / 255; const w = 255 - al;
      for (let c = 0; c < 3; c++) { const v = f[i + c]! * k; overBlack[i + c] = Math.round(v); overWhite[i + c] = Math.round(v + w); }
      overBlack[i + 3] = 255; overWhite[i + 3] = 255;
    }
    black.feed(overBlack); white.feed(overWhite);
  };
  const r = await ff(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file', ...alphaDecoderArgs(o.codec), '-i', file,
    '-filter_complex', graph, '-map', '[go]', '-f', 'null', '-', '-map', '[ao]', '-f', 'null', '-', '-map', '[fo]', '-f', 'rawvideo', 'pipe:1'], {
    cwd: o.workDir, ...(o.signal ? { signal: o.signal } : {}),
    onStdout: (b) => { parts.push(b); have += b.length; if (have >= size) { const all = Buffer.concat(parts); let off = 0; for (; off + size <= all.length; off += size) frame(all.subarray(off, off + size)); parts = off < all.length ? [all.subarray(off)] : []; have = all.length - off; } },
  });
  const read = (f: string) => { try { return fs.readFileSync(path.join(o.workDir, f), 'utf8'); } finally { fs.rmSync(path.join(o.workDir, f), { force: true }); } };
  let luma = '', alpha = '';
  try { luma = read(lumaFile); alpha = read(alphaFile); } catch { /* not written: the decode failed */ }
  if (r.code !== 0) return { error: r.stderr.trim().split('\n').pop()?.slice(0, 300) || `ffmpeg exit ${r.code}` };
  const frames = (luma.match(/^frame:/gm) ?? []).length;
  if (frames === 0) return { error: 'no frame decoded' };
  const b = black.report(0).areaPeak, w = white.report(0).areaPeak;
  return { frames, maxLuma: maxOf(luma), maxAlpha: maxOf(alpha), flash: { black: Math.max(b.general, b.red), white: Math.max(w.general, w.red) } };
}
/** The peak level of the first sound stream in dBFS (−Infinity for digital silence), or an error. */
export async function soundPeak(file: string, o: { workDir: string; ffmpeg?: string; signal?: AbortSignal }): Promise<{ peakDb: number } | { error: string }> {
  const r = await ff(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file', '-i', file, '-map', '0:a:0', '-af', 'astats=measure_perchannel=none:measure_overall=Peak_level', '-f', 'null', '-'], { cwd: o.workDir, ...(o.signal ? { signal: o.signal } : {}) });
  if (r.code !== 0) return { error: r.stderr.trim().split('\n').pop()?.slice(0, 300) || `ffmpeg exit ${r.code}` };
  const m = /Peak level dB:\s*(-?inf|-?\d+(?:\.\d+)?)/i.exec(r.stderr);
  if (!m) return { error: 'no peak level printed' };
  return { peakDb: /inf/i.test(m[1]!) ? -Infinity : Number(m[1]) };
}
/** Three stills (first, middle, last frame) with our own fixed arguments (ingest.ts stillArgs, with a frame select). */
export async function stillsOf(file: string, o: { codec: string; frames: number; workDir: string; name: string; ffmpeg?: string; signal?: AbortSignal }): Promise<string[]> {
  const at = [0, Math.floor(o.frames / 2), Math.max(0, o.frames - 1)];
  const out: string[] = [];
  for (let i = 0; i < at.length; i++) {
    const png = path.join(o.workDir, `still-${o.name}-${i}.png`);
    const r = await ff(o.ffmpeg ?? 'ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', ...alphaDecoderArgs(o.codec), '-i', file, '-map', '0:v:0',
      '-vf', `select=eq(n\\,${at[i]})`, '-fps_mode', 'passthrough', '-frames:v', '1', '-c:v', 'png', png], { cwd: o.workDir, ...(o.signal ? { signal: o.signal } : {}) });
    if (r.code !== 0 || !fs.existsSync(png)) throw new Error(`still ${i} of ${o.name}: ${r.stderr.trim().split('\n').pop() ?? r.code}`);
    out.push(png);
  }
  return out;
}

const MIME: Record<string, string> = { json: 'application/json' };
const fmt = (x: number) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1) : '-inf');
/** Every file under out/ that no output declared (relative names). */
export function undeclaredFiles(runDir: string, outputs: readonly Pick<EngineOutput, 'name' | 'ext'>[]): string[] {
  const declared = new Set(outputs.map((o) => engineOutputFile(o)));
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(runDir, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r); else if (!declared.has(r)) found.push(r);
    }
  };
  try { walk('out'); } catch { /* no out/ */ }
  return found.sort();
}

export interface CheckOptions {
  runDir: string; outputs: readonly EngineOutput[];
  /** the length of each media input (for sameLengthAs) */ inputDurations: Record<string, T.RationalTime>;
  /** the project's rate: "within one frame" for sound and sameLengthAs */ rate: T.Rate;
  ffmpeg?: string; signal?: AbortSignal;
}
/** Check every declared output. The first fact found fails the whole run; warnings are collected. */
export async function checkOutputs(o: CheckOptions): Promise<{ outputs: CheckedOutput[]; warnings: CheckWarning[]; failure?: CheckFailure }> {
  const warnings: CheckWarning[] = [];
  const checked: CheckedOutput[] = [];
  const work = path.join(o.runDir, 'tmp');
  fs.mkdirSync(work, { recursive: true });
  const fail = (key: FailureKey, args: unknown[], detail?: string) => ({ outputs: checked, warnings, failure: { key, args, ...(detail ? { detail } : {}) } });
  for (const out of o.outputs) {
    const file = path.join(o.runDir, engineOutputFile(out));
    let st: fs.Stats | null = null;
    try { st = fs.statSync(file); } catch { /* missing */ }
    if (!st || !st.isFile()) return fail('outputMissing', [out.name]);
    if (out.kind === 'json') {
      if (st.size > ENGINE_LIMITS.jsonOutputBytes) return fail('outputInvalid', [out.name], `${st.size} bytes, more than ${ENGINE_LIMITS.jsonOutputBytes}`);
      try { JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fail('outputInvalid', [out.name], (e as Error).message); }
      checked.push({ name: out.name, kind: out.kind, ext: out.ext, file, mime: MIME.json!, checks: { bytes: st.size }, stills: [] });
      continue;
    }
    // describe (and conform inside the job when it needs it, C13)
    let meta: MediaMeta;
    let stored = file;
    let conform: CheckedOutput['conform'];
    try {
      const prep = await prepareWithoutConform(file, { isCube: false, workBase: path.join(work, `prep-${out.name}`), ...(o.signal ? { signal: o.signal } : {}), machineFaults: 'throw' });
      if (prep.route === 'lut') return fail('outputInvalid', [out.name]);
      if (prep.route === 'as-is') meta = prep.meta;
      else if (prep.route === 'still') { meta = prep.meta; stored = prep.file; const needs = prep.needs; conform = { originalFile: file, record: (h, s) => conformRecord(needs, h, s) }; }
      else {
        const needs = prep.needs;
        const conformed = path.join(work, `conformed-${out.name}.${needs.alpha ? 'webm' : 'mp4'}`);
        try { meta = (await conformVideo(file, needs, conformed, { ...(o.signal ? { signal: o.signal } : {}) })).meta; }
        catch (e) { if (e instanceof ConformError && e.kind === 'canceled') throw e; return fail('needsConform', [out.name, needs.reasons.join(', ')], (e as Error).message); }
        stored = conformed;
        conform = { originalFile: file, record: (h, s) => conformRecord(needs, h, s) };
      }
      if (conform) warnings.push({ key: 'conformed', args: [out.name] });
    } catch (e) {
      if (e instanceof ConformError && e.kind === 'canceled') throw e;
      if (e instanceof ApiError) return fail('outputInvalid', [out.name], e.message);
      if (e instanceof ConformError) return fail('needsConform', [out.name, e.message], e.message);
      throw e;
    }
    if (meta.kind !== out.kind) return fail('outputInvalid', [out.name], `declared ${out.kind}, the file is ${meta.kind}`);
    const checks: Record<string, unknown> = {};
    let stills: string[] = [];
    if (meta.kind === 'video' || meta.kind === 'image') {
      const v = meta.video ?? { width: meta.image!.width, height: meta.image!.height, codec: meta.image!.codec, frameRate: o.rate };
      const hasAlpha = !!(meta.video?.hasAlpha ?? meta.image?.hasAlpha);
      if (out.expect?.alpha !== undefined && out.expect.alpha !== hasAlpha) return fail('alphaMismatch', [out.name, out.expect.alpha]);
      const an = await analysePicture(stored, { codec: v.codec, width: v.width, height: v.height, rate: v.frameRate, workDir: work, ...(o.ffmpeg ? { ffmpeg: o.ffmpeg } : {}), ...(o.signal ? { signal: o.signal } : {}) });
      if ('error' in an) return fail('outputInvalid', [out.name], an.error);
      Object.assign(checks, { decodedFrames: an.frames, maxLuma: an.maxLuma, maxAlpha: an.maxAlpha, flashPerSecond: an.flash, alpha: hasAlpha });
      if (hasAlpha && an.maxAlpha <= ENGINE_EMPTY_MAX_ALPHA) return fail('outputEmpty', [out.name]);
      if (out.expect?.frames !== undefined && meta.kind === 'video' && an.frames !== out.expect.frames) return fail('frameCount', [out.name, an.frames, out.expect.frames]);
      if (!hasAlpha && an.maxLuma <= ENGINE_BLACK_MAX_LUMA) warnings.push({ key: 'black', args: [out.name, an.maxLuma] });
      if (an.flash.black > ENGINE_FLASH_PER_SECOND) warnings.push({ key: 'flash', args: [out.name, String(an.flash.black), 'black'] });
      if (hasAlpha && an.flash.white > ENGINE_FLASH_PER_SECOND) warnings.push({ key: 'flash', args: [out.name, String(an.flash.white), 'white'] });
      stills = await stillsOf(stored, { codec: v.codec, frames: an.frames, workDir: work, name: out.name, ...(o.ffmpeg ? { ffmpeg: o.ffmpeg } : {}), ...(o.signal ? { signal: o.signal } : {}) });
    }
    if (meta.audio) {
      const pk = await soundPeak(stored, { workDir: work, ...(o.ffmpeg ? { ffmpeg: o.ffmpeg } : {}), ...(o.signal ? { signal: o.signal } : {}) });
      if ('error' in pk) return fail('outputInvalid', [out.name], pk.error);
      checks.peakDb = Number.isFinite(pk.peakDb) ? pk.peakDb : '-inf';
      if (pk.peakDb <= ENGINE_SILENCE_DBFS) warnings.push({ key: 'silent', args: [out.name, fmt(pk.peakDb)] });
    }
    if (out.expect?.sameLengthAs) {
      const want = o.inputDurations[out.expect.sameLengthAs];
      const frame = T.frameTime(1, meta.video?.frameRate ?? o.rate);
      if (!want) return fail('sameLength', [out.name, out.expect.sameLengthAs], 'that input has no length');
      const diff = T.lt(meta.duration, want) ? T.sub(want, meta.duration) : T.sub(meta.duration, want);
      checks.lengthDifferenceSeconds = T.toSeconds(diff);
      if (T.lt(frame, diff)) return fail('sameLength', [out.name, out.expect.sameLengthAs]);
    }
    checked.push({ name: out.name, kind: out.kind, ext: out.ext, file: stored, mime: meta.mimeType, meta, ...(conform ? { conform } : {}), checks, stills });
  }
  const extra = undeclaredFiles(o.runDir, o.outputs);
  if (extra.length) warnings.push({ key: 'extraFiles', args: [extra.slice(0, 20).join(', ') + (extra.length > 20 ? ` (+${extra.length - 20})` : '')] });
  return { outputs: checked, warnings };
}
