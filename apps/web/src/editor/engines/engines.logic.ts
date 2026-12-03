/**
 * Pure logic of «מנועים» in the interface (wave 8 engines, W3): the custom command box to a run request, recipe fields and requests,
 * polling a run, the progress line, failure and warning words with their numbers (read back from the contract's English messages),
 * the recent-runs registry, and the Inspector's re-make request. No DOM; tested in engines.logic.test.ts against labelled fakes.
 */
import { replaceableClips, ENGINE_JOB_FAILURES, ENGINE_LIMITS, ENGINE_NAME_RE, ENGINE_WARNINGS, type EngineJobReport, type EngineOutput, type EngineRunOutput, type EngineRecipeInfo, type EngineRecipeRunRequest, type EngineRunRequest, type ProjectDocument } from '@pulseframe/core';
import { translateRefusal, type Lang } from '@pulseframe/i18n';
import { enginesParts, enginesT, type EnginesVars, type Part } from './engines.strings.ts';

export const POLL_MS = 1500;
const HEX = /^#[0-9a-fA-F]{6}$/;

// ---------------------------------------------------------------- time and progress
/** 7 → «00:07», 3725 → «1:02:05». */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${two(m)}:${two(r)}`;
}
const engineTitle = (id: string): string => (id === 'ffmpeg' ? 'FFmpeg' : id === 'yt-dlp' ? 'yt-dlp' : id);

/** «FFmpeg רץ · 00:07 · פריים 140», without the frame when the engine reports none; the stage's own word before and after running. */
export function progressParts(r: EngineJobReport | null, lang: Lang): Part[] {
  if (!r) return enginesParts(lang, 'ui.starting', {});
  if (r.status === 'queued' || r.stage === 'queued') return enginesParts(lang, 'ui.queued', {});
  if (r.stage === 'staging') return enginesParts(lang, 'ui.stage.staging', {});
  if (r.stage === 'checking') return enginesParts(lang, 'ui.stage.checking', {});
  if (r.stage === 'importing') return enginesParts(lang, 'ui.stage.importing', {});
  const p = r.progress;
  const engine = engineTitle(r.engine);
  if (!p) return enginesParts(lang, 'progress.time', { engine, time: clock(0) });
  const time = clock(p.elapsedSeconds);
  return p.frame !== undefined ? enginesParts(lang, 'progress', { engine, time, frame: p.frame }) : enginesParts(lang, 'progress.time', { engine, time });
}
export { partsText } from './engines.strings.ts';

// ---------------------------------------------------------------- polling
export interface PollDeps {
  report: () => Promise<EngineJobReport>;
  sleep: (ms: number) => Promise<void>;
  onReport: (r: EngineJobReport) => void;
  stopped: () => boolean;
}
/** Poll the run: one question at once, POLL_MS apart, until it is succeeded, failed or canceled (or `stopped`). */
export async function pollRun(d: PollDeps): Promise<EngineJobReport | null> {
  for (;;) {
    if (d.stopped()) return null;
    const r = await d.report();
    if (d.stopped()) return null;
    d.onReport(r);
    // a succeeded run with a `then` is applied by the server's watcher just after: ask again while that is still waiting
    if ((r.status === 'succeeded' && r.autoApply?.status !== 'waiting') || r.status === 'failed' || r.status === 'canceled') return r;
    await d.sleep(POLL_MS);
  }
}

// ---------------------------------------------------------------- the custom command
/** Shell-like split: spaces separate, '…' and "…" group (quotes dropped), a backslash keeps the next character. Null when a quote is left open. */
export function splitCommand(text: string): string[] | null {
  const out: string[] = [];
  let cur = '', has = false, q: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) { if (c === q) q = null; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (c === '\\' && i + 1 < text.length && /["'\\ ]/.test(text[i + 1]!)) { cur += text[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has || cur) { out.push(cur); cur = ''; has = false; } continue; }
    cur += c; has = true;
  }
  if (q) return null;
  if (has || cur) out.push(cur);
  return out;
}
export type CustomKind = 'video' | 'audio' | 'image';
const KIND_EXT: Record<CustomKind, string> = { video: 'mp4', audio: 'wav', image: 'png' };
export interface CustomDraft { text: string; kind: CustomKind; seconds: number; clipAssetId: string | null; name: string }
export type CustomResult = { ok: true; request: EngineRunRequest } | { ok: false; problems: { key: string; vars?: EnginesVars }[] };

/** The run request of the custom command box (ffmpeg, argv): `{out:name}` declares an output of the chosen kind, `{in:clip}` is the selected clip. */
export function customRequest(d: CustomDraft): CustomResult {
  const problems: { key: string; vars?: EnginesVars }[] = [];
  if (!d.text.trim()) return { ok: false, problems: [{ key: 'ui.customEmpty' }] };
  const args = splitCommand(d.text);
  if (!args) return { ok: false, problems: [{ key: 'ui.customQuote' }] };
  const outs: string[] = [], ins: string[] = [];
  for (const a of args) {
    for (const m of a.matchAll(/\{out:([^}]*)\}/g)) if (!outs.includes(m[1]!)) outs.push(m[1]!);
    for (const m of a.matchAll(/\{in:([^}]*)\}/g)) if (!ins.includes(m[1]!)) ins.push(m[1]!);
  }
  if (outs.length === 0) problems.push({ key: 'ui.customNeedsOut' });
  if (outs.length > ENGINE_LIMITS.outputs) problems.push({ key: 'ui.customNeedsOut' });
  for (const n of [...outs, ...ins]) if (!ENGINE_NAME_RE.test(n)) problems.push({ key: 'ui.customUnknownIn', vars: { name: n } });
  for (const n of ins) if (n !== 'clip' && ENGINE_NAME_RE.test(n)) problems.push({ key: 'ui.customUnknownIn', vars: { name: n } });
  if (ins.includes('clip') && !d.clipAssetId) problems.push({ key: 'ui.customNoClip' });
  if (args.length > ENGINE_LIMITS.args) problems.push({ key: 'ui.customEmpty' });
  if (problems.length) return { ok: false, problems };
  const outputs: EngineOutput[] = outs.map((name) => ({ name, kind: d.kind, ext: KIND_EXT[d.kind] }));
  return {
    ok: true,
    request: {
      engine: 'ffmpeg', mode: 'argv', args, outputs, name: (d.name || 'ffmpeg').slice(0, 80),
      ...(ins.includes('clip') && d.clipAssetId ? { inputs: { clip: { assetId: d.clipAssetId } } } : {}),
      ...(d.seconds >= ENGINE_LIMITS.minSeconds ? { seconds: Math.min(ENGINE_LIMITS.maxSeconds, Math.floor(d.seconds)) } : {}),
    },
  };
}

// ---------------------------------------------------------------- recipes
type RecipeField = EngineRecipeInfo['fields'][number];
export function recipeDefaults(r: EngineRecipeInfo): Record<string, string> { return Object.fromEntries(r.fields.map((f) => [f.key, f.default])); }
/** Why a value does not fit its field (words key and vars), or null. */
export function fieldProblem(f: RecipeField, value: string): { key: string; vars: EnginesVars } | null {
  if (f.kind === 'colour') return HEX.test(value) ? null : { key: 'ui.invalidColour', vars: {} };
  if (f.kind === 'number') {
    const n = Number(value), min = f.min ?? -1e9, max = f.max ?? 1e9;
    return value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? null : { key: 'ui.invalidNumber', vars: { min, max } };
  }
  return value.length <= ENGINE_LIMITS.recipeValueChars ? null : { key: 'ui.invalidLong', vars: { max: ENGINE_LIMITS.recipeValueChars } };
}
export function fieldProblems(r: EngineRecipeInfo, values: Record<string, string>, lang: Lang): string[] {
  const t = enginesT(lang);
  const out: string[] = [];
  for (const f of r.fields) {
    const p = fieldProblem(f, values[f.key] ?? '');
    if (p) out.push(t('ui.invalid', { label: f.label[lang], why: t(p.key, p.vars) }));
  }
  return out;
}
/** The media inputs of a recipe that the selected clip must serve (every non-text input takes it) and the one text input. */
export function recipeNeeds(r: EngineRecipeInfo): { media: string[]; text: string | null } {
  return { media: r.inputs.filter((i) => i.kind !== 'text').map((i) => i.name), text: r.inputs.find((i) => i.kind === 'text')?.name ?? null };
}
/** What stops a recipe from running now, as words keys (empty when it can run). */
export function recipeBlockers(r: EngineRecipeInfo, ctx: { clipAssetId: string | null; text: string }, lang: Lang): { key: string; vars?: EnginesVars }[] {
  const out: { key: string; vars?: EnginesVars }[] = [];
  const needs = recipeNeeds(r);
  if (needs.media.length && !ctx.clipAssetId) out.push({ key: 'ui.inputMissing', vars: { label: r.inputs.find((i) => i.kind !== 'text')?.label[lang] ?? '' } });
  if (needs.text && !ctx.text.trim()) out.push({ key: 'ui.inputMissing', vars: { label: r.inputs.find((i) => i.kind === 'text')?.label[lang] ?? '' } });
  return out;
}
export function recipeRequest(r: EngineRecipeInfo, d: { values: Record<string, string>; clipAssetId: string | null; text: string; seconds?: number; name: string }): EngineRecipeRunRequest {
  const needs = recipeNeeds(r);
  const values: Record<string, string> = {};
  for (const f of r.fields) values[f.key] = d.values[f.key] ?? f.default;
  return {
    recipe: { id: r.id, values },
    ...(needs.media.length && d.clipAssetId ? { inputs: Object.fromEntries(needs.media.map((n) => [n, { assetId: d.clipAssetId! }])) } : {}),
    ...(needs.text ? { text: d.text } : {}),
    name: d.name.slice(0, 80),
    ...(d.seconds && d.seconds >= ENGINE_LIMITS.minSeconds ? { seconds: Math.floor(d.seconds) } : {}),
  };
}

// ---------------------------------------------------------------- the words of failures and warnings, with their numbers
const FAIL_ARGS: Record<string, string[]> = {
  engine_not_installed: ['engine'], engine_not_working: ['engine'], engine_mode: ['engine', 'mode'], engine_bad_placeholder: ['placeholder'], engine_unknown_input: ['name'],
  engine_not_enough_disk: ['need', 'free'], engine_exit: ['code'], engine_timeout: ['s'], engine_output_missing: ['name'], engine_output_invalid: ['name'], engine_output_empty: ['name'],
  engine_frame_count: ['name', 'got', 'want'], engine_alpha: ['name', 'want'], engine_same_length: ['name', 'of'], engine_output_needs_conform: ['name', 'reasons'],
  engine_link_address: ['host'], engine_link_too_large: ['mb'],
};
const WARN_ARGS: Record<string, string[]> = {
  engine_scan: ['what', 'at'], engine_path: ['what', 'at'], engine_extra_files: ['names'], engine_black: ['name', 'max'], engine_silent: ['name', 'db'], engine_flash: ['name', 'rate', 'on'],
  engine_sound_unlinked: ['clips'], engine_waited: ['s'], engine_decimal_time: ['s'], engine_conformed: ['name'], engine_site_terms: ['host'],
};
const S0 = '\u0001', S1 = '\u0002';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
type Row = { message: (...a: never[]) => string };
/** A regex that reads the variables back out of a row's English message (the row built with marker arguments, so it can never drift from the contract). */
function readerOf(row: Row, names: string[]): RegExp {
  const msg = (row.message as unknown as (...a: string[]) => string)(...names.map((_, i) => `${S0}${i}${S1}`));
  let src = '', last = 0;
  for (const m of msg.matchAll(new RegExp(`${S0}(\\d+)${S1}`, 'g'))) { src += esc(msg.slice(last, m.index)) + '(.+?)'; last = m.index + m[0].length; }
  return new RegExp(`^${src}${esc(msg.slice(last))}$`, 's');
}
const failReaders = new Map<string, RegExp>(), warnReaders = new Map<string, RegExp>();
for (const r of Object.values(ENGINE_JOB_FAILURES)) failReaders.set(r.why, readerOf(r as unknown as Row, FAIL_ARGS[r.why] ?? []));
for (const r of Object.values(ENGINE_WARNINGS)) warnReaders.set(r.why, readerOf(r as unknown as Row, WARN_ARGS[r.why] ?? []));

/** The variables of a server message of a row, by the row's argument names; null when the message does not fit (then the server's own words are shown). */
export function readVars(kind: 'fail' | 'warn', why: string, message: string): EnginesVars | null {
  const re = (kind === 'fail' ? failReaders : warnReaders).get(why);
  const names = (kind === 'fail' ? FAIL_ARGS : WARN_ARGS)[why] ?? [];
  const m = re?.exec(message);
  if (!m) return names.length === 0 && re ? {} : null;
  return Object.fromEntries(names.map((n, i) => [n, m[i + 1]!]));
}
/** `why` on the wire is the row's code (engine_waited, core EngineWarning); a table key (waited) from an older row is still read. */
const codeOf = (kind: 'fail' | 'warn', why: string): string => ((kind === 'fail' ? ENGINE_JOB_FAILURES : ENGINE_WARNINGS) as Record<string, { why: string }>)[why]?.why ?? why;
function line(kind: 'fail' | 'warn', why0: string, message: string, lang: Lang): string {
  const why = codeOf(kind, why0);
  const t = enginesT(lang);
  const key = `engines.${kind}.${why}`;
  if (t(key) === key) return message;
  const vars = readVars(kind, why, message);
  if (!vars) return message;
  if (typeof vars.on === 'string') vars.on = t(`on.${vars.on}`);
  const out = t(key, vars);
  return /\{\w+\}/.test(out) ? message : out;
}
export const warningText = (w: { why: string; message: string }, lang: Lang): string => line('warn', w.why, w.message, lang);
export function failureText(f: { why: string; message: string; hint?: string }, lang: Lang): string {
  const own = line('fail', f.why, f.message, lang);
  return own === f.message && lang === 'en' && f.hint ? `${f.message}. ${f.hint}` : own;
}
export const stoppedByRestart = (f: { why: string } | undefined): boolean => !!f && codeOf('fail', f.why) === 'engine_restarted';

/** True when a refused call is the 501 of a server that does not build engines yet: the honest setup line, not an error. */
export const isNotBuilt = (e: unknown): boolean => (e as { code?: string })?.code === 'engine_not_built' || (e as { status?: number })?.status === 501;
/** The text of a failed call: the setup line for 501, else the server's refusal in Hebrew when it has one (each carries the next step), else its words and hint. */
export function errorText(e: unknown, lang: Lang): string {
  if (isNotBuilt(e)) return enginesT(lang)('ui.notBuilt');
  const m = e instanceof Error ? e.message : String(e);
  const hint = (e as { hint?: string })?.hint;
  return translateRefusal(lang, m) ?? (hint ? `${m}. ${hint}` : m);
}

// ---------------------------------------------------------------- the report's lines
const fmt = (n: number) => String(Math.round(n * 100) / 100);
/**
 * The numbers the card shows, read from what the runner writes for each output (server engines/job.ts runEngine):
 * `meta = { ext, mime, checks, describe, conform? }` — `describe` is what describeMedia read (video / image width and height, duration
 * as an exact rational), `checks` the measured numbers (decodedFrames, alpha, maxLuma, maxAlpha, peakDb, …). Nothing else is guessed.
 */
export function readOutputMeta(meta: Record<string, unknown> | undefined): { width?: number; height?: number; frames?: number; seconds?: number; alpha?: boolean } {
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const checks = obj(meta?.checks), describe = obj(meta?.describe);
  const pic = obj(describe.video ?? describe.image);
  const d = obj(describe.duration);
  const value = typeof d.value === 'string' && /^-?\d+$/.test(d.value) ? Number(d.value) : undefined, scale = num(d.timescale);
  const out: { width?: number; height?: number; frames?: number; seconds?: number; alpha?: boolean } = {};
  if (num(pic.width) !== undefined) out.width = num(pic.width)!;
  if (num(pic.height) !== undefined) out.height = num(pic.height)!;
  if (num(checks.decodedFrames) !== undefined) out.frames = num(checks.decodedFrames)!;
  if (value !== undefined && scale) out.seconds = value / scale; // shown rounded to 0.01 s; never stored
  if (typeof checks.alpha === 'boolean') out.alpha = checks.alpha;
  return out;
}
/** The measured numbers of a finished run: per output size and frames or length, transparency, the engine's time and the checks' time (each one sample). */
export function checkLines(r: EngineJobReport, lang: Lang): { key: string; parts: Part[] }[] {
  const out: { key: string; parts: Part[] }[] = [];
  const add = (key: string, tpl: string, vars: EnginesVars) => out.push({ key, parts: enginesParts(lang, tpl, vars) });
  // an output is named in words (the recipe's own output id, such as "wave", is an internal name; visual audit round 2)
  const outs = r.outputs ?? [];
  const named = outs.map((_, i) => (outs.length === 1 ? enginesT(lang)('ui.outputOne') : enginesT(lang)('ui.outputN').replace('{n}', String(i + 1))));
  for (const [i, o0] of outs.entries()) {
    const o = { ...o0, name: named[i]! };
    const m = readOutputMeta(o0.meta);
    if (m.width !== undefined && m.height !== undefined && m.frames !== undefined) add(`out-${o.name}`, 'ui.checkOutput', { name: o.name, w: m.width, h: m.height, frames: m.frames });
    else if (o.kind === 'audio' && m.seconds !== undefined) add(`out-${o.name}`, 'ui.checkOutputAudio', { name: o.name, sec: fmt(m.seconds) });
    if (m.alpha !== undefined) add(`alpha-${o.name}`, 'ui.checkAlpha', { name: o.name, yes: enginesT(lang)(m.alpha ? 'ui.yes' : 'ui.no') });
  }
  if (r.seconds !== undefined) add('time', 'check.time', { s: fmt(r.seconds) });
  if (r.checkSeconds !== undefined) add('checks', 'check.checks', { s: fmt(r.checkSeconds) });
  if (r.waitedSeconds) add('waited', 'ui.checkWaited', { s: fmt(r.waitedSeconds) });
  return out;
}
export function warningLines(r: EngineJobReport, lang: Lang, fromStart: { why: string; message: string }[] = []): string[] {
  const out = r.warnings.map((w) => warningText(w, lang));
  for (const w of fromStart) { const s = warningText(w, lang); if (!out.includes(s)) out.push(s); }
  return out;
}
/** The kind of a run that the result card can apply: a media output exists. */
export const primaryOutput = (r: EngineJobReport) => r.outputs?.find((o) => o.kind !== 'json');

/** How many clips of the document show a file (all sequences): «החלפה בציר» is offered only when this is above zero. */
export function clipsUsing(doc: Pick<ProjectDocument, 'sequences'>, assetId: string): number {
  let n = 0;
  for (const s of Object.values(doc.sequences)) for (const tr of s.tracks) for (const c of tr.clips) if (c.type === 'media' && c.assetId === assetId) n++;
  return n;
}

/**
 * Whether «החלפה בציר» is offered for this output: the core rule (replaceableClips, the one apply_engine_result runs on) decides what the
 * output can serve. `none`: no clip shows the file; `kind`: clips show it, but only on tracks this output cannot serve (a waveform
 * picture made from a sound clip), which the op would refuse.
 */
export type ReplaceOffer = { offer: true } | { offer: false; why: 'none' | 'kind' };
export function replaceOffer(doc: Pick<ProjectDocument, 'sequences'> | null | undefined, output: EngineRunOutput | undefined, assetId: string | null): ReplaceOffer {
  if (!output || !assetId || !doc) return { offer: false, why: 'none' };
  const d = (output.meta as { describe?: { video?: unknown; image?: unknown; audio?: unknown } } | undefined)?.describe;
  const shape = { kind: output.kind === 'json' ? 'video' : output.kind, video: d ? d.video : output.kind === 'video' ? {} : undefined, image: d ? d.image : output.kind === 'image' ? {} : undefined, audio: d ? d.audio : output.kind === 'audio' ? {} : undefined };
  const { served } = replaceableClips(doc, shape as never, assetId);
  if (served.length > 0) return { offer: true };
  return { offer: false, why: clipsUsing(doc, assetId) > 0 ? 'kind' : 'none' };
}

// ---------------------------------------------------------------- recent runs (this tab's runs and the ones the event stream reports)
export interface RecentRun { jobId: string; projectId: string; name: string; engine: string; status: EngineJobReport['status']; submittedBy?: string; at: number }
let recent: RecentRun[] = [];
const listeners = new Set<() => void>();
export const RECENT_MAX = 20;
export const recentRuns = (): RecentRun[] => recent;
export const subscribeRecent = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
/** Put or update a run (newest first, at most RECENT_MAX). The snapshot array changes identity only when something changed. */
export function rememberRun(run: Omit<RecentRun, 'at'> & { at?: number }): void {
  const old = recent.find((r) => r.jobId === run.jobId);
  const next: RecentRun = { ...old, ...run, at: run.at ?? old?.at ?? Date.now() };
  if (old && old.status === next.status && old.name === next.name && old.submittedBy === next.submittedBy) return;
  recent = [next, ...recent.filter((r) => r.jobId !== run.jobId)].sort((a, b) => b.at - a.at).slice(0, RECENT_MAX);
  for (const l of listeners) l();
}
/**
 * The join for the web store: `onJobEvent` calls this for every job event whose type is 'engine.run', so runs agents started appear in
 * «הרצות אחרונות». Reads only what the event carries; nothing is guessed.
 */
export function noteEngineJob(e: { id: string; type: string; status: string; projectId?: string; name?: string; engine?: string; actor?: string }): void {
  if (e.type !== 'engine.run') return;
  const status = (['queued', 'running', 'succeeded', 'failed', 'canceled'] as const).find((s) => s === e.status);
  if (!status) return;
  rememberRun({ jobId: e.id, projectId: e.projectId ?? '', name: e.name ?? e.id, engine: e.engine ?? 'ffmpeg', status, ...(e.actor ? { submittedBy: e.actor } : {}) });
}
export function resetRecent(): void { recent = []; for (const l of listeners) l(); }
export const isAgentActor = (a: string | undefined): boolean => !!a && /^agent[:.]/.test(a);

// ---------------------------------------------------------------- Inspector re-make
/** The re-make request: the stored request with the (possibly edited) script, replacing every use of the old file when it finishes. */
export function remakeRequest(request: EngineRunRequest, assetId: string, script: string | undefined): EngineRunRequest {
  const { then: _then, ...rest } = request;
  return { ...rest, ...(script !== undefined && request.mode !== 'argv' ? { script } : {}), then: { replaceAssetId: assetId } };
}
export const scriptOf = (r: EngineRunRequest): string => r.script ?? (r.args ? r.args.join('\n') : '');
