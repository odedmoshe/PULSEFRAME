/**
 * Pure helpers of «מנועים» (wave 8 engines; engineContract.ts). SIGNATURES by the lead pre-pass; W1 writes the bodies with unit tests.
 * None of them runs anything or touches the disk. None of them refuses by policy: the scan only warns (verify C15); a placeholder that
 * names nothing and a time that is not a number are facts.
 */
import type { EngineInput, EngineMode, EngineOutput, EngineRunRequest } from './engineContract.ts';

/** n/d (n ≥ 0, d > 0) as a decimal string with at most `digits` places, rounded half up, trailing zeros dropped. */
function decimalString(n: bigint, d: bigint, digits: number): string {
  const scale = 10n ** BigInt(digits);
  const q = (n * scale * 2n + d) / (2n * d);
  const whole = q / scale, part = (q % scale).toString().padStart(digits, '0').replace(/0+$/, '');
  return part ? `${whole}.${part}` : `${whole}`;
}
/** The codec arguments of a graph output by its kind (engineContract.ts: transparent VP9 yuva420p WebM, opaque H.264 yuv420p, sound 24-bit WAV, a picture PNG). */
function graphCodecArgs(o: Pick<EngineOutput, 'kind' | 'ext'>, alpha: boolean): string[] {
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  if (o.kind === 'audio') return o.ext === 'wav' ? ['-c:a', 'pcm_s24le'] : [];
  if (o.kind === 'image') return ['-frames:v', '1', '-c:v', 'png'];
  if (alpha || o.ext === 'webm') return ['-c:v', 'libvpx-vp9', '-pix_fmt', alpha ? 'yuva420p' : 'yuv420p', '-auto-alt-ref', '0', '-crf', '20', '-b:v', '0', ...(alpha ? ['-metadata:s:v:0', 'alpha_mode=1'] : []), ...tags];
  return ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', ...tags, ...(o.ext === 'mp4' || o.ext === 'mov' ? ['-movflags', '+faststart'] : [])];
}

/** What a placeholder may resolve to: the staged names (relative to the run folder) and the sequence's numbers. */
export interface EngineSubstituteContext {
  inputs: Record<string, { file: string }>;   // name → 'in/<name>.<ext>' (text and media); fonts are '{fonts}'
  outputs: Record<string, { file: string }>;  // name → 'out/<name>.<ext>'
  script?: string;                            // 'script.<ext>'
  sequence: { width: number; height: number; fps: { num: number; den: number }; frames: number };
}
/**
 * Substitute {in:<name>} {out:<name>} {script} {fonts} {w} {h} {fps} {frames} inside each argv item, in one pass per item with
 * /\{(in|out):([a-z][a-z0-9_]{0,23})\}|\{(script|fonts|w|h|fps|frames)\}/g. Never quotes, never a shell. {fps} is `num/den`. Every
 * unknown name is a problem (engine_bad_placeholder); other braces are left as they are.
 */
export function substituteArgs(args: readonly string[], ctx: EngineSubstituteContext): { argv: string[] } | { problems: { placeholder: string; item: number }[] } {
  const re = /\{(in|out):([a-z][a-z0-9_]{0,23})\}|\{(script|fonts|w|h|fps|frames)\}/g;
  const problems: { placeholder: string; item: number }[] = [];
  const argv = args.map((a, item) => a.replace(re, (whole, side: string | undefined, name: string | undefined, word: string | undefined) => {
    if (side) {
      const table = side === 'in' ? ctx.inputs : ctx.outputs;
      const hit = Object.hasOwn(table, name!) ? table[name!] : undefined;
      if (!hit) { problems.push({ placeholder: whole, item }); return whole; }
      return hit.file;
    }
    switch (word) {
      case 'script': if (ctx.script === undefined) { problems.push({ placeholder: whole, item }); return whole; } return ctx.script;
      case 'fonts': return 'fonts';
      case 'w': return String(ctx.sequence.width);
      case 'h': return String(ctx.sequence.height);
      case 'fps': return `${ctx.sequence.fps.num}/${ctx.sequence.fps.den}`;
      default: return String(ctx.sequence.frames);
    }
  }));
  return problems.length ? { problems } : { argv };
}

/**
 * The graph-mode command after the program name, as written down in engineContract.ts (C9): `-hide_banner -nostdin -progress
 * progress.txt`, then `-i in/<name>.<ext>` for each MEDIA input in the order of `inputs` (text and font inputs skipped), then the script
 * option (`-filter_complex_script script.txt` for FFmpeg 6.x; for 7.x the spelling read in that version's help), then for each output
 * `-map [<name>]` with the codec arguments of its kind and `out/<name>.<ext>`. Returns the argv and the media inputs in `-i` order
 * (recorded as `graphInputs`).
 */
export function engineGraphArgv(req: Pick<EngineRunRequest, 'inputs' | 'outputs'>, opts: { ffmpegMajor: number; inputExt: Record<string, string>; alphaOutputs?: readonly string[] }): { argv: string[]; graphInputs: string[] } {
  const argv = ['-hide_banner', '-nostdin', '-progress', 'progress.txt'];
  const graphInputs: string[] = [];
  for (const [name, input] of Object.entries(req.inputs ?? {})) {
    if (!('assetId' in input)) continue;
    graphInputs.push(name);
    argv.push('-i', `in/${name}.${opts.inputExt[name] ?? 'bin'}`);
  }
  // 6.x: -filter_complex_script <file> (read in `ffmpeg -h full` of 6.1.1 here). 7.x: the `-/<option> <file>` form reads any option's
  // value from a file (FFmpeg 7.0 changelog); detect reads the binary's own help and passes major 7 when it lists no -filter_complex_script.
  argv.push(...(opts.ffmpegMajor >= 7 ? ['-/filter_complex', 'script.txt'] : ['-filter_complex_script', 'script.txt']));
  const alpha = new Set(opts.alphaOutputs ?? []);
  for (const o of req.outputs) {
    if (o.kind === 'json') continue; // a graph writes media only; a json output comes from argv or script mode
    argv.push('-map', `[${o.name}]`, ...graphCodecArgs(o, alpha.has(o.name) || o.expect?.alpha === true), engineOutputFile(o));
  }
  return { argv, graphInputs };
}

