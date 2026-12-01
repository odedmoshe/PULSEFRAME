/**
 * «מנועים» — full-access tools the editor runs for the owner or for an agent (wave 8 `engines`, round 1). Each run is a durable,
 * cancelable, logged job `engine.run` in its own folder; its validated result becomes an asset that remembers its recipe
 * (`provenance.engine`), so it can be made again. Pre-pass contract (lead): limits, the record kept on the asset, the wire types of
 * the routes, the refusal / failure / warning tables (English here, Hebrew in packages/i18n/src/engines.ts HE_ENGINES), the op's
 * arguments, and pure-function signatures whose bodies the builders write. Imports only zod (like the other contracts).
 *
 * Order of authority (.artifacts/wave8/decisions.md "engines"): the owner's decisions of 2026-11-26 (a general-purpose editor;
 * autonomy first, open by default; ADR-0036) > engines-verify.md (C1–C18 accepted) > engines-plan.md. So:
 * - engines run freely for any credential that may edit: no approval, no show-before-run, no owner-only route. In `guarded` mode an
 *   agent is refused `engines_guarded` (read through actsAsOwner: guarded is the owner's chosen "today"); a paused agent is refused.
 * - facts fail a job (exit code, a missing or undecodable output, a wrong frame count, a fully transparent clip); everything else is a
 *   warning with its numbers (an all-black plate, digital silence, flashing, path findings `..` / `C:/` / data-folder names, files
 *   nobody declared). The script scan never refuses (verify C15).
 * - decimal times written in JSON are read EXACTLY from their source text and snapped to frames, never refused (C11).
 *
 * ROUND 1 ONLY: FFmpeg in `argv` and `graph` modes, `script` mode proven with a labelled stand-in, three built-in recipes, then-kinds
 * place / replaceAssetId / replaceClipId / library, re-make, Settings › «מנועים», and the video-site link import through yt-dlp
 * DETECTED at a configured path (no in-editor install). NOT in round 1 (no half contract; reserved names only, below): the Python venv
 * installer and its engines, the install job / route / MCP tool, result kinds scenes / ranges / subtitles / lut and then-kinds scenes /
 * cuts / captions / lut, «להציג לפני הרצה» (when it comes it is an owner brake read through `ownerKeeps`, never in FLOOR_SITES, C4).
 * NO PAID MODEL is called anywhere in this track (owner, 2026-12-01: cost matters); engines are local programs. The agent finds the engine
 * tools through find_tools by the first sentence of their descriptions (mcp.ts), so each starts with what it does in plain words.
 */
import { z } from 'zod';

/** Version of the engine record (`provenance.engine.v`). */
export const ENGINE_V = 1 as const;
/** The durable job type of a run (and of a link import, which is a run of the yt-dlp engine). */
export const ENGINE_JOB_TYPE = 'engine.run' as const;
/** The internal op that brings a finished run's outputs into the document. */
export const ENGINE_OP = 'apply_engine_result' as const;
/** RESERVED for round 2 (the installer): no job of this type exists in round 1; the name is kept so nothing else takes it. */
export const ENGINE_INSTALL_JOB_TYPE_RESERVED = 'engine.install' as const;
/** The version of the descriptor shape a record was made under (`descriptorVersion`). */
export const ENGINE_DESCRIPTOR_VERSION = '1.0.0' as const;

/**
 * Limits (plan §3.1 as corrected). Queue counts are capacity, not permission (every run holds the compute lane, FIFO, owner's jobs
 * first where the lane supports it). `seconds` is the wall-time limit of the engine process itself; the checks after it are timed
 * separately (verify "Most likely to go wrong" 1) and reported apart.
 */
export const ENGINE_LIMITS = {
  scriptBytes: 524_288, args: 256, argChars: 4096, inputs: 16, textInputBytes: 2_000_000, outputs: 8,
  /** the log is kept whole up to this size; beyond it, the first logHeadBytes and the last (logBytes − logHeadBytes) with the count of bytes left out */
  logBytes: 33_554_432, logHeadBytes: 1_048_576,
  /** a json output is parsed and kept as a blob, never an asset */ jsonOutputBytes: 2_000_000,
  /** a recipe's values are kept inline up to this many bytes of JSON, else as a blob (C8) */ recipeValuesInlineBytes: 2048, recipeValueChars: 200, recipeValues: 24,
  queuedPerCredential: 4, queuedTotal: 16,
  minSeconds: 5, defaultSeconds: 1_800, maxSeconds: 21_600,
  /** stills of a picture output: first, middle, last */ stills: 3,
  /** a failed or canceled run keeps its log this long; a finished result waits this long to be applied (storage.ts jobPins) */ keepDays: 7,
  /** folder removal is retried (Windows releases handles late, C5) */ rmRetries: 10, rmRetryDelayMs: 200,
  /** tail of the log quoted in a failure report */ logTailLines: 20,
  /** the MCP view returns at most this many log lines per page, cut to viewLogChars (the in-editor agent's answers are cut at 6,000 characters; read_more gives the rest) */ viewLogLines: 200, viewLogChars: 4000,
} as const;

