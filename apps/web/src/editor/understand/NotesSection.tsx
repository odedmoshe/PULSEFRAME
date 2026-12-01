/**
 * «לפי מה שתואר» — the notes section of «חיפוש בצילומים» (wave 8 understand, W3). Asked of the server (POST …/search, no picture part)
 * after the query rests for 300 ms; the answer's `notes` are rows of the same shape as the other sections: the tile, the file's name,
 * the time, a chip «לפי התיאור» / «בטקסט על המסך», the snippet and «תיאור של {model} · לא נבדק». Rows carry the search list's test id
 * and keyboard (ArrowUp/Down, Home/End, Enter = view, Shift+Enter = insert at the playhead, Escape = the box) so they are one list with
 * the others. No score, no order claim; «לא נמצא דבר» is said as "nothing found in what was described", never "nothing there".
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from 'react';
import { Eye, Film as FilmIcon, Plus } from 'lucide-react';
import type * as T from '@pulseframe/time';
import type { FootageAnswer, NoteMoment } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import { Badge, Button } from '../../ds/index.ts';
import { isolate } from '../../ds/util.tsx';
import { PearlThumb } from '../pearls/PearlThumb.tsx';
import { failureOf } from '../search/search.client.ts';
import { noteRowsOf, notesLineKey, timeAttr } from '../search/search.logic.ts';
import { footageT } from '../search/search.strings.ts';
import { SEARCH_TESTIDS as SID } from '../search/search.testids.ts';
import { useEditorState } from '../store.ts';
import { UNDERSTAND_TESTIDS as ID } from './understand.testids.ts';
import { understandApi } from './understandApi.ts';
import { placeSpan } from './understand.place.ts';

const DEBOUNCE_MS = 300;
type Span = { start: T.RationalTime; end: T.RationalTime };

export function NotesSection({ query, onView, onViewSpan, box, firstStop }: {
  query: string; onView: (assetId: string) => void;
  /** opens the source viewer on the exact span (the search list's own viewer); `key` is the row's data-row-key, for the focus back */
  onViewSpan?: (assetId: string, span: Span, key: string) => void;
  box?: RefObject<HTMLInputElement | null>;
  /** no other section has a row: this section's first row is the list's tab stop */
  firstStop?: boolean;
}): ReactElement | null {
  const ctx = useEditorState();
  const { state } = ctx;
  const lang = state.lang;
  const F = footageT(lang);
  const pid = state.doc?.id ?? null;
  const rawDoc = state.rawDoc;
  const [answer, setAnswer] = useState<{ q: string; a: FootageAnswer | null; status: number | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (!pid || !q) { setAnswer(null); return; }
    const c = new AbortController();
    const h = setTimeout(() => {
      understandApi.searchNotes(pid, q, c.signal).then(
        (a) => { if (!c.signal.aborted) setAnswer({ q, a, status: null }); },
        (e) => { if (!c.signal.aborted) { const f = failureOf(e); setAnswer({ q, a: null, status: f.status }); if (f.status !== 501) setProblem(translateRefusal(lang, f.message) ?? f.message); } },
      );
    }, DEBOUNCE_MS);
    return () => { clearTimeout(h); c.abort(); };
  }, [pid, q, lang]);

  const current = answer && answer.q === q ? answer : null;
  const rows = useMemo(() => noteRowsOf(rawDoc, current?.a?.notes as NoteMoment[] | undefined), [rawDoc, current]);
  const listRef = useRef<HTMLUListElement>(null);
  if (!pid || !q || !rawDoc) return null;

  const line = notesLineKey(current?.a?.notesState, current?.status ?? null, !!current);
  const waiting = !current;
  const view = (r: (typeof rows)[number]) => { const m = r.moment; if (m.start && m.end && onViewSpan) onViewSpan(m.assetId, { start: m.start, end: m.end }, r.key); else onView(m.assetId); };
  const place = async (r: (typeof rows)[number], mode: 'add' | 'insert') => {
    const m = r.moment;
    setPlacing(`${mode}:${r.key}`); setProblem(null);
    setProblem(await placeSpan(ctx, m.assetId, m.start && m.end ? { start: m.start, end: m.end } : null, mode, F('footage.notBuilt')));
    setPlacing(null);
  };
  const all = () => [...(listRef.current?.closest('.pf-fs-sections')?.querySelectorAll<HTMLElement>(`[data-testid="${SID.row}"]`) ?? [])];
  const focusAt = (k: number) => { const els = all(); els[Math.max(0, Math.min(k, els.length - 1))]?.focus(); };
  const onKey = (e: KeyboardEvent<HTMLLIElement>, r: (typeof rows)[number]) => {
    const k = all().indexOf(e.currentTarget);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(k + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (k <= 0) box?.current?.focus(); else focusAt(k - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusAt(0); }
    else if (e.key === 'End') { e.preventDefault(); focusAt(all().length - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box?.current?.focus(); }
    else if (e.target !== e.currentTarget) return;
    else if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) void place(r, 'insert'); else view(r); }
  };

  return (
    <section className="pf-fs-section" aria-labelledby="pf-fs-h-notes" data-testid={ID.sectionNotes} data-state={current?.a?.notesState ?? (waiting ? 'waiting' : 'none')}>
      <h4 id="pf-fs-h-notes">{F('understand.search.section')}</h4>
      <p className="pf-fs-fine" data-testid={ID.notesState}>{waiting ? F('understand.search.loading') : line ? F(line) : ''}</p>
      {problem && <p className="pf-fs-problem" role="alert">{isolate(problem)}</p>}
      {rows.length > 0 && (
        <ul ref={listRef} className="pf-fs-rows" aria-label={F('footage.listLabel')}>
          {rows.map((r, k) => {
            const m = r.moment;
            const asset = Object.hasOwn(rawDoc.assets, m.assetId) ? rawDoc.assets[m.assetId] : undefined;
            return (
              <li key={r.key} className="pf-fs-row" tabIndex={firstStop && k === 0 ? 0 : -1} data-testid={SID.row} data-row-key={r.key} data-section="notes" data-asset-id={m.assetId}
                data-start={timeAttr(m.start)} data-end={timeAttr(m.end)} data-sources={m.sources.join(',')}
                aria-label={`${r.name}${r.span ? ` — ${r.span}` : ` — ${F('footage.wholeFile')}`}`} onKeyDown={(e) => onKey(e, r)}>
                {asset && <PearlThumb projectId={pid} asset={asset} span={m.start && m.end ? { start: m.start, end: m.end } : null} />}
                <div className="pf-fs-main">
                  <b className="pf-fs-name" dir="auto">{r.name}</b>
                  <span className="pf-fs-time">{r.span ? <bdi dir="ltr" className="num">{r.span}</bdi> : F('footage.wholeFile')}</span>
                  {m.snippet && <span className="pf-fs-snippet" dir="auto">{isolate(m.snippet)}</span>}
                  <span className="pf-fs-chips">{m.sources.map((s) => <Badge key={s} tone="neutral">{F(`footage.src.${s}`)}</Badge>)}</span>
                  {m.by && <span className="pf-fs-model">{F('understand.by', { model: m.by })}</span>}
                </div>
                <div className="pf-fs-actions">
                  {r.canView && <Button size="sm" variant="ghost" icon={<Eye size={14} aria-hidden="true" />} data-testid={SID.rowView} onClick={() => view(r)}>{F('footage.view')}</Button>}
                  <Button size="sm" variant="ghost" icon={<Plus size={14} aria-hidden="true" />} data-testid={SID.rowAppend} busy={placing === `add:${r.key}`} onClick={() => void place(r, 'add')}>{F('footage.append')}</Button>
                  <Button size="sm" variant="ghost" icon={<FilmIcon size={14} aria-hidden="true" />} data-testid={SID.rowInsert} busy={placing === `insert:${r.key}`} onClick={() => void place(r, 'insert')}>{F('footage.insert')}</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {current && !current.status && rows.length === 0 && (current.a?.notesState === 'ready' || current.a?.notesState === 'partly') && <p className="pf-fs-empty" role="status" data-testid={SID.empty} data-section="notes">{F('footage.nothing')}</p>}
      {rows.length > 0 && <p className="pf-fs-fine">{F('understand.search.note')}</p>}
    </section>
  );
}
