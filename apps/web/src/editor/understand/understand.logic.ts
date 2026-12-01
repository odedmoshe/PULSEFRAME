/**
 * Pure helpers of «מה יש בקליפ» in the editor (wave 8 understand, W3). No DOM, no editor: tested in understand.logic.test.ts.
 * Times stay exact rationals; frame numbers and clock text are display only. Nothing here scores, ranks or calls a description right:
 * a caption is always a model's text with its model label and «לא נבדק».
 */
import * as T from '@pulseframe/time';
import type { AssetUnderstandState, DescriberState, NoteRow, ShotRow, UnderstandAssetRow, UnderstandStatusAnswer } from '@pulseframe/core';

type Lang = 'he' | 'en';
export type Rate = { num: number; den: number };

/** "m:ss.s" of a source frame at the file's rate (floor, exact integer arithmetic). */
export function clockOfFrame(frame: number, rate: Rate | null): string {
  if (!rate || rate.num <= 0) return '0:00.0';
  const tenths = (BigInt(Math.max(0, frame)) * BigInt(rate.den) * 10n) / BigInt(rate.num);
  const m = tenths / 600n, s = (tenths % 600n) / 10n, d = tenths % 10n;
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}
/** "0:02.0–0:06.0" of a span's half-open frames. */
export const spanClock = (start: number, end: number, rate: Rate | null): string => `${clockOfFrame(start, rate)}–${clockOfFrame(end, rate)}`;

/** The viewer's frame (the project's rate) of a source time: the row's rational start, never the file's own frame number. */
export function viewerFrameOf(start: T.RationalTime, projectRate: Rate): number {
  return Math.max(0, T.frameIndexAt(start, projectRate));
}

/** The caption in the UI language with the other as fallback, and the language chip to show (null when it is the UI's own). */
export function captionOf(row: Pick<NoteRow, 'caption' | 'captionLang' | 'captionOther'>, ui: Lang): { text: string; chip: Lang | null } | null {
  if (!row.caption) return row.captionOther ? { text: row.captionOther, chip: ui === 'he' ? 'en' : 'he' } : null;
  const lang = row.captionLang ?? ui;
  return { text: row.caption, chip: lang === ui ? null : lang };
}
export const chipKey = (lang: Lang): 'understand.inEnglish' | 'understand.inHebrew' => (lang === 'en' ? 'understand.inEnglish' : 'understand.inHebrew');

export interface ShotGroup { key: string; first: number; last: number; rows: NoteRow[] }
/** Rows grouped by the shot they start in (a span of several short shots is one group naming them all), in the answer's order. */
export function groupByShot(rows: readonly NoteRow[]): ShotGroup[] {
  const out: ShotGroup[] = [];
  for (const r of rows) {
    const g = out[out.length - 1];
    if (g && g.first === r.shots[0] && g.last === r.shots[1]) g.rows.push(r);
    else out.push({ key: `${r.shots[0]}-${r.shots[1]}`, first: r.shots[0], last: r.shots[1], rows: [r] });
  }
  return out;
}

/** Page merge: appends a page, dropping rows already held (a repeated page never doubles a row). */
export function mergeRows(held: readonly NoteRow[], page: readonly NoteRow[]): NoteRow[] {
  const seen = new Set(held.map((r) => r.i));
  return [...held, ...page.filter((r) => !seen.has(r.i))];
}
export function mergeShots(held: readonly ShotRow[], page: readonly ShotRow[]): ShotRow[] {
  const seen = new Set(held.map((r) => r.i));
  return [...held, ...page.filter((r) => !seen.has(r.i))];
}

export const rowOfAsset = (s: UnderstandStatusAnswer | null, assetId: string): UnderstandAssetRow | null => s?.assets.find((a) => a.assetId === assetId) ?? null;
const OPEN_JOB = ['queued', 'running', 'pending', 'waiting'];
export const jobIsOpen = (job: UnderstandStatusAnswer['job'] | undefined): boolean => !!job && OPEN_JOB.includes(job.status);

export interface Controls { describe: boolean; stop: boolean; redescribe: boolean; undo: boolean }
/**
 * Which buttons are real right now (a button is shown only when pressing it does something): «תארו את הצילומים» needs a ready describer
 * and shots without notes; «עצרו» an open job; «תארו שוב» a ready describer and a stale model or changed shots (never automatic);
 * «ביטול התיאורים» a pointer with its transaction.
 */
export function controlsOf(row: UnderstandAssetRow | null, describer: DescriberState | undefined, job: UnderstandStatusAnswer['job'] | undefined): Controls {
  const open = jobIsOpen(job);
  const ready = describer === 'ready';
  const state: AssetUnderstandState | undefined = row?.state;
  return {
    describe: ready && !open && state === 'shots_only',
    stop: open,
    redescribe: ready && !open && (state === 'stale_model' || state === 'shots_changed'),
    undo: !open && !!row?.transactionId && row.spans > 0,
  };
}

/** The state line: `key` is a string of packages/i18n understand.ts, `vars` its placeholders. */
export function stateLineOf(row: UnderstandAssetRow | null, job: UnderstandStatusAnswer['job'] | undefined): { key: string; vars: Record<string, number> } {
  if (jobIsOpen(job)) return { key: 'understand.progress', vars: { done: job!.done, total: job!.total } };
  return { key: `understand.state.${row?.state ?? 'shots_pending'}`, vars: {} };
}
/** The honest setup line (with the next step) when no describer is ready; null when ready. */
export const setupLineKey = (d: DescriberState | undefined): string | null => (d && d !== 'ready' ? `understand.describer.${d}` : null);

/** Signature of what the list shows: a change reloads the first page (a finished span, a new model, a new pointer). */
export function listSignature(row: UnderstandAssetRow | null, job: UnderstandStatusAnswer['job'] | undefined): string {
  return [row?.state ?? '', row?.spans ?? 0, row?.described ?? 0, row?.failed ?? 0, row?.model ?? '', row?.transactionId ?? '', jobIsOpen(job) ? job!.done : 'x'].join('|');
}
