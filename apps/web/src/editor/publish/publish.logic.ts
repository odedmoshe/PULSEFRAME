/**
 * Pure helpers of «פרסום» (wave 8 publish, W3): words, the form's state and the meta it sends, counters, the issue lines, the job
 * event read, the failure line. No DOM, no fetch. The rules are core's PUBLISH_RULES / validatePublish, never a copy of them.
 */
import { PUBLISH_JOB_STAGES, PUBLISH_TERMS, type PublishDestinationId, type PublishIssue, type PublishJobProgress, type PublishJobStage, type PublishMeta, type PublishResult, type PublishTermRow, type PublishVisibility, type PublishWarning } from '@pulseframe/core';
import { dictionaries, type Key, type Lang } from '@pulseframe/i18n';

export type PublishKey = Extract<Key, `publish.${string}`>;
export const fillP = (s: string, vars: Record<string, string | number> = {}): string => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
export const px = (lang: Lang, key: PublishKey, vars?: Record<string, string | number>): string => fillP((dictionaries[lang] as Record<string, string>)[key] ?? key, vars);
/** A key built at run time (`publish.issue.<code>`): the string when the dictionary has it, else null. */
export const pxMaybe = (lang: Lang, key: string, vars?: Record<string, string | number>): string | null => { const s = (dictionaries[lang] as Record<string, string | undefined>)[key]; return s === undefined ? null : fillP(s, vars); };

/** What the owner typed. Unanswered yes/no questions are null: there is no default (an answer is the owner's). */
export interface PublishFormState {
  title: string; description: string; tagsText: string;
  visibility: PublishVisibility; visibilityTouched: boolean;
  /** `datetime-local` text (no zone) */ publishAtLocal: string;
  madeForKids: boolean | null; syntheticMedia: boolean | null;
}
export const emptyForm = (title = ''): PublishFormState => ({ title, description: '', tagsText: '', visibility: 'private', visibilityTouched: false, publishAtLocal: '', madeForKids: null, syntheticMedia: null });

/** The tags as typed: split at commas (Latin and Arabic-script) and new lines, trimmed, empty ones dropped. */
export const parseTags = (text: string): string[] => text.split(/[,،\n]/).map((t) => t.trim()).filter((t) => t.length > 0);
/** A `datetime-local` value (the owner's own clock) as ISO 8601 with a zone; '' or an unreadable value gives undefined. */
export function localToIso(local: string): string | undefined {
  if (!local.trim()) return undefined;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}
