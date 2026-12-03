/**
 * «עבודה שנקטעה» under «פעילות» in the project inspector (interruptedWork.ts says what it shows). Read from GET /api/v1/jobs
 * (the owner's window; another credential's tab sees nothing here), again when the project, its revision or a job event changes.
 * «שוב» goes through POST /jobs/:id/retry, which starts the type again through its own start function.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, type RecentJob } from '../api.ts';
import { useEditorState } from './store.ts';
import { againFailedText, INTERRUPTED_STRINGS, interruptedCount, interruptedRows, interruptedText, interruptedWork } from './interruptedWork.ts';

export function InterruptedWorkView({ lang, rows, busy, note, onAgain, onHide }: { lang: 'he' | 'en'; rows: readonly RecentJob[]; busy: string | null; note: string | null; onAgain: (id: string) => void; onHide: (id: string) => void }) {
  const s = INTERRUPTED_STRINGS[lang];
  if (!rows.length && !note) return null;
  return (
    <section className="interrupted-work" data-testid="interrupted-work" aria-label={s.title}>
      <h3>{s.title}</h3>
      {note && <p className="muted" role="status" data-testid="interrupted-note">{note}</p>}
      <ul>
        {rows.map((j) => {
          const w = interruptedText(lang, j);
          return (
            <li key={j.id} data-job-id={j.id} data-job-type={j.type} data-testid="interrupted-row">
              <strong>{w.what}</strong>{' '}
              <span className="muted"><bdi dir="ltr">{new Date(j.updatedAt).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB')}</bdi></span>
              <p dir="auto">{w.why}</p>
              {!j.again && <p className="muted">{s.notAgain}</p>}
              <span className="row">
                {j.again && <button type="button" className="primary" disabled={busy === j.id} onClick={() => onAgain(j.id)} data-testid="interrupted-again">{busy === j.id ? s.starting : s.again}</button>}
                <button type="button" className="ghost" onClick={() => onHide(j.id)} data-testid="interrupted-hide">{s.dismiss}</button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function InterruptedWork() {
  const { state } = useEditorState();
  const lang = state.lang;
  const projectId = state.doc?.id;
  const [jobs, setJobs] = useState<RecentJob[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!projectId) return;
    api.recentJobs(projectId).then((r) => setJobs(r.jobs), () => setJobs([])); // not the owner's window, or offline: nothing to list
  }, [projectId]);
  useEffect(load, [load, state.revision, state.exportJob?.status, state.capJob?.status]);
  const again = (id: string) => {
    setBusy(id);
    setNote(null);
    api.retryJob(id).then(() => setNote(INTERRUPTED_STRINGS[lang].started), (e: { code?: string; message?: string }) => setNote(againFailedText(lang, e))).finally(() => { setBusy(null); load(); });
  };
  const rows = interruptedWork(jobs, hidden);
  // the page stays offered while the answer to «שוב» is shown, so the note is not taken away with the last row
  const waiting = rows.length + (note ? 1 : 0);
  useEffect(() => { interruptedCount.set(waiting); }, [waiting]);
  useEffect(() => { interruptedRows.set(rows.length); }, [rows.length]);
  useEffect(() => () => { interruptedCount.set(0); interruptedRows.set(0); }, []);
  return <InterruptedWorkView lang={lang} rows={rows} busy={busy} note={note} onAgain={again} onHide={(id) => setHidden((h) => new Set(h).add(id))} />;
}
