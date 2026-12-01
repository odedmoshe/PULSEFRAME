/**
 * «מה יש בקליפ» in the source viewer (wave 8 understand, W3; plan §3.7 as corrected by verify C7, C13). The state line is the ONLY
 * aria-live: progress, the state word, and what the last button did. Without a describing model only the shots are listed, with one
 * setup line that names the next step. Every description shows the model that wrote it and «לא נבדק»; a failed span says why.
 * The list is a listbox (ArrowUp/Down, Home/End, Enter = the viewer goes there, Shift+Enter = insert at the playhead); a row holds no
 * button, so the same two actions are buttons under the list for the row last chosen.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import * as T from '@pulseframe/time';
import type { NoteRow, ShotRow, UnderstandStatusAnswer } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import { api } from '../../api.ts';
import { Badge, Button } from '../../ds/index.ts';
import { PearlThumb } from '../pearls/PearlThumb.tsx';
import { failureOf } from '../search/search.client.ts';
import { footageT } from '../search/search.strings.ts';
import { useEditorState } from '../store.ts';
import { UNDERSTAND_TESTIDS as ID } from './understand.testids.ts';
import { understandApi } from './understandApi.ts';
import { captionOf, chipKey, controlsOf, costAfterOf, costBeforeOf, groupByShot, jobIsOpen, listSignature, rowOfAsset, setupLineKey, spanClock, stateLineOf, viewerFrameOf, type Rate } from './understand.logic.ts';
import { placeSpan } from './understand.place.ts';
import './understand.css';

const POLL_MS = 1500;
const PAGE = 20;

/** One line of the list, from a described span or from a shot alone. */
interface Item { i: number; first: number; last: number; startFrame: number; endFrame: number; start: T.RationalTime | null; end: T.RationalTime | null; note: NoteRow | null }

