/**
 * What the «שמירת הסרט כתבנית» interface decides (wave 8 owntemplate, builder W3), apart from the components so it can be tested without
 * a browser: whether the film has shots to save, the lists of the report as rows with their times, the schematic's geometry, the
 * stale-preview answer, and the words. Pure: nothing here keeps project state and nothing reads a clip's text (the schematic and the
 * lists read the server's summary and report only).
 */
import { dictionaries, type Key } from '@pulseframe/i18n';
import type { OwnClipVerdict, OwnKeptKind, OwnNotKeptCode, OwnSchematic, OwnTemplatePreviewAnswer, OwnTemplateReport, ProjectDocument } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

type Lang = 'he' | 'en';

/** The words of a key in the interface language, `{name}` placeholders filled. A missing key shows the key (never an empty string). */
export function say(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const raw = (dictionaries[lang] as Record<string, string>)[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
}
export const sayKey = (lang: Lang, key: Key, vars: Record<string, string | number> = {}) => say(lang, key, vars);

// ---------- the button ----------
/** Shots of the main sequence: media clips on a picture track whose file has a picture. The server counts again at save (409 nothing_to_save). */
export function shotCount(doc: ProjectDocument | null): number {
  const seq = doc?.sequences[doc.mainSequenceId];
  if (!doc || !seq) return 0;
  let n = 0;
  for (const t of seq.tracks) {
    if (t.kind !== 'video') continue;
    for (const c of t.clips) {
      if (c.type !== 'media') continue;
      const a = doc.assets[c.assetId];
      if (a && (a.video || a.image)) n++;
    }
  }
  return n;
}

// ---------- times ----------
/** m:ss of a timeline frame at the project's rate (whole seconds, rounded down): "0:12". Integers only. */
export function frameClock(frame: number, rate: { num: number; den: number }): string {
  const f = Math.max(0, Math.trunc(frame));
  const seconds = Math.floor((f * rate.den) / rate.num);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// ---------- the report as rows ----------
export interface CarriedRow { kind: OwnKeptKind; count: number; text: string }
export interface NotKeptRow { code: OwnNotKeptCode; count: number; text: string; times: string[]; /** more places than the report lists (it lists at most 20) */ more: number }
export interface ReportRows {
  carried: CarriedRow[];
  notKept: NotKeptRow[];
  /** Clips the report puts in no list or in two: empty when the report is whole. The dialog says so rather than hiding it. */
  problems: string[];
  /** The numbers behind the two lists: every clip is in exactly one of them. */
  split: { kept: number; notKept: number; total: number };
}
/** The kept lines carry their count as {n}; `music_style` has none. */
export function reportRows(lang: Lang, report: OwnTemplateReport, rate: { num: number; den: number }): ReportRows {
  const carried = report.kept.filter((k) => k.count > 0 || k.kind === 'music_style').map((k) => ({ kind: k.kind, count: k.count, text: say(lang, `owntemplate.kept.${k.kind}`, { n: k.count }) }));
  const notKept = report.notKept.map((r) => ({
    code: r.code, count: r.count, text: say(lang, `owntemplate.notKept.${r.code}`, { n: r.count }),
    times: [...new Set(r.atFrames.map((f) => frameClock(f, rate)))],
    more: Math.max(0, r.count - r.atFrames.length),
  }));
  const seen = new Map<string, number>();
  for (const v of report.clips) seen.set(v.clipId, (seen.get(v.clipId) ?? 0) + 1);
  const problems = [...seen].filter(([, n]) => n !== 1).map(([id, n]) => `clip ${id} is in ${n} lists`);
  const kept = report.clips.filter((v: OwnClipVerdict) => v.kept).length;
  return { carried, notKept, problems, split: { kept, notKept: report.clips.length - kept, total: report.clips.length } };
}

// ---------- the origin line, music line, cuts line ----------
export function originLine(lang: Lang, o: { bpm: number | null; beats: number; seconds: number }): string {
  const seconds = Math.round(o.seconds * 10) / 10;
  return o.bpm === null ? say(lang, 'owntemplate.originNoBpm', { beats: o.beats, seconds }) : say(lang, 'owntemplate.origin', { bpm: Math.round(o.bpm * 10) / 10, beats: o.beats, seconds });
}
/** The summary's own facts: the origin is `summary.own` (axis, bpm) with the template's own seconds and slot beats; null when it has none. */
export function cutsCloseLine(lang: Lang, report: OwnTemplateReport): string | null {
  return report.cutsClose ? say(lang, 'owntemplate.cutsClose', { n: report.cutsClose.atFrames.length }) : null;
}
/** Why the film is kept in frames (never shown for beats). */
export const axisLine = (lang: Lang, report: Pick<OwnTemplateReport, 'axis' | 'axisReason'>): string =>
  report.axis === 'frames' && report.axisReason ? `${say(lang, 'owntemplate.axis.frames')}: ${say(lang, `owntemplate.axis.${report.axisReason}`)}` : say(lang, `owntemplate.axis.${report.axis}`);

// ---------- the schematic ----------
export interface SchematicBlock { x: number; w: number; accept: 'video' | 'image' | 'any'; index: number }
export interface SchematicBar { x: number; w: number }
export interface SchematicTick { x: number; tall: boolean }
export interface SchematicGeometry {
  width: number; total: number;
  blocks: SchematicBlock[]; texts: SchematicBar[]; looks: SchematicBar[]; ticks: SchematicTick[];
}
/** The strip's length in its own units: the end of the last slot (slots follow the lead), title and look bars included. */
export function schematicTotal(s: OwnSchematic): number {
  let end = s.lead;
  for (const b of s.slots) end += b.len;
  for (const b of [...s.texts, ...s.looks]) end = Math.max(end, b.to);
  return Math.max(1, end);
}
/**
 * Where everything is drawn in a strip `width` wide: blocks proportional to the slot length (a small gap is drawn inside the block,
 * not taken out of the length), ticks at every meter of the axis (taller at every `meter`-th when the axis is beats: bar starts).
 * `meter` is beats per bar for ticks and frames per second-ish unit never guessed: on a frames axis the ticks are every `meter`
 * frames as the summary gives it (0 = none).
 */
export function schematicGeometry(s: OwnSchematic, width: number): SchematicGeometry {
  const total = schematicTotal(s);
  const px = (u: number) => (u / total) * width;
  const blocks: SchematicBlock[] = [];
  let at = s.lead;
  s.slots.forEach((b, i) => { blocks.push({ x: px(at), w: Math.max(1, px(b.len)), accept: b.accept, index: i + 1 }); at += b.len; });
  const bar = (b: { from: number; to: number }): SchematicBar => ({ x: px(b.from), w: Math.max(1, px(Math.max(0, b.to - b.from))) });
  const ticks: SchematicTick[] = [];
  // a beat is 192 ticks of the beats axis (core TICKS); a frames axis has no beat: only the meter marks
  const step = s.unit === 'ticks' ? 192 : Math.max(0, s.meter);
  if (step > 0 && s.meter > 0) {
    const every = s.unit === 'ticks' ? s.meter : 1;
    for (let u = 0, k = 0; u <= total && k < 2000; u += step, k++) ticks.push({ x: px(u), tall: s.unit === 'ticks' ? k % every === 0 : true });
  }
  return { width, total, blocks, texts: s.texts.map(bar), looks: s.looks.map(bar), ticks };
}
/** The accessible label: counts only (role=img). */
export const schematicLabel = (lang: Lang, s: OwnSchematic): string => say(lang, 'owntemplate.schematic', { shots: s.slots.length, titles: s.texts.length, looks: s.looks.length });
/** The text label of a block: told by words as well as by pattern. */
export const blockLabel = (lang: Lang, accept: SchematicBlock['accept']): string => (accept === 'video' ? say(lang, 'owntemplate.schematic.video') : accept === 'image' ? say(lang, 'owntemplate.schematic.image') : '');

// ---------- the save answers ----------
/** The remade preview of a 409 stale_revision (C6), or null when the failure is anything else or carries none. */
export function stalePreview(e: unknown): OwnTemplatePreviewAnswer | null {
  if (!(e instanceof ApiFailure) || e.code !== 'stale_revision') return null;
  const p = (e.details as { preview?: unknown } | undefined)?.preview as Partial<OwnTemplatePreviewAnswer> | undefined;
  return p && typeof p.revision === 'number' && p.summary && p.report && p.scan ? { ...(p as OwnTemplatePreviewAnswer), nameWarnings: p.nameWarnings ?? [] } : null;
}
/** The existing card's id of a 409 already_saved (the server names it in details), else null. */
export function alreadySavedId(e: unknown): string | null {
  if (!(e instanceof ApiFailure) || e.code !== 'already_saved') return null;
  const d = e.details as { templateId?: unknown; id?: unknown } | undefined;
  const id = d?.templateId ?? d?.id;
  return typeof id === 'string' ? id : null;
}
/** The save button is live when there is a name, a clean preview for the revision shown, and nothing in flight. */
export function canConfirm(x: { name: string; preview: OwnTemplatePreviewAnswer | null; loading: boolean; saving: boolean }): boolean {
  return x.name.trim().length > 0 && Array.from(x.name.trim()).length <= 60 && !x.loading && !x.saving && !!x.preview && x.preview.scan.ok;
}
/** Newly saved summaries first, then the gallery's own entries, each id once; ids in `gone` (deleted here) left out. */
export function mergeOwn<T extends { id: string }>(saved: readonly T[], listed: readonly T[], gone: ReadonlySet<string>): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const s of [...saved, ...listed]) if (!seen.has(s.id) && !gone.has(s.id)) { seen.add(s.id); out.push(s); }
  return out;
}
/** Saved templates that are listed unavailable by the server (privacy_scan_failed or unreadable) cannot be planned: their cards say why. */
export const isOwnCard = (x: { own?: unknown }): boolean => !!x.own;