/** The meta as it will be sent. publishAt only while the visibility is private (the field is not shown otherwise); visibility only once chosen (the server says the default). */
export function formToMeta(f: PublishFormState): PublishMeta {
  const tags = parseTags(f.tagsText);
  const at = f.visibility === 'private' ? localToIso(f.publishAtLocal) : undefined;
  return {
    title: f.title,
    ...(f.description.length > 0 ? { description: f.description } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(f.visibilityTouched ? { visibility: f.visibility } : {}),
    ...(at ? { publishAt: at } : {}),
    ...(f.madeForKids !== null ? { madeForKids: f.madeForKids } : {}),
    ...(f.syntheticMedia !== null ? { syntheticMedia: f.syntheticMedia } : {}),
  };
}
/** From the server's prefill (POST …/publish/plan) into the form; what the plan leaves out stays as it is. */
export function applyPlanMeta(f: PublishFormState, m: Partial<PublishMeta>): PublishFormState {
  return { ...f, title: m.title ?? f.title, description: m.description ?? f.description, tagsText: m.tags ? m.tags.join(', ') : f.tagsText };
}

// ---------------------------------------------------------------- counters
export const charCount = (s: string): number => [...s].length;
export const byteCount = (s: string): number => new TextEncoder().encode(s).length;
/** «41 מתוך 100 תווים»; `over` when the number passes the maximum (the issue line says what to do). */
export function counterLine(lang: Lang, kind: 'chars' | 'bytes', n: number, max: number | null): { text: string; over: boolean } {
  if (max === null) return { text: `${n}`, over: false };
  return { text: px(lang, kind === 'chars' ? 'publish.count.chars' : 'publish.count.bytes', { n, max }), over: n > max };
}
export const tagChars = (tags: string[]): number => tags.reduce((a, t) => a + charCount(t), 0);

// ---------------------------------------------------------------- issues and warnings
export const issueLine = (lang: Lang, i: Pick<PublishIssue, 'code' | 'numbers' | 'message'>): string => pxMaybe(lang, `publish.issue.${i.code}`, i.numbers) ?? i.message;
export const warningLine = (lang: Lang, w: Pick<PublishWarning, 'code' | 'numbers' | 'message'>): string => pxMaybe(lang, `publish.warn.${w.code}`, w.numbers) ?? w.message;
/** Issues by the field they belong to (`file` and `thumbnail` keep their own keys). */
export function issuesByField(issues: readonly PublishIssue[]): Record<string, PublishIssue[]> {
  const out: Record<string, PublishIssue[]> = {};
  for (const i of issues) (out[i.field] ??= []).push(i);
  return out;
}
/** publish_outward first, then the rest in the order given; the default-private line is said beside the visibility choice, so it is left out here. */
export function orderWarnings(ws: readonly PublishWarning[]): PublishWarning[] {
  const seen = new Set<string>();
  const list = ws.filter((w) => w.code !== 'visibility_default_private' && !seen.has(w.code) && !!seen.add(w.code));
  return [...list.filter((w) => w.code === 'publish_outward'), ...list.filter((w) => w.code !== 'publish_outward')];
}
/** The issues the server found in the file (the form cannot know the file); the form's own come from validatePublish. */
export const fileIssues = (issues: readonly PublishIssue[]): PublishIssue[] => issues.filter((i) => i.field === 'file');

// ---------------------------------------------------------------- terms
export interface TermView { id: string; row: PublishTermRow; text: string; readOn: string | null; summary: boolean; notRead: boolean }
export function termViews(lang: Lang, ids: readonly string[]): TermView[] {
  return ids.flatMap((id) => { const row = PUBLISH_TERMS[id]; return row ? [{ id, row, text: lang === 'he' ? row.he : row.en, readOn: row.readOn, summary: row.kind === 'summary', notRead: row.kind === 'not_read' }] : []; });
}
/** The sentence of a term only when it is an http(s) address (a link is never built from anything else). */
export const safeHref = (u: string): string | null => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

// ---------------------------------------------------------------- the job
export type JobPhase = 'waiting' | 'running' | 'done' | 'failed' | 'canceled';
export interface PublishJobView {
  phase: JobPhase;
  progress: PublishJobProgress | null;
  result: PublishResult | null;
  error: { code: string; message: string; hint: string | null; details: Record<string, unknown> } | null;
}
const isStage = (s: unknown): s is PublishJobStage => typeof s === 'string' && (PUBLISH_JOB_STAGES as readonly string[]).includes(s);
function progressOf(raw: unknown): PublishJobProgress | null {
  let v = raw;
  if (typeof v === 'string') { if (isStage(v)) return { stage: v, bytes: 0, total: null, remoteId: null }; try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isStage(o.stage)) return null;
  return { stage: o.stage, bytes: typeof o.bytes === 'number' ? o.bytes : 0, total: typeof o.total === 'number' ? o.total : null, remoteId: typeof o.remoteId === 'string' ? o.remoteId : null };
}
/** One job event (SSE `job` or GET /jobs/:id) of type `publish` as the step shows it. The stage is read from `stage` (a name or the stage JSON) or `output.progress`; nothing is guessed. */
export function readPublishEvent(e: { status?: string; stage?: unknown; output?: unknown; error?: unknown }): PublishJobView {
  const out = (e.output && typeof e.output === 'object' ? e.output : null) as Record<string, unknown> | null;
  const progress = progressOf(e.stage) ?? progressOf(out?.progress);
  const status = e.status ?? 'queued';
  const er = (e.error && typeof e.error === 'object' ? e.error : null) as Record<string, unknown> | null;
  const error = er ? { code: String(er.code ?? ''), message: String(er.message ?? ''), hint: typeof er.hint === 'string' ? er.hint : null, details: (er.details && typeof er.details === 'object' ? er.details : {}) as Record<string, unknown> } : null;
  const result = status === 'succeeded' && out && (out.destination === 'youtube' || out.destination === 'folder') ? (out as unknown as PublishResult) : null;
  const phase: JobPhase = status === 'succeeded' ? 'done' : status === 'failed' ? 'failed' : status === 'canceled' ? 'canceled' : status === 'running' || status === 'cancel-requested' ? 'running' : 'waiting';
  return { phase, progress, result, error };
}
/** The stage line: «מעלים… 42%» (the percent only when the total is known; the numbers are the server's). */
export function stageLine(lang: Lang, p: PublishJobProgress | null): { text: string; pct: number | null } {
  if (!p) return { text: px(lang, 'publish.progress.waiting'), pct: null };
  const pct = p.total && p.total > 0 ? Math.min(100, Math.floor((p.bytes / p.total) * 100)) : null;
  const key = `publish.stage.${p.stage}`;
  if (p.stage === 'done') return { text: px(lang, 'publish.result.title'), pct: 100 };
  return { text: pxMaybe(lang, key, { pct: pct ?? 0 }) ?? p.stage, pct: p.stage === 'uploading' || p.stage === 'copying' ? pct : null };
}
/**
 * A failure line from the job row: the table's own words with its next step. A part in [brackets] carries a fact (a status, a number of
 * seconds, a video id, a file name) and is shown only when the row carries that fact (`details`; a read-back's `remoteId` is the id),
 * so a row without one still reads as a whole sentence in Hebrew — never a made-up number, never an empty «(קוד)». YouTube's own
 * refusal reason (destination_rejected) is kept as `detail`, and so is the server's sentence when a hole is left over.
 */
export function failureLine(lang: Lang, e: { code: string; message: string; details?: Record<string, unknown> }): { text: string; detail: string | null } {
  const s = (dictionaries[lang] as Record<string, string | undefined>)[`publish.fail.${e.code}`];
  if (s === undefined) return { text: px(lang, 'publish.fail.unknown'), detail: e.message || null };
  const vars: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(e.details ?? {})) if (typeof v === 'string' || typeof v === 'number') vars[k] = v;
  if (vars.id === undefined && typeof e.details?.remoteId === 'string') vars.id = e.details.remoteId;
  const has = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].every((m) => vars[m[1]!] !== undefined && vars[m[1]!] !== '' && !(m[1] === 'status' && vars.status === 0));
  const shaped = s.replace(/\[([^\]]*)\]/g, (_m, part: string) => (has(part) ? part : ''));
  const filled = fillP(shaped, vars);
  const open = /\{\w+\}/.test(filled);
  const text = open ? filled.replace(/\s*\{\w+\}/g, '').replace(/\s+([.:,)])/g, '$1') : filled;
  return { text, detail: open || e.code === 'destination_rejected' ? e.message || null : null };
}

// ---------------------------------------------------------------- destinations
export const destinationName = (lang: Lang, id: PublishDestinationId): string => px(lang, `publish.destination.${id}` as PublishKey);
/** Roving tabindex: arrow keys move over the chips (Right/Down next in the reading order of the page's direction is the browser's job; here the order of the list). */
export function rovingNext(count: number, from: number, key: string, rtl: boolean): number | null {
  if (count <= 0) return null;
  const fwd = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === fwd || key === 'ArrowDown') return (from + 1) % count;
  if (key === back || key === 'ArrowUp') return (from - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
