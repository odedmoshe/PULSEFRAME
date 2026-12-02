/**
 * Which start-up recovery owns each job type (whole-system audit 2026-12-02, round 2). Every type a module creates
 * (store.createJob) is listed here; jobRecovery.test.ts scans apps/server/src and fails when a new type is not, so a new job kind
 * cannot be added without saying what a restart does to it.
 *
 * - `own`: the module's recover(), called from index.ts startServer, resumes or ends the row (named in `by`).
 * - `generic`: nothing resumes it. After every own recovery, sweepUnrecoveredJobs ends what is left open: queued or running →
 *   failed `interrupted` (retryable, with words and the next step), cancel-requested → canceled. A type this table does not know
 *   (a row written by a newer build, or one forgotten here) gets the same generic treatment rather than staying "running" for ever.
 */
import type { Store } from './store.ts';

export type JobRecovery = { kind: 'own'; by: string } | { kind: 'generic'; why: string };
const own = (by: string): JobRecovery => ({ kind: 'own', by });
const generic = (why: string): JobRecovery => ({ kind: 'generic', why });

export const JOB_RECOVERY: Readonly<Record<string, JobRecovery>> = {
  export: own('index.ts: store.recoverJobs(export): server route queued again, browser route failed lease_lost'),
  capability: own('capabilities.recover: resumed when provable, else submission_unknown; local tools resume'),
  import: own('imports.recover (importQueue.ts): cancel honoured, queued again'),
  source_fetch: own('sources.recover: continues from its .part'),
  recording: own('recordings.recover: open takes continue, idle limit re-armed'),
  'generate.run': own('generate.recover: never sent again; unknown amount held, unsent released'),
  publish: own('publish.recover: upload continues from its stage; a folder publish starts a new folder'),
  analysis: own('recoverAnalysisJobs (http.ts)'),
  tracking: own('recoverTrackingJobs (tracking.ts)'),
  stabilise: own('recoverStabiliseJobs (stabilise.ts): run again from the start'),
  moments: own('recoverMomentsJobs (moments.ts)'),
  stills: own('recoverStillsJobs (stills.ts): measured again'),
  transcribe: own('speech.recover: queued again'),
  narration: own('speech.recover: queued again'),
  'speech-model-download': own('speech.recover: the download is driven again'),
  'speech-engine-install': own('speech.recover → speechEngine recover'),
  'search-index': own('search.recover: resumes at the first file without a complete row'),
  'assistant.propose': own('recoverAssistantJobs: never sent again; failed submission_unknown'),
  'agent.run': own('recoverAgentRuns: the resume rule of agent/contract.ts'),
  'made.render': own('made.recover: failed made_restarted, never resumed'),
  understand: own('understand.recover: continues; described spans not sent again'),
  'engine.run': own('engines.recover: failed engine_restarted'),
  'model-download': generic('a capability model download is driven only by the request that started it; a .part file is kept, so starting it again resumes'),
  'sounddesign.apply': generic('a record row, written succeeded at once; never queued or run'),
};

export const INTERRUPTED_ERROR = {
  code: 'interrupted',
  message: 'the server stopped while this job was open and nothing resumes this kind of job after a restart; it was not finished',
  he: 'השרת נעצר בזמן שהעבודה הזאת הייתה פתוחה, והיא לא הושלמה. אפשר להפעיל אותה שוב.',
  en: 'The server stopped while this job was open, and it was not finished. You can start it again.',
  hint: 'Start it again; nothing of it was kept as a result.',
  retryable: true,
} as const;

/** End open rows of every type that is not `own` (see the header). Returns the ids it ended. Run after every own recovery. */
export function sweepUnrecoveredJobs(store: Store): string[] {
  const owned = Object.entries(JOB_RECOVERY).filter(([, r]) => r.kind === 'own').map(([t]) => t);
  const rows = store.db.prepare(`SELECT id, type, status FROM jobs WHERE status IN ('queued','running','cancel-requested') AND type NOT IN (${owned.map(() => '?').join(',')})`).all(...owned) as { id: string; type: string; status: string }[];
  for (const r of rows) {
    if (r.status === 'cancel-requested') store.updateJob(r.id, { status: 'canceled', stage: null });
    else store.updateJob(r.id, { status: 'failed', stage: null, error: { ...INTERRUPTED_ERROR, type: r.type } });
  }
  return rows.map((r) => r.id);
}