const Sha = z.string().regex(/^sha256:[0-9a-f]{64}$/);
/** An input or output name: `{in:name}` / `{out:name}` and the staged file name `in/<name>.<ext>` / `out/<name>.<ext>`. */
export const ENGINE_NAME_RE = /^[a-z][a-z0-9_]{0,23}$/;
const Name = z.string().regex(ENGINE_NAME_RE);
const Ext = z.string().regex(/^[a-z0-9]{1,8}$/);
/** An engine id (`ffmpeg`, `yt-dlp`, `test.stand-in`, later `manim`…). */
export const ENGINE_ID_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const EngineId = z.string().max(48).regex(ENGINE_ID_RE);
/**
 * Names under the engines folder that are not engine ids: `speech` is the speech engine's own folder (speechEngine.ts, C14b);
 * `runs` holds run folders, `cache` the persistent font/config caches (C10), `settings` / `tools` stay free for later.
 */
export const ENGINE_RESERVED_IDS = ['speech', 'runs', 'cache', 'settings', 'tools'] as const;

export const ENGINE_MODES = ['argv', 'graph', 'script'] as const;
export type EngineMode = (typeof ENGINE_MODES)[number];
/** Result kinds of round 1. `json` is kept as a blob (no asset). */
export const ENGINE_OUTPUT_KINDS = ['video', 'audio', 'image', 'json'] as const;
export type EngineOutputKind = (typeof ENGINE_OUTPUT_KINDS)[number];
/** RESERVED (not accepted in round 1; verify "Cut first" 2): later result kinds. */
export const ENGINE_RESERVED_OUTPUT_KINDS = ['subtitles', 'scenes', 'ranges', 'lut'] as const;
/** RESERVED (not accepted in round 1): later then-kinds. */
export const ENGINE_RESERVED_THEN_KINDS = ['scenes', 'cuts', 'captions', 'lut'] as const;

/** A declared output. `expect` is checked exactly; `sameLengthAs` = within one frame of that (media) input. */
export const EngineOutputSchema = z.object({
  name: Name, kind: z.enum(ENGINE_OUTPUT_KINDS), ext: Ext,
  expect: z.object({ frames: z.number().int().min(1).optional(), alpha: z.boolean().optional(), sameLengthAs: Name.optional() }).strict().optional(),
}).strict();
export type EngineOutput = z.infer<typeof EngineOutputSchema>;

/**
 * An input. `assetId`: a file of the project, COPIED into `in/<name>.<ext>` (never a link: a command that overwrites it must not touch
 * the content-addressed blob). `text`: a text file `in/<name>.<ext>` (an ASS file, a list), stored as a blob at submit (C7). `font`: a
 * family of the font catalogue (packages/core/src/fonts.ts): its Hebrew AND Latin files are staged into `fonts/` (woff2; a woff fallback
 * where the FreeType build has no brotli) and recorded by family and sha256 (C9). A font input is never `-i`.
 */
export const EngineInputSchema = z.union([
  z.object({ assetId: z.string().max(64) }).strict(),
  z.object({ text: z.string().max(ENGINE_LIMITS.textInputBytes), ext: Ext }).strict(),
  z.object({ font: z.string().min(1).max(64) }).strict(),
]);
export type EngineInput = z.infer<typeof EngineInputSchema>;

const RT = z.object({ value: z.string(), timescale: z.number().int().positive() }).strict();
/**
 * What a finished run does (open semantics: the job applies itself as the submitter, in ONE transaction, against the document at
 * finish — C3; ids that vanished are facts: the job stays `succeeded`, the result waits, the reason in words).
 * - place: picture outputs on a new top video track, sound on a new audio track; a video WITH sound is placed with its linked sound
 *   (C2); an image takes `duration` or add_clip's still default.
 * - replaceAssetId: every clip in every sequence that shows that file AND sits on a track the output can serve (a picture track needs a
 *   picture, a sound track sound); a linked partner follows when the output has what its track needs, else it is unlinked and the
 *   report warns engine_sound_unlinked with the clip ids (C2).
 * - replaceClipId: that one clip, same rules («החלפה בציר»).
 * - library: import only.
 */
export const EngineThenSchema = z.union([
  z.object({ place: z.object({ start: RT, trackId: z.string().optional(), duration: RT.optional() }).strict(), sequenceId: z.string().optional() }).strict(),
  z.object({ replaceAssetId: z.string() }).strict(),
  z.object({ replaceClipId: z.string() }).strict(),
  z.object({ library: z.literal(true) }).strict(),
]);
export type EngineThen = z.infer<typeof EngineThenSchema>;

