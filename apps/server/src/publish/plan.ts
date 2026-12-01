/**
 * «פרסום» W1: resolving what a publish sends (the export file and the thumbnail, from job ROWS only, never from a request path) and
 * the plan (prefilled meta + core validatePublish). Shared by runtime.ts (plan, start) and job.ts (the `validating` stage).
 *
 * - The export: a job of type 'export' of THIS project (else 400 not_an_export; an unknown id is the same answer), status succeeded
 *   (else 409 export_not_finished), its file at exportFilePath with the size the job recorded (else 404 export_file_gone).
 * - The thumbnail: the same resolution; its facts are the output's mimeType, the file's bytes and the manifest's width/height.
 * - Prefill: title = the project's name; description = the request's own text + the export's credit lines (export.ts stores them in
 *   Hebrew; English is rebuilt from the stored lines with core describeCredits, C13); tags []; visibility left to validatePublish
 *   (private by default, said as a warning, D5); madeForKids is never prefilled (YouTube's own question, D6).
 * - The answer stays under PUBLISH_LIMITS.toolAnswerChars characters: when it would not, the description PREVIEW is cut and the plan
 *   says so (`descriptionCut` with both numbers); the job sends what the start request carries, never the cut preview.
 */
import fs from 'node:fs';
import {
  describeCredits, PUBLISH_LIMITS, PUBLISH_RULES, validatePublish, type CreditLine, type DestinationState, type PublishDestinationId,
  type PublishFileFacts, type PublishMeta, type PublishPlan, type PublishPlanBody, type PublishThumbFacts,
} from '@pulseframe/core';
import { exportFilePath } from '../exportFile.ts';
import type { JobRow, Store } from '../store.ts';
import { publishError } from './contract.ts';

export interface ResolvedFile { path: string; bytes: number; mimeType: string; format: string; width: number | null; height: number | null; job: JobRow }

/** One finished export job of this project and its file on disk (the job row decides the path). */
export function resolveExport(store: Store, projectId: string, exportJobId: string): ResolvedFile {
  let job: JobRow;
  try { job = store.getJob(exportJobId); } catch { throw publishError('notAnExport', { exportJobId }); }
  if (job.type !== 'export' || job.projectId !== projectId) throw publishError('notAnExport', { exportJobId });
  if (job.status !== 'succeeded') throw publishError('exportNotFinished', { exportJobId, status: job.status });
  const file = exportFilePath(store, job);
  const want = typeof job.output?.bytes === 'number' ? job.output.bytes : null;
  let bytes: number | null = null;
  try { const st = file ? fs.statSync(file) : null; bytes = st?.isFile() ? st.size : null; } catch { bytes = null; }
  if (!file || bytes === null || want === null || bytes !== want) throw publishError('exportFileGone', { exportJobId });
  const out = job.output as { mimeType?: unknown; options?: { format?: unknown }; manifest?: { output?: { width?: unknown; height?: unknown } } };
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    path: file, bytes, job,
    mimeType: typeof out.mimeType === 'string' ? out.mimeType : 'application/octet-stream',
    format: typeof out.options?.format === 'string' ? out.options.format : 'unknown',
    width: num(out.manifest?.output?.width), height: num(out.manifest?.output?.height),
  };
}

export const fileFacts = (f: ResolvedFile): PublishFileFacts => ({ format: f.format, mimeType: f.mimeType, bytes: f.bytes });
export const thumbFacts = (f: ResolvedFile): PublishThumbFacts => ({ mimeType: f.mimeType, bytes: f.bytes, width: f.width ?? 0, height: f.height ?? 0 });

/** The export's credit lines as description text in `lang` ('' when the export carries none). */
export function creditText(exportJob: JobRow, lang: 'he' | 'en'): string {
  const lic = exportJob.output?.licence as { lines?: CreditLine[]; nonCommercial?: { title: string }[]; credits?: { descriptionText?: unknown } } | undefined;
  if (!lic) return '';
  if (lang === 'he' && typeof lic.credits?.descriptionText === 'string') return lic.credits.descriptionText;
  return describeCredits(lic.lines ?? [], lic.nonCommercial ?? [], lang);
}

/** The request's own description + the credit lines (not added twice when the text already holds them). */
export function prefillDescription(own: string | undefined, credits: string): string {
  const mine = own ?? '';
  if (!credits || mine.includes(credits)) return mine;
  return mine.trim() ? `${mine.replace(/\s+$/, '')}\n\n${credits}` : credits;
}

export const THUMBNAIL_HINT = "A thumbnail is a PNG export of the frame you choose: export_project {format: 'png', frame}, wait for it (get_job), then pass that job's id as thumbnail.exportJobId.";

export interface PlanInput { store: Store; projectId: string; body: PublishPlanBody; state: DestinationState['state']; nowMs: number }
/** The plan answer (runtime.plan). Throws the resolution errors of resolveExport. */
export function buildPlan({ store, projectId, body, state, nowMs }: PlanInput): PublishPlan & { descriptionCut?: { chars: number; shown: number; note: string } } {
  const film = resolveExport(store, projectId, body.exportJobId);
  const thumb = body.thumbnail ? resolveExport(store, projectId, body.thumbnail.exportJobId) : null;
  const doc = store.getProject(projectId).doc as { name?: string };
  const given = body.meta ?? {};
  const meta: PublishMeta = {
    ...given,
    title: given.title ?? (typeof doc.name === 'string' ? doc.name : ''),
    description: prefillDescription(given.description, creditText(film.job, body.lang ?? 'he')),
    tags: given.tags ?? [],
  };
  const v = validatePublish(body.destination, meta, fileFacts(film), thumb ? thumbFacts(thumb) : null, nowMs);
  const rules = PUBLISH_RULES[body.destination as PublishDestinationId];
  const plan: PublishPlan = {
    destination: body.destination, meta: v.meta, issues: v.issues, warnings: v.warnings, fields: rules.fields,
    thumbnailHint: rules.thumbnail ? THUMBNAIL_HINT : null, terms: [...rules.terms], state,
  };
  return fitPlan(plan);
}

/** Cut the description preview until the whole answer is under PUBLISH_LIMITS.toolAnswerChars characters, and say so. */
export function fitPlan(plan: PublishPlan): PublishPlan & { descriptionCut?: { chars: number; shown: number; note: string } } {
  const size = (p: unknown) => [...JSON.stringify(p)].length;
  if (size(plan) < PUBLISH_LIMITS.toolAnswerChars) return plan;
  const full = [...(plan.meta.description ?? '')];
  const note = 'The description shown here is cut to keep this answer short; send the full text in publish_video meta.description (it is checked there).';
  let shown = full.length;
  let out: PublishPlan & { descriptionCut: { chars: number; shown: number; note: string } } = { ...plan, descriptionCut: { chars: full.length, shown, note } };
  // shrink by the overshoot (plus the cut record's own length) until it fits; JSON escapes may need a second pass
  while (shown > 0 && size(out) >= PUBLISH_LIMITS.toolAnswerChars) {
    shown = Math.max(0, shown - (size(out) - PUBLISH_LIMITS.toolAnswerChars + 1) - 16);
    out = { ...plan, meta: { ...plan.meta, description: full.slice(0, shown).join('') }, descriptionCut: { chars: full.length, shown, note } };
  }
  return out;
}
