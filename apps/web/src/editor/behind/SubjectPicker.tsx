/**
 * «סמנו את הדמות» — the drawing mode on the program monitor (wave 8 behind; behind-plan.md §3.6, shapes only). Modelled on
 * TrackPicker.tsx: the same measured rect, geometry in physical left/top with dir=ltr, the picture placed as the compositor places it
 * and read at the source frame it SHOWS now (layer.sourceFrameIndex), never the playhead time.
 *  - ellipse and rectangle: drag; polygon: click adds a point (at most 32), Backspace removes the last, Enter finishes (at least 3,
 *    else «צריך לפחות 3 נקודות»), Escape closes and commits NOTHING;
 *  - keyboard: arrows move a cursor one frame pixel (Shift: ten), Space adds a point, Enter finishes; each point is announced in a
 *    live region («נקודה 3»). A box (ellipse, rectangle) is moved with the arrows and resized with Alt + arrows, as the track picker does;
 *  - Enter: ONE editor.commit([set_clip_subject, set_clip_behind?]) then closeSubjectPicker. A polygon goes as points ONLY (C12);
 *  - the focus is given in a layout effect of the commit that draws the surface, and handed back BEFORE the picker closes (never later).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { findClip } from '@pulseframe/core';
import { screenToFrame, frameToScreen } from '../tracking.math.ts';
import { useEditorState } from '../store.ts';
import { focusNow } from '../../ds/focus.ts';
import { BEHIND_UI_BUILT } from './BehindSection.tsx';
import { behindStrings } from './behind.strings.ts';
import { BEHIND_TESTIDS as ID } from './behind.testids.ts';
import { drawnToSubject, enterOps, followFrame, moveCursor, POLYGON_MAX, targetOf, type DrawnShape, type Target } from './behind.logic.ts';
import { useOverlayRect } from './useOverlayRect.ts';
import './behind.css';

type Kind = 'ellipse' | 'rect' | 'polygon';
interface Box { px: number; py: number; w: number; h: number }
const CLICK_PX = 4;
const MIN_BOX_PX = 4;
const SHAPES: Kind[] = ['ellipse', 'rect', 'polygon'];

export function SubjectPicker(props: { canvas: HTMLCanvasElement | null }) {
  const { editor, state } = useEditorState();
  const { canvas } = props;
  const pick = BEHIND_UI_BUILT ? state.subjectPicker : null;
  const S = behindStrings(state.lang);
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; sx: number; sy: number; moved: boolean } | null>(null);
  const rect = useOverlayRect(canvas, root, !!pick);
  const [kind, setKind] = useState<Kind>('ellipse');
  const [box, setBox] = useState<Box | null>(null);
  const [points, setPoints] = useState<{ px: number; py: number }[]>([]);
  const [cursor, setCursor] = useState<{ px: number; py: number } | null>(null);
  const [live, setLive] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pictureNow = (): Target | null => (pick ? targetOf(editor.layerAt(pick.pictureClipId)) : null);
  const key = pick ? `${pick.pictureClipId}:${pick.shape}` : '';
  useLayoutEffect(() => {
    if (!pick) { setBox(null); setPoints([]); setCursor(null); setErr(null); return; }
    const tg = pictureNow();
    setKind(pick.shape);
    setPoints([]);
    if (!tg) { setBox(null); setCursor(null); setErr(S.pickNoPicture); }
    else {
      const c = { px: tg.frame.W / 2, py: tg.frame.H / 2 };
      setCursor(c);
      setBox({ ...c, w: Math.round(tg.frame.W * 0.3), h: Math.round(tg.frame.H * 0.5) });
      setErr(null);
    }
    setLive(`${S.pickerTitle}. ${S.drawnOn(tg?.sourceFrame ?? 0)}`);
    focusNow(surface.current, { preventScroll: true }); // this commit has drawn the surface: the focus is there before anything else can be typed
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const shell = <div className="bh-clip"><div ref={root} className="bh-root" dir="ltr" style={{ display: 'none' }} /></div>;
  if (!pick || !canvas) return shell;
  const doc = state.doc;
  const pictureClip = doc ? findClip(doc, pick.pictureClipId) : undefined;
  if (!doc || !pictureClip || pictureClip.clip.type !== 'media') return shell;
  const media = pictureClip.clip;
  const tg = pictureNow();
  const frameW = tg?.frame.W ?? editor.viewDoc?.settings.width ?? 1;
  const tracked = media.subject?.motionTrackId ?? null;

  const close = () => {
    // the focus goes back to the control that opened the drawing mode (it is in the page): first, then the mode closes, in this task
    const back = pick.titleClipIds.length ? ID.toggle : ID.subjectRedraw;
    focusNow(document.querySelector<HTMLElement>(`[data-testid=${back}]`));
    editor.closeSubjectPicker();
  };
  const addPoint = (p: { px: number; py: number }) => {
    if (points.length >= POLYGON_MAX) { setLive(S.pointsCount(points.length, POLYGON_MAX)); return; }
    setPoints([...points, p]);
    setErr(null);
    setLive(S.pointN(points.length + 1));
  };
  const confirm = async () => {
    if (busy) return;
    const t = pictureNow(); // read when used: the playhead may have moved since the last paint
    const keep = { motionTrackId: tracked, feather: media.subject?.feather ?? 0 };
    const track = tracked !== null && Object.hasOwn(doc.motionTracks ?? {}, tracked) ? doc.motionTracks[tracked] : undefined;
    const asset = doc.assets[media.assetId];
    const fps = asset?.video ? asset.video.frameRate.num / asset.video.frameRate.den : 30;
    const follow = t && tracked !== null ? followFrame(track, t.sourceFrame, fps) : null;
    const drawn: DrawnShape | null = kind === 'polygon' ? { shape: 'polygon', points } : box ? { shape: kind, box } : null;
    if (!drawn) return;
    const r = drawnToSubject(t, drawn, keep, follow);
    if (!r.ok) { const m = r.why === 'tooFew' ? S.tooFew : r.why === 'lost' ? S.pickLost : r.why === 'trackGone' ? S.pickTrackGone : r.why === 'outside' ? S.pickOutside : S.pickNoPicture; setErr(m); setLive(m); return; }
    setBusy(true);
    try {
      const res = await editor.commit(enterOps(pick.pictureClipId, r.subject, pick.titleClipIds), 'Mark the subject');
      if (res) close();
      else { const why = editor.getState().error; if (why) setErr(why); }
    } finally { setBusy(false); }
  };

  const local = (e: { clientX: number; clientY: number }) => { const r = root.current!.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  const toFrame = (p: { sx: number; sy: number }) => screenToFrame(p.sx, p.sy, rect.width, frameW);
  const boxFrom = (a: { sx: number; sy: number }, b: { sx: number; sy: number }): Box => {
    const p = toFrame(a), q = toFrame(b);
    return { px: (p.px + q.px) / 2, py: (p.py + q.py) / 2, w: Math.max(MIN_BOX_PX, Math.abs(q.px - p.px)), h: Math.max(MIN_BOX_PX, Math.abs(q.py - p.py)) };
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !tg) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const p = local(e);
    drag.current = { pointerId: e.pointerId, sx: p.sx, sy: p.sy, moved: false };
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const p = local(e);
    if (!d.moved && Math.hypot(p.sx - d.sx, p.sy - d.sy) < CLICK_PX) return;
    d.moved = true;
    if (kind !== 'polygon') { setBox(boxFrom(d, p)); setErr(null); }
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    const p = local(e);
    const f = toFrame(p);
    setCursor(f);
    if (kind === 'polygon') { if (!d.moved) addPoint(f); }
    else if (d.moved) { setBox(boxFrom(d, p)); setErr(null); }
  };
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // the drawing mode owns these keys while it has the focus: they never reach the editor's shortcuts (Backspace would delete a clip)
    const own = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (e.key === 'Escape') return own(() => { if (drag.current) { drag.current = null; return; } close(); });
    if (e.key === 'Enter') return own(() => void confirm());
    if (e.key === 'Backspace' || e.key === 'Delete') return own(() => { if (kind === 'polygon' && points.length) { setPoints(points.slice(0, -1)); setLive(points.length > 1 ? S.pointN(points.length - 1) : ''); } });
    if (e.key === ' ' || e.key === 'Spacebar') return own(() => { if (kind === 'polygon' && cursor) addPoint(cursor); });
    if (!e.key.startsWith('Arrow')) return;
    own(() => {
      if (!tg) return;
      if (kind !== 'polygon' && box && e.altKey) {
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0, dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
        setBox({ ...box, w: Math.max(MIN_BOX_PX, box.w + dx), h: Math.max(MIN_BOX_PX, box.h + dy) });
        return;
      }
      const next = moveCursor(cursor ?? { px: tg.frame.W / 2, py: tg.frame.H / 2 }, e.key, e.shiftKey, tg.frame);
      setCursor(next);
      if (kind !== 'polygon' && box) setBox({ ...box, px: next.px, py: next.py });
    });
  };

  const k = rect.width / frameW;
  const at = (p: { px: number; py: number }) => frameToScreen(p.px, p.py, rect.width, frameW);
  const poly = points.map((p) => at(p));
  return (
    <>
      <div className="bh-clip">
        <div ref={root} className="bh-root" dir="ltr" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
          <div ref={surface} className="bh-surface" tabIndex={0} role="group" aria-label={S.pickerTitle} aria-describedby="bh-help" data-testid={ID.picker} data-shape={kind} data-points={points.length}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }} onKeyDown={onKey}>
            <svg className="bh-svg" aria-hidden="true">
              {kind === 'polygon' && poly.length > 1 && <polyline className="bh-line" points={poly.map((p) => `${p.sx},${p.sy}`).join(' ')} />}
              {kind === 'ellipse' && box && <ellipse className="bh-shape" cx={at(box).sx} cy={at(box).sy} rx={(box.w * k) / 2} ry={(box.h * k) / 2} />}
              {kind === 'rect' && box && <rect className="bh-shape" x={at(box).sx - (box.w * k) / 2} y={at(box).sy - (box.h * k) / 2} width={box.w * k} height={box.h * k} />}
            </svg>
            {kind === 'polygon' && points.map((p, i) => <span key={i} className="bh-point" aria-hidden="true" data-testid={ID.pickerPoint} data-index={i} style={{ left: at(p).sx, top: at(p).sy }} />)}
            {cursor && <span className="bh-cursor" aria-hidden="true" data-testid={ID.pickerCursor} style={{ left: at(cursor).sx, top: at(cursor).sy }} />}
          </div>
        </div>
      </div>
      <div className="bh-bar" role="group" aria-label={S.pickerTitle}>
        <strong>{S.pickerTitle}</strong>
        <div className="row" role="group" aria-label={S.shapeKind}>
          {SHAPES.map((s) => (
            <button key={s} type="button" className="ghost" aria-pressed={kind === s} data-testid={ID.pickerShape} data-shape={s} onClick={() => { setKind(s); setErr(null); }}>{s === 'ellipse' ? S.ellipse : s === 'rect' ? S.rect : S.polygon}</button>
          ))}
        </div>
        <p id="bh-help" className="bh-help" data-testid={ID.pickerHelp}>{kind === 'polygon' ? S.pickerPolygon : S.pickerDrag} {S.pickerKeys}</p>
        <p className="bh-help">{S.drawnOn(tg?.sourceFrame ?? 0)}{kind === 'polygon' ? ` · ${S.pointsCount(points.length, POLYGON_MAX)}` : ''}</p>
        <p className="bh-honesty" data-testid={ID.honesty}>{S.edges}</p>
        {tracked !== null && <p className="bh-honesty" data-testid={ID.moves}>{S.moves}</p>}
        {err && <p className="bh-error" role="alert">{err}</p>}
        <div className="row">
          <button type="button" className="primary" disabled={!tg || busy} aria-busy={busy || undefined} data-testid={ID.pickerDone} onClick={() => void confirm()}>{S.done}</button>
          <button type="button" className="ghost" data-testid={ID.pickerCancel} onClick={close}>{S.cancel}</button>
        </div>
        <p className="sr-only" role="status" aria-live="polite" data-testid={ID.pickerLive}>{live}</p>
      </div>
    </>
  );
}
