/**
 * Pure helpers of «מנועים» (wave 8 engines; engineContract.ts). SIGNATURES by the lead pre-pass; W1 writes the bodies with unit tests.
 * None of them runs anything or touches the disk. None of them refuses by policy: the scan only warns (verify C15); a placeholder that
 * names nothing and a time that is not a number are facts.
 */
import type { EngineInput, EngineMode, EngineOutput, EngineRunRequest } from './engineContract.ts';
import { EngineNotBuiltError } from './engineContract.ts';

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
  void args; void ctx;
  throw new EngineNotBuiltError('substituteArgs');
}

/**
 * The graph-mode command after the program name, as written down in engineContract.ts (C9): `-hide_banner -nostdin -progress
 * progress.txt`, then `-i in/<name>.<ext>` for each MEDIA input in the order of `inputs` (text and font inputs skipped), then the script
 * option (`-filter_complex_script script.txt` for FFmpeg 6.x; for 7.x the spelling read in that version's help), then for each output
 * `-map [<name>]` with the codec arguments of its kind and `out/<name>.<ext>`. Returns the argv and the media inputs in `-i` order
 * (recorded as `graphInputs`).
 */
export function engineGraphArgv(req: Pick<EngineRunRequest, 'inputs' | 'outputs'>, opts: { ffmpegMajor: number; inputExt: Record<string, string>; alphaOutputs?: readonly string[] }): { argv: string[]; graphInputs: string[] } {
  void req; void opts;
  throw new EngineNotBuiltError('engineGraphArgv');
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
  void text; void mode;
  throw new EngineNotBuiltError('scanScript');
}

/**
 * Read a JSON text whose numbers may be decimal seconds EXACTLY (C11): JSON.parse with a reviver reads each number's literal source text
 * (Node ≥ 22.12, `context.source`), so `12.48` becomes the exact rational 1248/100, snapped to the nearest frame of `rate` (ties to the
 * earlier frame), and the largest shift is reported (warning engine_decimal_time). Only a value that is not a number is a fact.
 * Round 1 has no result kind that reads times; the helper is the rule the later kinds use (scenes, ranges) and is unit-tested now.
 */
export function readExactSeconds(literal: string, rate: { num: number; den: number }): { frame: number; shiftSeconds: string } | { problem: 'not_a_number' } {
  void literal; void rate;
  throw new EngineNotBuiltError('readExactSeconds');
}

/** The staged file of an input: `in/<name>.<ext>` (media: the asset's container extension; text: its ext); fonts: null (they go to fonts/). */
export function engineInputFile(name: string, input: EngineInput, assetExt?: string): string | null {
  if ('font' in input) return null;
  if ('text' in input) return `in/${name}.${input.ext}`;
  return `in/${name}.${assetExt ?? 'bin'}`;
}
/** The declared file of an output: `out/<name>.<ext>`. */
export const engineOutputFile = (o: Pick<EngineOutput, 'name' | 'ext'>): string => `out/${o.name}.${o.ext}`;
