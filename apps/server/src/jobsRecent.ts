/**
 * Recent jobs a creator can see again after a restart (whole-system audit 2026-12-02, follow-up round, P1).
 *
 * GET /api/v1/jobs lists a project's (or the installation's) recent job rows, newest first, bounded, in the owner's own window.
 * Each row carries what a person needs to read it (type, state, the error in words, when) and nothing of its input or output:
 * those hold snapshots, model URLs, stored file names and provider request ids. The error passes the path scrubber again on the
 * way out (rows written before the scrubber existed keep their raw text in the database).
 *
 * `again` says whether POST /api/v1/jobs/:jobId/retry can start this row again. A retry always goes through the type's own start
 * function and never re-sends anything a provider may already have charged for. The decision per type is AGAIN below.
 */
import { scrubDeep } from './pathScrub.ts';
import type { Store } from './store.ts';

/**
 * Which job types the retry route starts again, and why (each line is the decision, kept beside the code that acts on it).
 * A type absent here is not started again by the route: its own recovery resumes it after a restart, or a person starts a new one
 * from where the first was started.
 */
export const AGAIN: Readonly<Record<string, { again: boolean; why: string }>> = {
  export: { again: true, why: 'Exporter.retry: the same immutable snapshot and options rendered again on this machine; nothing is sent to a provider' },
  import: { again: true, why: 'ImportQueue.retry: the stored original is probed and committed again; refused when the original was cleaned up' },
  'model-download': { again: true, why: 'Capabilities.startDownload with the bytes missing now, never more than the owner approved; the .part file is resumed; pinned hashes checked as before' },
  'speech-model-download': { again: true, why: 'Speech.startDownload with the bytes missing now, never more than the owner approved; the .part file is resumed' },
  'generate.run': { again: false, why: 'a provider may already have charged for the request; it is never sent again by a retry (start a new generation from its sheet)' },
  'assistant.propose': { again: false, why: 'the language-model request may have reached the provider and been charged; it is never sent again (ask again in the command bar)' },
  capability: { again: false, why: 'a submission whose fate is unknown may have reached the provider; start the tool again from its sheet, which re-reads the estimate' },
};
export const canStartAgain = (type: string, status: string): boolean => (status === 'failed' || status === 'canceled') && AGAIN[type]?.again === true;

export interface RecentJob {
  id: string; projectId: string; projectName: string | null; type: string; status: string; stage: string | null; attempt: number;
  createdAt: string; updatedAt: string;
  error: { code: string; message: string; he?: string; en?: string; hint?: string; retryable?: boolean; dismissed?: boolean } | null;
  /** POST /jobs/:jobId/retry starts this row again (its type allows it and it has ended failed or canceled) */
  again: boolean;
  /** the newer job that retried this one, when there is one */
  retriedBy: string | null;
}

export const RECENT_DEFAULT = 50, RECENT_MAX = 200;
const ERROR_KEYS = ['code', 'message', 'he', 'en', 'hint', 'retryable', 'dismissed'] as const;

/** Recent job rows, newest activity first. `projectId` narrows to one project; `limit` is clamped to 1..RECENT_MAX. */
export function recentJobs(store: Store, o: { projectId?: string | null; limit?: number; status?: readonly string[] } = {}): RecentJob[] {
  const limit = Math.min(RECENT_MAX, Math.max(1, Math.floor(o.limit ?? RECENT_DEFAULT) || RECENT_DEFAULT));
  const where: string[] = [], args: unknown[] = [];
  if (o.projectId) { where.push('j.project_id = ?'); args.push(o.projectId); }
  if (o.status?.length) { where.push(`j.status IN (${o.status.map(() => '?').join(',')})`); args.push(...o.status); }
  const rows = store.db.prepare(`SELECT j.id, j.project_id, j.type, j.status, j.stage, j.attempt, j.error, j.created_at, j.updated_at,
      json_extract(p.doc, '$.name') AS project_name,
      (SELECT r.id FROM jobs r WHERE json_extract(r.input, '$.retryOf') = j.id ORDER BY r.created_at DESC LIMIT 1) AS retried_by
    FROM jobs j LEFT JOIN projects p ON p.id = j.project_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY j.updated_at DESC, j.rowid DESC LIMIT ?`).all(...args, limit) as any[];
  return rows.map((r) => {
    const raw = r.error ? JSON.parse(r.error) : null;
    let error: RecentJob['error'] = null;
    if (raw && typeof raw === 'object') {
      const picked: Record<string, unknown> = {};
      for (const k of ERROR_KEYS) if (raw[k] !== undefined) picked[k] = raw[k];
      error = scrubDeep({ code: String(raw.code ?? 'internal_error'), message: String(raw.message ?? ''), ...picked }) as RecentJob['error'];
    }
    return {
      id: r.id, projectId: r.project_id, projectName: typeof r.project_name === 'string' ? r.project_name : null, type: r.type, status: r.status,
      stage: typeof r.stage === 'string' ? scrubDeep(r.stage) : null, attempt: r.attempt, createdAt: r.created_at, updatedAt: r.updated_at, error,
      again: canStartAgain(r.type, r.status) && !r.retried_by && error?.code !== 'render_cache_purged', retriedBy: r.retried_by ?? null,
    };
  });
}
