/** The list of generating services (GET /api/v1/generate: no call to any service), read once and again on request. */
import { useCallback, useEffect, useState } from 'react';
import type { GeneratorStateView } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import { generateApi } from './generateApi.ts';

export interface GeneratorsState { list: GeneratorStateView[] | null; /** the server answered 501 generate_not_built */ notBuilt: boolean; error: unknown; reload: () => void }
export function useGenerators(): GeneratorsState {
  const [list, setList] = useState<GeneratorStateView[] | null>(null);
  const [notBuilt, setNotBuilt] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    generateApi.list().then((r) => { if (live) { setList(r); setNotBuilt(false); setError(null); } }, (e: unknown) => {
      if (!live) return;
      if (e instanceof ApiFailure && e.code === 'generate_not_built') { setNotBuilt(true); setList([]); setError(null); } else { setError(e); setList(null); }
    });
    return () => { live = false; };
  }, [n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { list, notBuilt, error, reload };
}