/** One finding of the text scan: information for the log and the report, never a gate. `kind` picks ENGINE_WARNINGS.scan or .path. */
export interface EngineScanFinding { kind: 'scan' | 'path'; what: string; at: number }
/**
 * A substring / regex scan of the command or script (labelled «בדיקה לפי טקסט, לא הרצה»): absolute paths (`[A-Za-z]:\`, `C:/`-style
 * forward-slash drives, `/home`, `/Users`, `\\`), `..` path segments, `file:`, the data folder's own names (`blobs`, `pulseframe.sqlite`,
 * `tokens.json`), FFmpeg sources that read outside the run folder (`movie`, `amovie`, `frei0r`, `ladspa`, `lv2`, `textfile=`, `http:`,
 * `https:`), and, in script mode, `subprocess` / `os.system` / `shutil.rmtree` / `urllib` / `requests`. Offsets are characters into the
 * joined text (argv items joined by one space).
 */
export function scanScript(text: string, mode: EngineMode): EngineScanFinding[] {
  const found: EngineScanFinding[] = [];
  const rules: [EngineScanFinding['kind'], RegExp][] = [
    ['path', /(?<![A-Za-z0-9])[A-Za-z]:\\/g],
    ['path', /(?<![A-Za-z0-9])[A-Za-z]:\/(?!\/)/g],
    ['path', /(?<![\w.])\/(?:home|Users)\b/g],
    ['path', /\\\\(?=[^\\\s])/g],
    ['path', /(?<![^\s\\/='"(,:;[])\.\.(?=[\\/]|$|[\s'",:;)\]])/g],
    ['path', /\bfile:/gi],
    ['path', /\bblobs\b|\bpulseframe\.sqlite\b|\btokens\.json\b/g],
    ['scan', /\bhttps?:/gi],
  ];
  if (mode !== 'script') rules.push(['scan', /\b(?:a?movie|frei0r|ladspa|lv2)\b|\btextfile=/g]);
  else rules.push(['scan', /\bsubprocess\b|\bos\.system\b|\bshutil\.rmtree\b|\burllib\b|\brequests\b/g]);
  for (const [kind, re] of rules) for (const m of text.matchAll(re)) found.push({ kind, what: m[0], at: m.index });
  return found.sort((a, b) => a.at - b.at || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)); // code units: the same order on every machine (X5)
}

/**
 * Read a JSON text whose numbers may be decimal seconds EXACTLY (C11): JSON.parse with a reviver reads each number's literal source text
 * (Node ≥ 22.12, `context.source`), so `12.48` becomes the exact rational 1248/100, snapped to the nearest frame of `rate` (ties to the
 * earlier frame), and the largest shift is reported (warning engine_decimal_time). Only a value that is not a number is a fact.
 * Round 1 has no result kind that reads times; the helper is the rule the later kinds use (scenes, ranges) and is unit-tested now.
 */
export function readExactSeconds(literal: string, rate: { num: number; den: number }): { frame: number; shiftSeconds: string } | { problem: 'not_a_number' } {
  const m = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(literal.trim());
  if (!m || !(rate.num > 0) || !(rate.den > 0) || !Number.isInteger(rate.num) || !Number.isInteger(rate.den)) return { problem: 'not_a_number' };
  const frac = m[3] ?? '';
  const exp = Number(m[4] ?? 0) - frac.length;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 400) return { problem: 'not_a_number' };
  // seconds = n / d exactly
  let n = BigInt(`${m[1]}${m[2]}${frac}`), d = 1n;
  if (exp >= 0) n *= 10n ** BigInt(exp); else d = 10n ** BigInt(-exp);
  const num = BigInt(rate.num), den = BigInt(rate.den);
  // frames = n·num / (d·den); nearest frame, ties to the earlier one: ceil((2P − Q) / 2Q)
  const P = n * num, Q = d * den;
  const ceilDiv = (a: bigint, b: bigint) => (a >= 0n ? (a + b - 1n) / b : -((-a) / b));
  const frame = ceilDiv(2n * P - Q, 2n * Q);
  if (frame > BigInt(Number.MAX_SAFE_INTEGER) || frame < -BigInt(Number.MAX_SAFE_INTEGER)) return { problem: 'not_a_number' };
  // |frame·den/num − n/d| = |frame·den·d − n·num| / (num·d)
  let sn = frame * den * d - P; if (sn < 0n) sn = -sn;
  return { frame: Number(frame), shiftSeconds: decimalString(sn, num * d, 6) };
}

/** The staged file of an input: `in/<name>.<ext>` (media: the asset's container extension; text: its ext); fonts: null (they go to fonts/). */
export function engineInputFile(name: string, input: EngineInput, assetExt?: string): string | null {
  if ('font' in input) return null;
  if ('text' in input) return `in/${name}.${input.ext}`;
  return `in/${name}.${assetExt ?? 'bin'}`;
}
/** The declared file of an output: `out/<name>.<ext>`. */
export const engineOutputFile = (o: Pick<EngineOutput, 'name' | 'ext'>): string => `out/${o.name}.${o.ext}`;