export function ShotNotes({ assetId, onSeek }: { assetId: string; onSeek: (frame: number) => void }): ReactElement | null {
  const ctx = useEditorState();
  const { editor, state } = ctx;
  const lang = state.lang;
  const F = footageT(lang);
  const pid = state.doc?.id ?? null;
  const asset = state.doc?.assets[assetId];

  // ---- the status of the project (one request; polled while a job is open)
  const [status, setStatus] = useState<UnderstandStatusAnswer | null>(null);
  const [fail, setFail] = useState<{ status: number; code: string; message: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<'describe' | 'stop' | 'redescribe' | 'undo' | null>(null);
  const refresh = useCallback(async () => {
    if (!pid) return;
    try { setStatus(await understandApi.status(pid)); setFail(null); } catch (e) { setFail(failureOf(e)); }
  }, [pid]);
  useEffect(() => { void refresh(); }, [refresh]);
  const open = jobIsOpen(status?.job);
  useEffect(() => {
    if (!open) return;
    const h = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(h);
  }, [open, refresh]);
  const row = rowOfAsset(status, assetId);
  const hasNotes = !!row && row.spans > 0;
  const measured = !!row && row.state !== 'shots_pending' && row.state !== 'no_picture';

  // ---- the list: notes when the pointer names some, else the shots
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [rate, setRate] = useState<Rate | null>(null);
  const [by, setBy] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const token = useRef(0);
  const sig = listSignature(row, status?.job);
  const words = useCallback((e: unknown) => { const f = failureOf(e); return translateRefusal(lang, f.message) ?? f.message; }, [lang]);
  const toItem = (n: NoteRow): Item => ({ i: n.i, first: n.shots[0], last: n.shots[1], startFrame: n.startFrame, endFrame: n.endFrame, start: n.start ?? null, end: n.end ?? null, note: n });
  const shotItem = (s: ShotRow): Item => ({ i: s.i, first: s.i, last: s.i, startFrame: s.startFrame, endFrame: s.endFrame, start: s.start, end: s.end, note: null });
  const load = useCallback(async (cursor: string | null) => {
    if (!pid || !row || !measured) { setItems([]); setNext(null); return; }
    const mine = ++token.current;
    setLoading(true);
    try {
      if (hasNotes) {
        const p = await understandApi.notes(pid, assetId, { lang, rational: true, limit: PAGE, ...(cursor ? { cursor } : {}) });
        if (mine !== token.current) return;
        setRate(p.rate); setBy(p.by?.model ?? row.model); setNext(p.next); setEdited(false);
        setItems((held) => (cursor ? mergeItems(held, p.rows.map(toItem)) : p.rows.map(toItem)));
      } else {
        const p = await understandApi.shots(pid, assetId, { lang, limit: 50, ...(cursor ? { cursor } : {}) });
        if (mine !== token.current) return;
        setRate(p.rate); setBy(null); setNext(p.next); setEdited(p.edited);
        setItems((held) => (cursor ? mergeItems(held, p.shots.map(shotItem)) : p.shots.map(shotItem)));
      }
      setProblem(null);
    } catch (e) { if (mine === token.current) setProblem(words(e)); }
    finally { if (mine === token.current) setLoading(false); }
  }, [pid, assetId, lang, hasNotes, measured, words]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(null); }, [load, sig]);

  // ---- the buttons
  const controls = controlsOf(row, status?.describer.state, status?.job);
  const run = async (what: 'describe' | 'stop' | 'redescribe' | 'undo') => {
    if (!pid) return;
    setBusy(what); setMsg(null);
    try {
      if (what === 'describe') { await understandApi.start(pid, { assetIds: [assetId] }); setMsg(F('understand.started')); }
      else if (what === 'redescribe') { await understandApi.start(pid, { assetIds: [assetId], redescribe: true }); setMsg(F('understand.started')); }
      else if (what === 'stop') { if (status?.job) { await api.cancelJob(status.job.jobId); setMsg(F('understand.stopping')); } }
      else if (row?.transactionId) { await api.undo(pid, 'undo', row.transactionId); setMsg(F('understand.undone')); }
    } catch (e) {
      const f = failureOf(e);
      setMsg(what === 'undo' && f.code === 'undo_conflict' ? F('understand.undoConflict') : words(e));
    } finally { setBusy(null); await refresh(); }
  };

  // ---- keyboard and the row last chosen
  const [active, setActive] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowEls = () => [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const focusRow = (k: number) => { const els = rowEls(); els[Math.max(0, Math.min(k, els.length - 1))]?.focus(); };
  const seekTo = (it: Item) => { if (it.start) onSeek(viewerFrameOf(it.start, editor.rate)); };
  const insert = async (it: Item) => {
    const p = await placeSpan(ctx, assetId, it.start && it.end ? { start: it.start, end: it.end } : null, 'insert', F('footage.notBuilt'));
    setProblem(p);
  };
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>, it: Item) => {
    const k = rowEls().indexOf(e.currentTarget);
    if (e.key === 'ArrowDown') { e.preventDefault(); if (k === rowEls().length - 1 && next && !loading) void load(next); else focusRow(k + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(k - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusRow(0); }
    else if (e.key === 'End') { e.preventDefault(); focusRow(rowEls().length - 1); if (next && !loading) void load(next); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) void insert(it); else seekTo(it); }
  };

  const groups = useMemo(() => groupByShot(items.map((x) => x.note ?? ({ i: x.i, shots: [x.first, x.last] } as NoteRow))), [items]);
  const byIndex = useMemo(() => new Map(items.map((x) => [x.i, x])), [items]);
  if (!pid || !asset || asset.kind === 'lut') return null;
  if (asset.kind === 'audio' && !asset.video) return null;

  const line = fail ? (fail.status === 501 || fail.code === 'understand_not_built' ? F('understand.describer.not_built') : (translateRefusal(lang, fail.message) ?? fail.message))
    : !status ? F('understand.loading')
    : msg ?? (() => { const s = stateLineOf(row, status.job); return F(s.key, s.vars) + (row && (row.state === 'described' || row.state === 'partly_failed') ? ` · ${row.described}/${row.spans}` : ''); })();
  const setup = status && !fail ? setupLineKey(status.describer.state) : null;
  const first = active !== null && items.some((x) => x.i === active) ? active : items[0]?.i;
  const chosen = active !== null ? byIndex.get(active) ?? null : null;
  const sizeWord = (s: string) => F(`understand.size.${s}`);
  const seconds = asset.duration ? Number(asset.duration.value) / asset.duration.timescale : null; // display only (an estimate's length)
  const before = (controls.describe || controls.redescribe) && status && !fail ? costBeforeOf(status.describer, seconds) : null;
  const after = !fail ? costAfterOf(status) : null;

  return (
    <section className="pf-un pf-ds" aria-label={F('understand.title')} data-testid={ID.panel}>
      <h3 className="pf-un-h">{F('understand.title')}</h3>
      <p className="pf-un-state" role="status" aria-live="polite" data-testid={ID.state} data-state={row?.state ?? ''}>{line}</p>
      {setup && <p className="pf-un-setup" data-testid={ID.setup} data-describer={status?.describer.state}>{F(setup)}</p>}
      {open && status?.job && status.job.total > 0 && <progress className="pf-un-progress" max={status.job.total} value={status.job.done} aria-label={F('understand.progress', { done: status.job.done, total: status.job.total })} />}
      <div className="pf-un-controls">
        {controls.describe && <Button size="sm" variant="secondary" busy={busy === 'describe'} data-testid={ID.describe} onClick={() => void run('describe')}>{status?.describer.local === false && status.describer.model ? <>{F('understand.describeClips')} · <bdi dir="ltr">{status.describer.model}</bdi></> : F('understand.describe')}</Button>}
        {controls.stop && <Button size="sm" variant="secondary" busy={busy === 'stop'} data-testid={ID.stop} onClick={() => void run('stop')}>{F('understand.stop')}</Button>}
        {controls.redescribe && <Button size="sm" variant="secondary" busy={busy === 'redescribe'} data-testid={ID.redescribe} onClick={() => void run('redescribe')}>{F('understand.redescribe')}</Button>}
        {controls.undo && <Button size="sm" variant="ghost" busy={busy === 'undo'} data-testid={ID.undo} onClick={() => void run('undo')}>{F('understand.undo')}</Button>}
      </div>
      {before && <p className="pf-un-fine" data-testid={ID.costBefore}>{F(before.key, before.vars)}</p>}
      {after && <p className="pf-un-fine" data-testid={ID.costAfter} data-key={after.key}>{F(after.key, after.vars)}</p>}
      {problem && <p className="pf-un-problem" role="alert">{problem}</p>}
      {measured && items.length > 0 && !edited && <p className="pf-un-fine" data-testid={ID.method}>{F('understand.method')}</p>}
      {items.length > 0 && (
        <div ref={listRef} className="pf-un-list" role="listbox" aria-label={F('understand.listLabel')} data-testid={ID.list}>
          {groups.map((g) => (
            <div key={g.key} className="pf-un-shot" role="group" aria-label={g.first === g.last ? F('understand.shot', { n: g.first + 1 }) : F('understand.shotRange', { from: g.first + 1, to: g.last + 1 })} data-testid={ID.shot(g.first)}>
              <div className="pf-un-shot-name" aria-hidden="true">{g.first === g.last ? F('understand.shot', { n: g.first + 1 }) : F('understand.shotRange', { from: g.first + 1, to: g.last + 1 })}</div>
              {g.rows.map((r) => {
                const it = byIndex.get(r.i)!;
                const n = it.note;
                const cap = n ? captionOf(n, lang) : null;
                return (
                  <div key={it.i} role="option" aria-selected={active === it.i} tabIndex={it.i === first ? 0 : -1} className="pf-un-row" data-testid={ID.row(it.i)} data-state={n?.state ?? 'shot'}
                    data-start-frame={it.startFrame} data-end-frame={it.endFrame}
                    aria-label={`${F('understand.shot', { n: it.first + 1 })} ${spanClock(it.startFrame, it.endFrame, rate)}${cap ? `: ${cap.text}` : ''}`}
                    onFocus={() => setActive(it.i)} onClick={() => { setActive(it.i); seekTo(it); }} onKeyDown={(e) => onRowKey(e, it)}>
                    <PearlThumb projectId={pid} asset={asset} span={it.start && it.end ? { start: it.start, end: it.end } : null} />
                    <div className="pf-un-main">
                      <bdi dir="ltr" className="num pf-un-time" data-testid={ID.rowTime}>{spanClock(it.startFrame, it.endFrame, rate)}</bdi>
                      {n?.state === 'described' && cap && (
                        <span className="pf-un-caption" dir="auto" data-testid={ID.caption}>{cap.text}{cap.chip && <> <span data-testid={ID.otherLang}><Badge tone="neutral">{F(chipKey(cap.chip))}</Badge></span></>}</span>
                      )}
                      {n?.state === 'described' && n.text && n.text.length > 0 && (
                        <span className="pf-un-onscreen" data-testid={ID.onScreen}><span className="pf-un-label">{F('understand.onScreen')}:</span> {n.text.map((t, k) => <q key={k} dir="auto">{t}</q>)}</span>
                      )}
                      {n?.state === 'described' && n.size && <span className="pf-un-size" data-testid={ID.size}>{sizeWord(n.size)}</span>}
                      {n?.state === 'described' && by && <span className="pf-un-by" data-testid={ID.by}>{F('understand.by', { model: by })}</span>}
                      {n?.state === 'failed' && <span className="pf-un-failed" data-testid={ID.failed}>{F('understand.notDescribed', { why: n.why ? F(`understand.why.${n.why}`) : '' })}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div className="pf-un-controls">
          {next && <Button size="sm" variant="ghost" busy={loading} onClick={() => void load(next)}>{F('understand.loadMore')}</Button>}
          {chosen?.start && <Button size="sm" variant="ghost" onClick={() => seekTo(chosen)}>{F('understand.goTo')}</Button>}
          {chosen && <Button size="sm" variant="ghost" onClick={() => void insert(chosen)}>{F('understand.insert')}</Button>}
        </div>
      )}
    </section>
  );
}

function mergeItems(held: readonly Item[], page: readonly Item[]): Item[] {
  const seen = new Set(held.map((r) => r.i));
  return [...held, ...page.filter((r) => !seen.has(r.i))];
}
