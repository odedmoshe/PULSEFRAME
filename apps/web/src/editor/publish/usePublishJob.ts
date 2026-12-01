/**
 * The state of one publish job while the step shows it. Progress comes from the editor's own event stream (store.ts `onJobEvent` →
 * `publishJobs`, the same job row the server emits on every stage); GET /api/v1/jobs/:id is read once at the start and then only as a
 * slow fallback (every `fallbackMs`, by default 5 s) in case the stream is down, until the job is finished. A read that fails does not
 * invent progress: the last view stays and `stale` says that no update arrived.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api.ts';
import { readPublishEvent, type PublishJobView } from './publish.logic.ts';

const STALE_AFTER = 4;
const finished = (v: PublishJobView) => v.phase === 'done' || v.phase === 'failed' || v.phase === 'canceled';
export function usePublishJob(jobId: string | null, live: { status?: string; stage?: unknown; output?: unknown; error?: unknown } | null = null, fallbackMs = 5000): { view: PublishJobView | null; stale: boolean } {
  const [polled, setPolled] = useState<PublishJobView | null>(null);
  const [stale, setStale] = useState(false);
  const streamed = live ? readPublishEvent(live) : null;
  const streamDone = !!streamed && finished(streamed);
  useEffect(() => {
    setPolled(null); setStale(false);
    if (!jobId) return;
    let on = true, misses = 0, timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      let done = false;
      try {
        const j = await api.job(jobId);
        if (!on) return;
        const v = readPublishEvent(j);
        misses = 0; setStale(false); setPolled(v);
        done = finished(v);
      } catch { if (!on) return; misses++; if (misses >= STALE_AFTER) setStale(true); }
      if (on && !done) timer = setTimeout(() => void tick(), fallbackMs);
    };
    void tick();
    return () => { on = false; if (timer) clearTimeout(timer); };
  }, [jobId, fallbackMs]);
  // the stream's event is newer than a poll whenever one arrived since (an event also clears `stale`)
  useEffect(() => { if (live) setStale(false); }, [live]);
  if (streamDone) return { view: streamed, stale: false };
  if (polled && finished(polled)) return { view: polled, stale };
  return { view: streamed ?? polled, stale: streamed ? false : stale };
}