const RecipeRef = z.object({ id: z.string().regex(/^[a-z0-9.-]{1,48}$/), values: z.record(Name, z.string().max(ENGINE_LIMITS.recipeValueChars)) }).strict();
/**
 * POST /api/v1/projects/:id/engines/runs → 202 { jobId, warnings }. NO expectedRevision here (C3: it is on the apply call).
 * Placeholders, substituted by the server only inside `args` (argv mode): {in:<name>} → in/<name>.<ext>, {out:<name>} → out/<name>.<ext>,
 * {script} → script.<ext>, {fonts} → fonts, {w} {h} {fps} (num/den) {frames} of `then.sequenceId ?? mainSequenceId` (C9). A placeholder
 * naming nothing is a fact (engine_bad_placeholder). Literal braces elsewhere are left as they are; `{{` is not an escape. Every path is
 * RELATIVE to the run folder, which is the working directory.
 * Graph mode (C9, written down): the server writes `script` to script.txt and runs
 *   ffmpeg -hide_banner -nostdin -progress progress.txt [-i in/<name>.<ext> for each MEDIA input, in the order of `inputs`]
 *     -filter_complex_script script.txt (FFmpeg 6.x; the 7.x spelling is read in that version's own help by W1)
 *     [-map [<output name>] <codec args of its kind> out/<name>.<ext> for each output]
 * so media input k (0-based, in `inputs` order, text and font inputs skipped) is `[k:v]` / `[k:a]`, and each output pad must be
 * labelled `[<output name>]`. Text inputs are files only (in/<name>.<ext>); fonts are in `fonts/`. Codecs per kind (plan §3.6): transparent
 * video VP9 yuva420p WebM `-auto-alt-ref 0` bt709; opaque video H.264 yuv420p; sound 24-bit WAV; a picture PNG.
 * Script mode: only engines whose descriptor lists it (round 1: the labelled stand-in); `script` is written to script.<ext>.
 */
export const EngineRunRequestSchema = z.object({
  engine: EngineId,
  mode: z.enum(ENGINE_MODES),
  script: z.string().max(ENGINE_LIMITS.scriptBytes).optional(),
  args: z.array(z.string().max(ENGINE_LIMITS.argChars)).max(ENGINE_LIMITS.args).optional(),
  inputs: z.record(Name, EngineInputSchema).optional(),
  outputs: z.array(EngineOutputSchema).min(1).max(ENGINE_LIMITS.outputs),
  recipe: RecipeRef.optional(),
  seconds: z.number().int().min(ENGINE_LIMITS.minSeconds).max(ENGINE_LIMITS.maxSeconds).optional(),
  name: z.string().min(1).max(80),
  /** which declared output `then` applies to (default: the first video, audio or image output) */
  primary: Name.optional(),
  then: EngineThenSchema.optional(),
}).strict();
export type EngineRunRequest = z.infer<typeof EngineRunRequestSchema>;
/** POST …/engines/runs with a built-in recipe: the server expands it into an EngineRunRequest (GET /api/v1/engines/recipes shows how). */
export const EngineRecipeRunRequestSchema = z.object({
  recipe: RecipeRef,
  /** the recipe's named media inputs (asset ids only) */
  inputs: z.record(Name, z.object({ assetId: z.string().max(64) }).strict()).optional(),
  /** the recipe's text input, when it has one (the ASS recipe: the subtitle file) */
  text: z.string().max(ENGINE_LIMITS.textInputBytes).optional(),
  name: z.string().min(1).max(80).optional(),
  seconds: z.number().int().min(ENGINE_LIMITS.minSeconds).max(ENGINE_LIMITS.maxSeconds).optional(),
  then: EngineThenSchema.optional(),
}).strict();
export type EngineRecipeRunRequest = z.infer<typeof EngineRecipeRunRequestSchema>;
/**
 * view_engine_run's log page (the in-editor agent's tool answers are cut at 6,000 characters, apps/server/src/agent/loop.ts): `logFrom` is
 * a line index (negative = from the end; default −viewLogLines), `logLines` at most viewLogLines; the page is cut to viewLogChars and says
 * the next `logFrom`. The report itself carries no log text beyond the failure's last lines.
 */
export const EngineViewQuerySchema = z.object({
  logFrom: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  logLines: z.number().int().min(1).max(ENGINE_LIMITS.viewLogLines).optional(),
}).strict();
export type EngineViewQuery = z.infer<typeof EngineViewQuerySchema>;
/** POST …/engines/runs/:jobId/apply (C3: the revision is checked here, at apply). */
export const EngineApplyRequestSchema = z.object({
  then: EngineThenSchema,
  primary: Name.optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
}).strict();
export type EngineApplyRequest = z.infer<typeof EngineApplyRequestSchema>;

