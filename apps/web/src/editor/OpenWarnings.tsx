/**
 * The open-mode warnings in Settings › access: a count and a scrolling list, newest first, of what the server did where guarded mode
 * would have refused (GET /api/v1/open-warnings; autonomy.ts `warnsOpen`): what was done, by whom, when, and the warning's words.
 * «נקה» empties the list in this browser. No approval step: nothing here blocks or holds work.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Badge, Button } from '../ds/index.ts';
import { actorWords, OPEN_WARNING_STRINGS, visibleEntries, whatWords, type OpenWarningEntry } from './openWarnings.strings.ts';
import { useEditorState } from './store.ts';

const CLEARED_KEY = 'pf.openWarnings.clearedAt';
const readCleared = (): string | null => { try { return localStorage.getItem(CLEARED_KEY); } catch { return null; } };

export function OpenWarningsView({ lang, entries, standing, onClear }: { lang: 'he' | 'en'; entries: OpenWarningEntry[]; standing: { code: string; he?: string; en?: string }[]; onClear: () => void }): ReactElement {
  const S = OPEN_WARNING_STRINGS[lang];
  return (
    <section className="pf-ow" data-testid="open-warnings" aria-labelledby="pf-ow-h">
      <h4 id="pf-ow-h">{S.title} <span data-testid="open-warnings-count"><Badge tone={entries.length ? 'attention' : 'neutral'}>{S.count(entries.length)}</Badge></span></h4>
      <p className="muted">{S.intro}</p>
      {standing.length > 0 && (
        <div data-testid="open-warnings-standing"><strong>{S.standing}</strong>
          <ul className="pf-ow-list">{standing.map((w, i) => <li key={`${w.code}${i}`} dir="auto">{w[lang] ?? w.code}</li>)}</ul></div>
      )}
      {entries.length === 0 ? <p className="muted" data-testid="open-warnings-empty">{S.empty}</p> : (
        <>
          <ul className="pf-ow-list" tabIndex={0} aria-label={S.list} data-testid="open-warnings-list">
            {entries.map((e, i) => (
              <li key={`${e.jobId}-${i}`} data-testid="open-warning-row">
                <span dir="auto">{e.warning[lang] ?? e.warning.code}</span>
                <span className="muted">{S.done}: {whatWords(lang, e) ?? <bdi dir="ltr">{e.capabilityId ?? e.type}</bdi>} · {S.by}: {actorWords(lang, e.actor) ?? <bdi dir="ltr">{e.actor}</bdi>} · {S.when}: <bdi dir="ltr">{new Date(e.at).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB')}</bdi></span>
              </li>
            ))}
          </ul>
          <div className="row"><Button size="sm" variant="ghost" data-testid="open-warnings-clear" onClick={onClear}>{S.clear}</Button></div>
        </>
      )}
    </section>
  );
}

export function OpenWarnings(): ReactElement | null {
  const { state } = useEditorState();
  const [data, setData] = useState<{ mode: string; standing: { code: string }[]; entries: OpenWarningEntry[] } | null>(null);
  const [clearedAt, setClearedAt] = useState<string | null>(readCleared);
  const projectId = state.doc?.id ?? null;
  const load = useCallback(() => { void fetch('/api/v1/open-warnings', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then(setData, () => setData(null)); }, []);
  useEffect(() => { if (projectId) load(); }, [projectId, load]);
  if (!data) return null; // not the owner's window, or the server does not answer: nothing to show
  const clear = () => { const at = new Date().toISOString(); try { localStorage.setItem(CLEARED_KEY, at); } catch { /* not remembered in a private window */ } setClearedAt(at); };
  return <OpenWarningsView lang={state.lang} entries={visibleEntries(data.entries, clearedAt)} standing={data.standing} onClear={clear} />;
}
