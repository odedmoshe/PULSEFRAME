/**
 * Pure logic of the two interchange dialogs (wave 8 interchange, W3): the «מה עובר ומה לא» rows from the answer's notes, the media rows of the
 * import plan with the owner's choices laid over the server's suggestions, the body of the import call, the list of project files to choose
 * from, rate and time words, the Blob download of the export answer (verify C6), and the words of a refusal. No React, no fetch.
 * Every number comes from the server's answer; nothing here is a measurement and nothing calls a file good or checked (C13).
 */
import { cleanIxName, IX_LIMITS, IX_NOTE_CODES, type IxBinding, type IxMediaRef, type IxNote, type ProjectDocument, type TimelineExportAnswer, type TimelineExportQuery, type TimelineImportAnswer, type TimelineImportBody, type TimelineImportPlanAnswer } from '@pulseframe/core';
import { translateRefusal, type Lang } from '@pulseframe/i18n';
import * as T from '@pulseframe/time';

// ---------- the export dialog ----------
export type NoteLevel = IxNote['level'];
export const NOTE_LEVELS: readonly NoteLevel[] = ['approximated', 'dropped', 'info'];
export interface NoteGroup { level: NoteLevel; rows: IxNote[]; /** the sum of the rows' counts */ total: number; /** approximated and dropped groups start folded; the notes of information stay open */ folded: boolean }

const CODE_ORDER = new Map<string, number>(IX_NOTE_CODES.map((c, i) => [c, i]));
/** The notes by level (approximated, dropped, information), each group in the contract's code order, rows with the same code and level merged. */
export function groupNotes(notes: readonly IxNote[]): NoteGroup[] {
  const out: NoteGroup[] = [];
  for (const level of NOTE_LEVELS) {
    const merged = new Map<string, IxNote>();
    for (const n of notes) {
      if (n.level !== level) continue;
      const have = merged.get(n.code);
      if (!have) { merged.set(n.code, { ...n }); continue; }
      have.count += n.count;
      if (n.at && (!have.at || T.lt(n.at, have.at))) have.at = n.at; // the first place it applies
    }
    const rows = [...merged.values()].sort((a, b) => (CODE_ORDER.get(a.code) ?? 999) - (CODE_ORDER.get(b.code) ?? 999));
    if (rows.length) out.push({ level, rows, total: rows.reduce((s, r) => s + r.count, 0), folded: level !== 'info' });
  }
  return out;
}
/** A note's data values (names, numbers) as one line: names are cleaned again, never read as instructions. */
export function detailLine(detail: IxNote['detail']): string {
  if (!detail) return '';
  return Object.keys(detail).sort().map((k) => { const v = detail[k]; return typeof v === 'number' ? String(v) : cleanIxName(String(v ?? ''), 120); }).filter((s) => s.length > 0).join(' · ');
}

/** The query of the export call: no sequenceId for the main sequence's own default, no variantId for «בלי». */
export function exportQuery(format: TimelineExportQuery['format'], sequenceId: string | null, variantId: string | null): TimelineExportQuery {
  return { format, ...(sequenceId ? { sequenceId } : {}), ...(variantId ? { variantId } : {}) };
}
/** The file the Blob download makes: the server's text under its fileName with its mimeType (C6), as UTF-8. */
export function exportBlob(a: Pick<TimelineExportAnswer, 'text' | 'mimeType' | 'fileName'>): { blob: Blob; fileName: string } {
  return { blob: new Blob([a.text], { type: `${a.mimeType.split(';')[0]!.trim()};charset=utf-8` }), fileName: cleanIxName(a.fileName, IX_LIMITS.maxFileName) || 'timeline' };
}
/** Saves a Blob through a temporary link (the browser's own download); false when the page cannot (no document). */
export function saveBlob(blob: Blob, fileName: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}
/** The sequences to choose from: the main one first (named by `mainName`), then the others by their names. */
export function sequenceChoices(doc: ProjectDocument, mainName: string): { id: string; name: string; main: boolean }[] {
  return [doc.mainSequenceId, ...Object.keys(doc.sequences).filter((id) => id !== doc.mainSequenceId)].flatMap((id) => {
    const s = doc.sequences[id];
    return s ? [{ id, name: id === doc.mainSequenceId ? mainName : s.name, main: id === doc.mainSequenceId }] : [];
  });
}
/** Linked formats of the project, by name. */
export function variantChoices(doc: ProjectDocument): { id: string; name: string }[] {
  return Object.values(doc.variants ?? {}).map((v) => ({ id: v.id, name: v.name })).sort((a, b) => a.name.localeCompare(b.name));
}
/** The sequence has a caption track with at least one cue: the SRT button shows (through the existing captions export). */
export function hasCaptions(doc: ProjectDocument, sequenceId: string): boolean {
  return !!doc.sequences[sequenceId]?.tracks.some((t) => t.kind === 'caption' && t.clips.length > 0);
}
/** Where «מעבר» goes: the frame nearest to the note's time on the project's grid. */
export function jumpFrame(at: IxNote['at'], rate: T.Rate): number | null {
  return at ? Math.max(0, T.nearestFrameIndex(at, rate)) : null;
}

