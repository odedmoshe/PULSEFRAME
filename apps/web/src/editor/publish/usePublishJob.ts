/**
 * The state of one job read from the server while a surface shows it: GET /api/v1/jobs/:id once a second until it is finished
 * (the same job row the editor's job events carry; a poll needs no second stream and stops by itself). A read that fails does not
 * invent progress: the last view stays and `stale` says that no update arrived.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api.ts';
import { readPublishEvent, type PublishJobView } from './publish.logic.ts';

const STALE_AFTER = 4;
export function usePublishJob(jobId: string | null, everyMs = 1000): { view: PublishJobView | null; stale: boolean } {
  const [view, setView] = useState<PublishJobView | null>(null);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    setView(null); setStale(false);
    if (!jobId) return;
    let live = true, misses = 0, timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      let done = false;
      try {
        const j = await api.job(jobId);
        if (!live) return;
        const v = readPublishEvent(j);
        misses = 0; setStale(false); setView(v);
        done = v.phase === 'done' || v.phase === 'failed' || v.phase === 'canceled';
      } catch { if (!live) return; misses++; if (misses >= STALE_AFTER) setStale(true); }
      if (live && !done) timer = setTimeout(() => void tick(), everyMs);
    };
    void tick();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [jobId, everyMs]);
  return { view, stale };
}