/**
 * POST /api/v1/projects/:id/engines/link → 202 { jobId }: «ייבוא מקישור» from a video site through yt-dlp (moved here from `sources`,
 * decisions "sources" C). The server builds the whole command (YTDLP_ARGV); the caller gives only the page address. The file enters
 * through the import queue with `provenance.source` (provider 'link', link.via 'downloader', link.tool yt-dlp + version, link.extractor,
 * link.siteLicence from the site's own field), origin 'upload', and NO engine record (it is an import, not a re-makable result).
 * `then.place` places it with add_clip (video with its sound) as the caller. YouTube's terms are quoted in one line (YTDLP_TERMS) and
 * the import continues.
 */
export const EngineLinkRequestSchema = z.object({
  url: z.string().min(1).max(2048).regex(/^https?:\/\//i),
  name: z.string().min(1).max(80).optional(),
  then: z.union([
    z.object({ place: z.object({ start: RT, trackId: z.string().optional() }).strict(), sequenceId: z.string().optional() }).strict(),
    z.object({ library: z.literal(true) }).strict(),
  ]).optional(),
}).strict();
export type EngineLinkRequest = z.infer<typeof EngineLinkRequestSchema>;

/**
 * The record an engine result keeps on its asset (`Asset.provenance.engine`; origin 'generated'). The script, the argv template, text
 * inputs and the log are content-addressed blobs named by their sha256 (never in the document, C8): the storage collector keeps any
 * 64-hex string the document names, the archive adds them (archiveBlobs), backup copies blobs/. Inputs deleted later are not an
 * issue (the re-make says which input is missing). `seconds` is ONE sample of this machine's wall time.
 */
export const EngineRecordInputSchema = z.union([
  z.object({ assetId: z.string().max(64) }).strict(),
  z.object({ textSha256: Sha, ext: Ext, bytes: z.number().int().nonnegative() }).strict(),
  z.object({ font: z.string().min(1).max(64), files: z.array(z.object({ file: z.string().regex(/^[A-Za-z0-9._-]{1,96}$/), sha256: Sha }).strict()).min(1).max(8) }).strict(),
]);
export const EngineRecordSchema = z.object({
  v: z.literal(ENGINE_V),
  engine: EngineId,
  engineVersion: z.string().max(80),
  /** sha256 of the binary that ran (absolute path found by detect); null for the labelled stand-in */
  engineSha256: Sha.nullable(),
  descriptorVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  mode: z.enum(ENGINE_MODES),
  /** graph / script modes: the script blob */
  scriptSha256: Sha.optional(),
  scriptBytes: z.number().int().min(1).max(ENGINE_LIMITS.scriptBytes).optional(),
  /** argv mode: the argument template BEFORE substitution, as a JSON array blob (C8) */
  argsSha256: Sha.optional(),
  argCount: z.number().int().min(0).max(ENGINE_LIMITS.args).optional(),
  inputs: z.record(Name, EngineRecordInputSchema),
  /** graph mode (C9): the media inputs in `-i` order (input k is `[k:v]` / `[k:a]`) */
  graphInputs: z.array(Name).max(ENGINE_LIMITS.inputs).optional(),
  outputs: z.array(EngineOutputSchema).min(1).max(ENGINE_LIMITS.outputs),
  /** which declared output this asset is */
  output: Name,
  recipe: z.union([
    z.object({ id: z.string().regex(/^[a-z0-9.-]{1,48}$/), version: z.number().int().min(1), values: z.record(Name, z.string().max(ENGINE_LIMITS.recipeValueChars)) }).strict(),
    z.object({ id: z.string().regex(/^[a-z0-9.-]{1,48}$/), version: z.number().int().min(1), valuesSha256: Sha }).strict(),
  ]).optional(),
  jobId: z.string().max(64),
  logSha256: Sha,
  seconds: z.number().nonnegative(),
  /** warning codes the run carried (ENGINE_WARNINGS keys' `why`) */
  warnings: z.array(z.string().max(48)).max(16),
}).strict();
export type EngineRecord = z.infer<typeof EngineRecordSchema>;

// ---------------------------------------------------------------- the op (internal; engineOps.ts)
/**
 * apply_engine_result: import every media output of a FINISHED run (each with its engine record) and do what `then` says to the
 * primary one, in ONE transaction, through the shared apply helper (mediaApply.ts applyMediaResult, also used by apply_made_clip).
 * Issued by the server from a finished job, never from caller pixels. Exactly one of place / replaceAssetId / replaceClipId, or none
 * (= library only).
 */
export const ApplyEngineResultArgsSchema = z.object({
  assets: z.array(z.record(z.string(), z.unknown())).min(1).max(ENGINE_LIMITS.outputs).describe('the assets as the server built them from the finished job (AssetSchema without id; each carries provenance.engine)'),
  primary: Name,
  sequenceId: z.string().optional(),
  place: z.object({ start: RT, trackId: z.string().optional(), duration: RT.optional() }).strict().optional(),
  replaceAssetId: z.string().optional(),
  replaceClipId: z.string().optional(),
}).strict();
export type ApplyEngineResultArgs = z.infer<typeof ApplyEngineResultArgsSchema>;
export interface ApplyEngineResultOutput {
  /** output name → asset id (dedup by content hash) */ assetIds: Record<string, string>;
  primaryAssetId: string; deduplicated: boolean;
  trackId?: string; clipId?: string; linkedClipId?: string;
  replacedClipIds?: string[];
  /** linked partners left on the old file because the output cannot serve their track (warning engine_sound_unlinked) */ unlinkedClipIds?: string[];
  /** clips that show the old file on a track the output cannot serve (left as they are) */ skippedClipIds?: string[];
}

// ---------------------------------------------------------------- refusals, job failures, warnings
export interface EngineRow<A extends unknown[], W extends string = string> { code: string; why: W; message: (...a: A) => string; hint: string }
const row = <A extends unknown[], W extends string = string>(code: string, why: W, message: (...a: A) => string, hint: string): EngineRow<A, W> => ({ code, why, message, hint });
/** Refusals of apply_engine_result (OpError codes; `why` in details.why). Hebrew: HE_ENGINES, checked by packages/evals/src/engines-wording.test.ts. */
export const ENGINE_OP_REFUSALS = {
  notBuilt: row('unknown_op', 'engine_not_built', () => 'apply_engine_result: engines are not built in this build yet', 'Nothing was changed. Update the editor and try again.'),
  noRecord: row('incompatible', 'engine_no_record', () => 'this file was not made by an engine run (it has no engine record)', 'Run the engine first (POST …/engines/runs), then apply that job.'),
  noPrimary: row('invalid_args', 'engine_no_primary', (name: string) => `the run has no media output named ${name}`, 'Name one of the run\'s video, audio or picture outputs as primary.'),
  thenKind: row('incompatible', 'engine_then_kind', (kind: string, then: string) => `a ${kind} result cannot be used to ${then}`, 'Choose another output of the run, or keep it in the library only.'),
  oneThen: row('invalid_args', 'engine_one_then', () => 'place, replace a file, or replace a clip: one of them, not several', 'Send one of place, replaceAssetId and replaceClipId, or none to keep it in the library only.'),
  replaceUnused: row('not_found', 'engine_replace_unused', (assetId: string) => `no clip that the result can serve shows the file ${assetId}`, 'Choose a file that is on the timeline on a track of the same kind, or place the result instead.'),
  tooShort: row('out_of_bounds', 'engine_too_short', (clipId: string, frames: number) => `the new file is shorter than clip ${clipId} (it needs ${frames} frames)`, 'Make it again at least as long as the clip, or shorten that clip first.'),
} as const;
/**
 * Why a run fails: FACTS only. Each carries the reason and the next step. `engine_output_needs_conform` is reserved for an argv output
 * whose conform fails; the recommended path (C13) runs the import queue's conform step inside the job before success.
 */
export const ENGINE_JOB_FAILURES = {
  notInstalled: row('engine_not_installed', 'engine_not_installed', (engine: string) => `the engine ${engine} is not installed on this computer`, 'Open Settings › Engines to see where the editor looks for it, then put it there and try again.'),
  notWorking: row('engine_not_working', 'engine_not_working', (engine: string) => `the engine ${engine} is installed but did not answer when asked for its version`, 'Read the line it printed in Settings › Engines; reinstall it or point the editor at a working copy.'),
  modeNotOffered: row('engine_mode', 'engine_mode', (engine: string, mode: string) => `the engine ${engine} does not run in ${mode} mode`, 'Use one of the modes GET /api/v1/engines lists for it.'),
  badPlaceholder: row('engine_bad_placeholder', 'engine_bad_placeholder', (placeholder: string) => `the command names ${placeholder}, which is not an input, an output or a known value`, 'Name a declared input or output ({in:name}, {out:name}) or one of {script} {fonts} {w} {h} {fps} {frames}.'),
  unknownInput: row('engine_unknown_input', 'engine_unknown_input', (name: string) => `the input ${name} names a file that is not in this project, or a font that is not in the catalogue`, 'Use an asset id from get_summary, or a font family from list_catalog.'),
  notEnoughDisk: row('engine_not_enough_disk', 'engine_not_enough_disk', (needMb: number, freeMb: number) => `the run needs about ${needMb} MB of free space and ${freeMb} MB are free`, 'Free some space (Settings › Storage) and run it again.'),
  exit: row('engine_exit', 'engine_exit', (code: number) => `the engine stopped with exit code ${code}`, 'Read the last lines of the run log, fix the command, and run it again.'),
  timeout: row('engine_timeout', 'engine_timeout', (seconds: number) => `the engine ran longer than ${seconds} seconds and was stopped`, 'Give the run more time (seconds) or make the work smaller, then run it again.'),
  outputMissing: row('engine_output_missing', 'engine_output_missing', (name: string) => `the run did not write the declared output ${name}`, 'Check that the command writes {out:name} (or the labelled pad in graph mode), then run it again.'),
  outputInvalid: row('engine_output_invalid', 'engine_output_invalid', (name: string) => `the output ${name} is not a readable file of the declared kind`, 'Read the run log; write the output in a format of its kind (the contract lists them) and run it again.'),
  outputEmpty: row('engine_output_empty', 'engine_output_empty', (name: string) => `the output ${name} is fully transparent: nothing was drawn`, 'Check that the graph draws something and that its colours are not fully transparent, then run it again.'),
  frameCount: row('engine_frame_count', 'engine_frame_count', (name: string, got: number, want: number) => `the output ${name} has ${got} frames instead of ${want}`, 'Fix the length in the command (or the expected frames), then run it again.'),
  alphaMismatch: row('engine_alpha', 'engine_alpha', (name: string, want: boolean) => `the output ${name} ${want ? 'has no transparency' : 'is transparent'}, unlike what was declared`, 'Encode it as declared (transparent: VP9 yuva420p WebM), or change expect.alpha, then run it again.'),
  sameLength: row('engine_same_length', 'engine_same_length', (name: string, of: string) => `the output ${name} is not the length of the input ${of} (within one frame)`, 'Keep the input\'s length in the command, or drop sameLengthAs, then run it again.'),
  needsConform: row('engine_output_needs_conform', 'engine_output_needs_conform', (name: string, reasons: string) => `the output ${name} could not be made ready for editing: ${reasons}`, 'Write a constant frame rate in a common codec (H.264 or VP9), then run it again.'),
  restarted: row('engine_restarted', 'engine_restarted', () => 'stopped by a restart of the editor (a run is never started again on its own)', 'Run it again when you want the result.'),
  canceled: row('engine_canceled', 'engine_canceled', () => 'the run was stopped', 'Run it again when you want the result.'),
  linkRefused: row('engine_link_address', 'engine_link_address', (host: string) => `the address ${host} is this computer or a local-only address`, 'Use the address of the video page on the site itself.'),
  linkFailed: row('engine_link_failed', 'engine_link_failed', () => 'the video site link could not be downloaded (the run log has what yt-dlp said)', 'Check the link in a browser; if the site needs a newer yt-dlp, update it in the tools folder and try again.'),
  linkTooLarge: row('engine_link_too_large', 'engine_link_too_large', (mb: number) => `the download passed the limit of ${mb} MB and was stopped`, 'Raise the download limit in Settings › Connections, or choose a shorter video.'),
} as const;
/** Warnings: the job succeeds; the report, the result card and the Inspector carry them with their numbers. */
export const ENGINE_WARNINGS = {
  scan: row('engine_scan', 'engine_scan', (what: string, at: number) => `the command uses ${what} (at character ${at})`, 'It may still be what you meant; if the result is wrong or touches other files, this is the first place to look. (A text check, not a run.)'),
  path: row('engine_path', 'engine_path', (what: string, at: number) => `the command names a path outside its run folder: ${what} (at character ${at})`, 'Paths are relative to the run folder: in/ for inputs, out/ for outputs. Nothing was stopped.'),
  extraFiles: row('engine_extra_files', 'engine_extra_files', (names: string) => `the run wrote files nobody declared: ${names}`, 'They were not imported. Declare them as outputs if they are wanted.'),
  black: row('engine_black', 'engine_black', (name: string, maxLuma: number) => `the output ${name} is black in every frame (brightest pixel ${maxLuma} of 255)`, 'Kept as made. If you expected a picture, check the graph.'),
  silent: row('engine_silent', 'engine_silent', (name: string, peakDb: string) => `the output ${name} is silent (peak ${peakDb} dBFS)`, 'Kept as made. If you expected sound, check the command.'),
  flash: row('engine_flash', 'engine_flash', (name: string, rate: string, on: 'black' | 'white') => `the output ${name} flashes ${rate} times a second (measured on ${on}), above 3`, 'Slow the changes of light, or keep it if you meant it; the export flash report will list it too.'),
  soundUnlinked: row('engine_sound_unlinked', 'engine_sound_unlinked', (clipIds: string) => `the result has no sound, so the linked sound clips ${clipIds} keep the old file and are no longer linked`, 'Move or remove those sound clips yourself if they should change too.'),
  waited: row('engine_waited', 'engine_waited', (seconds: number) => `the run waited ${seconds} seconds for other work on this computer`, 'Nothing to do; runs take turns on the compute lane.'),
  decimalTime: row('engine_decimal_time', 'engine_decimal_time', (shiftSeconds: string) => `times written as decimal seconds were moved to whole frames (by at most ${shiftSeconds} s)`, 'Nothing to do; write frame numbers to avoid the shift.'),
  conformed: row('engine_conformed', 'engine_conformed', (name: string) => `the output ${name} was converted for editing (constant frame rate)`, 'Nothing to do; the original output is kept with the asset.'),
  siteTerms: row('engine_site_terms', 'engine_site_terms', (host: string) => `${host} has its own terms of use for downloads`, 'Read the line quoted on the asset; the import continued.'),
  linkUnchecked: row('engine_link_unchecked', 'engine_link_unchecked', () => 'yt-dlp makes its own requests; the editor checked only the address you gave', 'Nothing to do for this file.'),
} as const;
/** The table keys (server-side lookups only: engineFail / engineWarn take them). */
export type EngineJobFailureKey = keyof typeof ENGINE_JOB_FAILURES;
export type EngineWarningKey = keyof typeof ENGINE_WARNINGS;
/**
 * `why` ON THE WIRE (report, 202 answers, apply answers, MCP) is the row's CODE (engine_waited, engine_exit), the same spelling as the
 * REST error codes; never the table key (integration, 2026-12-01: one spelling for the server, the MCP answers and the result card).
 */
export type EngineJobFailure = (typeof ENGINE_JOB_FAILURES)[EngineJobFailureKey]['why'];
export type EngineWarning = (typeof ENGINE_WARNINGS)[EngineWarningKey]['why'];
/** The wire code of a warning or failure key. */
export const engineWarningCode = <K extends EngineWarningKey>(k: K): (typeof ENGINE_WARNINGS)[K]['why'] => ENGINE_WARNINGS[k].why;
export const engineFailureCode = <K extends EngineJobFailureKey>(k: K): (typeof ENGINE_JOB_FAILURES)[K]['why'] => ENGINE_JOB_FAILURES[k].why;

/** REST error codes of the engine routes (route stubs answer 501 notBuilt until W1/W2 build them). */
export const ENGINE_API = {
  notBuilt: { status: 501, code: 'engine_not_built', message: 'engines are not built in this version yet', hint: 'Nothing was changed. Update the editor and try again.' },
  guarded: { status: 403, code: 'engines_guarded', message: 'engines are closed to agents in guarded mode', hint: 'Ask the owner to run it from the editor, or to switch the server to open mode (Settings › Access).' },
  agentsPaused: { status: 403, code: 'engine_agents_paused', message: 'agents are paused in this project, so engines do not run for them', hint: 'Ask the owner to resume agents, then try again.' },
  busy: { status: 429, code: 'engine_busy', message: 'too many engine runs are waiting already', hint: 'Wait for a run to finish (GET …/engines/runs/:jobId), then try again.' },
  unknownEngine: { status: 404, code: 'engine_unknown', message: 'no engine of that name in this editor', hint: 'List the engines with GET /api/v1/engines.' },
  unknownRecipe: { status: 404, code: 'engine_unknown_recipe', message: 'no built-in recipe of that name', hint: 'List the recipes with GET /api/v1/engines/recipes.' },
  jobNotFound: { status: 404, code: 'engine_job_not_found', message: 'no such engine run in this project', hint: 'List jobs with GET /api/v1/projects/:id/jobs.' },
  jobNotDone: { status: 409, code: 'engine_job_not_done', message: 'the engine run has not finished successfully', hint: 'Wait until it has succeeded (GET …/engines/runs/:jobId).' },
  alreadyApplied: { status: 409, code: 'engine_already_applied', message: 'this run\'s result was already brought into the project', hint: 'Use the asset it made (the run report names it).' },
  noOutput: { status: 404, code: 'engine_no_output', message: 'the run has no output or still of that name', hint: 'Read the run report for its outputs.' },
  noRecipe: { status: 404, code: 'engine_no_recipe', message: 'this file was not made by an engine run', hint: 'Only files made by an engine can be edited and made again.' },
  notYours: { status: 403, code: 'engine_not_yours', message: 'this run was started by another credential', hint: 'Read and apply your own runs; the owner\'s session sees all of them.' },
  badRequest: { status: 422, code: 'engine_bad_request', message: 'the run cannot start as sent', hint: 'Fix what details.problems lists and send it again.' },
} as const;
export type EngineApiKey = keyof typeof ENGINE_API;

// ---------------------------------------------------------------- wire types of the routes (W1/W2 build; stubs answer 501)
export type EngineStage = 'queued' | 'staging' | 'running' | 'checking' | 'importing' | 'done';
/** One output of a finished run, before it is applied (the job row holds it; jobPins keeps its blobs). */
export interface EngineRunOutput { name: string; kind: EngineOutputKind; sha256: string; bytes: number;
  /** what describeMedia read (frames, size, alpha, sound), with the measured numbers of the checks */ meta?: Record<string, unknown>;
  /** stills (first, middle, last) of a picture output, as blob hashes */ stills?: string[] }
/** GET …/engines/runs/:jobId */
export interface EngineJobReport {
  jobId: string; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'; stage: EngineStage;
  engine: string; mode: EngineMode; name: string; submittedBy: string;
  progress: { frame?: number; outTimeSeconds?: number; elapsedSeconds: number } | null;
  /** seconds spent waiting for the compute lane (one sample) */ waitedSeconds?: number;
  outputs?: EngineRunOutput[];
  warnings: { why: EngineWarning; message: string; at?: number }[];
  failure?: { why: EngineJobFailure; message: string; hint: string; logTail?: string[] };
  logSha256?: string;
  /** set once applied */ appliedAssetIds?: Record<string, string>;
  /** what `then` came to (the job applies itself as the submitter when it succeeds) */
  autoApply?: { status: 'waiting' } | { status: 'applied'; revision?: number } | { status: 'refused'; error: { code: string; message: string; hint?: string } };
  /** one sample of the engine's wall time on this machine; the checks are timed apart */ seconds?: number; checkSeconds?: number;
}
/** The state of an engine in words (GET /api/v1/engines; Settings › «מנועים»). */
export type EngineState = 'ready' | 'not_installed' | 'not_working' | 'planned' | 'test_only';
export interface EngineInfo {
  id: string; title: { he: string; en: string }; state: EngineState;
  version?: string; path?: string; sha256?: string;
  /** the line it printed when it did not work */ problem?: string;
  /** where the editor looks for it (configured path or PATH) */ looksAt?: string;
  licence: { name: string; url: string; readAt: string | null; note: { he: string; en: string } };
  modes: EngineMode[]; outputs: EngineOutputKind[];
}
/** A built-in recipe (GET /api/v1/engines/recipes). `request` shows the run it expands to ({value:<key>} marks a field). */
export interface EngineRecipeInfo {
  id: string; version: number; engine: string; mode: EngineMode;
  name: { he: string; en: string }; description: { he: string; en: string };
  fields: { key: string; kind: 'text' | 'colour' | 'number'; label: { he: string; en: string }; default: string; min?: number; max?: number }[];
  inputs: { name: string; kind: 'video' | 'audio' | 'picture' | 'text'; label: { he: string; en: string } }[];
  request: EngineRunRequest;
}
/** GET …/engines/assets/:assetId/recipe: the run request rebuilt from provenance.engine and its blobs, for a re-make. */
export interface EngineAssetRecipe { assetId: string; record: EngineRecord; request: EngineRunRequest; /** inputs whose file is no longer in the project */ missingInputs: string[] }

// ---------------------------------------------------------------- yt-dlp (the first external program, round 1: detected only)
/**
 * The fixed command of a link import (server-built; the caller never adds arguments). W2 checks every flag against `yt-dlp --help` of
 * the detected version on the laptop (integration row); flags read in yt-dlp's README on 2026-11-26 (sources-research.md B1). `{max}`
 * is the download limit in bytes (sourcesMaxBytes), `{ffmpeg}` the absolute path detect found, `{url}` the page address. The runner
 * also watches out/ and kills the tree at the limit (`--max-filesize` acts only when the size is known in advance; sources-verify (d)).
 */
export const YTDLP_ARGV = [
  '--ignore-config', '--no-cache-dir', '--no-playlist', '--use-extractors', 'default,-generic', '--no-exec', '--restrict-filenames',
  '--newline', '--max-filesize', '{max}', '--ffmpeg-location', '{ffmpeg}', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4',
  '--write-info-json', '-o', 'out/media.%(ext)s', '--', '{url}',
] as const;
/** YouTube's terms, quoted once in the import's result (sources-research.md B2, read 2026-11-26); the import continues (C: "then it continues"). */
/** YouTube's terms line (the same text as core sourcesContract.ts SOURCE_TERMS['youtube.download'], which the source record names). */
export const YTDLP_TERMS = {
  termId: 'youtube.download',
  host: 'youtube.com', url: 'https://www.youtube.com/t/terms', readOn: '2026-11-26',
  quote: 'You are not allowed to: access, reproduce, download, distribute, transmit, broadcast, display, sell, license, alter, modify or otherwise use any part of the Service or any Content except: (a) as expressly authorized by the Service; or (b) with prior written permission from YouTube and, if applicable, the respective rights holders',
} as const;

// ---------------------------------------------------------------- pure functions (signatures; bodies by the builders)
export class EngineNotBuiltError extends Error {
  readonly code = 'engine_not_built' as const;
  constructor(readonly fn: string) { super(`${fn}: engines are not built in this build yet`); }
}
/** Whether each part is built (flipped by the builders and the integrator). */
export const ENGINE_BUILT = { runner: true, op: true, check: true, routes: true, recipes: true, link: true, ui: true } as const;