// ---------- the import dialog ----------
export type MediaRow = IxMediaRef & { binding: IxBinding };
/** The owner's choices: ref → asset id, or null = «להשאיר חסר». A ref not in the map keeps the suggested binding. */
export type Choices = Record<string, string | null>;
export type HowBound = IxBinding['how'];
export interface EffectiveBinding { assetId: string | null; how: HowBound; durationOffFrames: number }
export function effectiveBinding(row: MediaRow, choices: Choices): EffectiveBinding {
  if (Object.hasOwn(choices, row.ref)) { const id = choices[row.ref]!; return id === null ? { assetId: null, how: 'none', durationOffFrames: 0 } : { assetId: id, how: id === row.binding.assetId ? row.binding.how : 'owner', durationOffFrames: id === row.binding.assetId ? row.binding.durationOffFrames ?? 0 : 0 }; }
  return { assetId: row.binding.assetId, how: row.binding.how, durationOffFrames: row.binding.durationOffFrames ?? 0 };
}
/** Found = bound to a file of the project (by content, by name or by the owner's choice). */
export function foundCount(media: readonly MediaRow[], choices: Choices): number {
  return media.filter((m) => effectiveBinding(m, choices).assetId !== null).length;
}
/** Choices for the refs the new plan still lists; an asset that is no longer in the project is dropped from the choices. */
export function keepChoices(choices: Choices, media: readonly MediaRow[], assetIds: ReadonlySet<string>): Choices {
  const refs = new Set(media.map((m) => m.ref));
  return Object.fromEntries(Object.entries(choices).filter(([ref, id]) => refs.has(ref) && (id === null || assetIds.has(id))));
}
/** The import call's body: only the refs the owner changed are sent (the server keeps the suggestions for the rest), with the plan's revision. */
export function importBody(plan: Pick<TimelineImportPlanAnswer, 'revision'>, content: string, fileName: string, choices: Choices, lang: Lang): TimelineImportBody {
  return { content, fileName, ...(Object.keys(choices).length ? { bindings: choices } : {}), lang, expectedRevision: plan.revision };
}
/** The skipped CLIPS of an import answer: `skipped` also lists markers off the frame grid under the keys `m<i>` (core importOp). */
export function skippedClipCount(skipped: TimelineImportAnswer['skipped']): number {
  return skipped.filter((s) => !/^m\d+$/.test(s.key)).length;
}
export interface ProjectFile { id: string; name: string; kind: 'video' | 'audio' | 'image' }
/** The project's video, sound and picture files to choose from (never a LUT), by name. */
export function projectFiles(doc: ProjectDocument): ProjectFile[] {
  return Object.values(doc.assets).flatMap((a) => (a.kind === 'video' || a.kind === 'audio' || a.kind === 'image' ? [{ id: a.id, name: a.name, kind: a.kind }] : []))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
/** A rate as the plain number it is (23.976 for 24000/1001, 30 for 30/1): a label for people, never used in arithmetic. */
export function rateText(r: T.Rate): string {
  if (r.den === 1) return String(r.num);
  const v = r.num / r.den;
  return String(Math.round(v * 1000) / 1000);
}
export const isOtioName = (name: string): boolean => /\.otio$/i.test(name);
/** Why a file cannot be read here before it is sent, or null. */
export function fileProblem(file: { name: string; size: number }): 'notOtio' | 'tooBig' | null {
  if (!isOtioName(file.name)) return 'notOtio';
  return file.size > IX_LIMITS.maxBodyBytes ? 'tooBig' : null;
}

// ---------- errors ----------
export interface FailureLike { status?: number; code?: string; message?: string; hint?: string }
export const isNotBuilt = (e: unknown): boolean => { const x = e as FailureLike | null; return x?.status === 501 || x?.code === 'interchange_not_built'; };
export const isStale = (e: unknown): boolean => { const x = e as FailureLike | null; return x?.code === 'stale_revision' || x?.status === 409; };
/** A refusal in the interface language: Hebrew through translateRefusal (it already names the next step), else the server's sentence and its hint. */
export function failureText(lang: Lang, e: unknown, notBuilt: string): string {
  if (isNotBuilt(e)) return notBuilt;
  const x = (e ?? {}) as FailureLike;
  const message = String(x.message ?? e);
  const he = lang === 'he' ? translateRefusal('he', message) : undefined;
  if (he) return he;
  return x.hint && !message.includes(x.hint) ? `${message}. ${x.hint}` : message;
}
