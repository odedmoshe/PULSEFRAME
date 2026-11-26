/**
 * «ציור» — the drawing mode over the stage (wave 8 ink, version 1; W3). Built against core inkContract.ts / inkOps.ts, inkKeys.ts, the
 * ids of ink.testids.ts and the words of ink.strings.ts.
 *
 * - InkModeButton (StageHeader.tsx) and Shift+D (command `ink.toggle`, ink.commands.ts). Paused frame only: while playing the button is
 *   disabled with the reason, and a play that starts while the mode is on is paused.
 * - InkMode (beside CanvasHandles, App.tsx): pointer capture over the canvas (the first pointer only; a pen takes over from a touch),
 *   coalesced events, each point rounded once to INK_UNIT from the frame centre (inkMath.toUnits); t = round(timeStamp − the stroke's
 *   first timeStamp), never accumulated; the pause to the previous stroke capped at INK_GAP_CAP_MS; at pen-up core simplifyInkStroke once
 *   (a build where it is not written yet keeps the raw points); a stroke over MAX_STROKE_POINTS continues as a new stroke
 *   (status «הקו היה ארוך…»); raw points are capped at MAX_RAW_STROKE_POINTS and the stroke continues from its last point.
 * - The wet stroke is drawn on the `wet` canvas while the pen is down; at pen-up it is cleared and the GHOST shows the session: the
 *   session's strokes applied to a copy of the document as add_ink with play 'all' (the whole drawing, never the first frame of a
 *   draw-on), through editor.showGhost (the PerformView precedent). Nothing is stored before «סיום». If the ghost cannot be made (the
 *   op refuses) the wet canvas keeps drawing the session (data-fallback) and the refusal is in the status line: nothing drawn vanishes.
 * - «סיום»/Enter: ONE editor.commit of add_ink with play 'drawn'. Refused: the server's words are in the status line and the drawing
 *   stays (strokes, ghost, mode). Saved: the status «הציור מופיע בהדרגה…» stays on the stage until the next key or click; no seek.
 * - «ביטול»/Escape/Shift+D: asks first when there are strokes. Ctrl+Z removes the last session stroke only (never the project undo).
 * - No localStorage mirror, no eraser, no re-opening (cut). Keys: inkKeyAction in the capture phase (inkKeys.ts).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PencilLine } from 'lucide-react';
import { applyTransaction, type InkBrush, type InkStrokeIn } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import type { RationalTime } from '@pulseframe/time';
import { Button } from '../../ds/index.ts';
import { focusNow } from '../../ds/focus.ts';
import { useEditorState } from '../store.ts';
import { INK_TESTIDS as ID } from './ink.testids.ts';
import { inkT } from './ink.strings.ts';
import type { InkKeyAction } from './inkKeys.ts';
import { handleInkKey } from './inkKeyHandler.ts';
import { addInkCall, finishStroke, fromUnits, sessionEnd, StrokeCapture, toUnits, widthOf, type SessionEnd, type Style } from './inkMath.ts';
import { inkSession, useInkOn } from './inkSession.ts';
import { InkToolbar } from './InkToolbar.tsx';
import './ink.css';

/** True once W3 has built the mode (StageHeader and App mount it only then). */
export const INK_UI_BUILT = true;

export function InkModeButton() {
  const { editor, state } = useEditorState();
  const on = useInkOn();
  const T = inkT(state.lang);
  const playing = !!editor.player?.playing;
  const blocked: string | null = !on && (playing || !state.doc || !editor.playerReady) ? T('pausedOnly') : null;
  const label = T('mode');
  return (
    <button type="button" className="stage-btn" aria-label={blocked ? `${label}: ${blocked}` : label} title={blocked ?? label} aria-pressed={on} aria-disabled={blocked ? true : undefined}
      data-testid={ID.modeToggle} onClick={() => { if (blocked) return; if (on) inkSession.leave?.(); else inkSession.set(true); }}>
      <PencilLine size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

const NEON_BLUR = 0.6;
/** Draws one stroke's points (INK_UNIT arrays around the centre) on the wet canvas at display size. */
function paint(ctx: CanvasRenderingContext2D, s: { x: number[]; y: number[] }, st: Style, w: number, h: number): void {
  const px = Math.max(1, (st.width / 10_000) * h);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = px; ctx.strokeStyle = st.color; ctx.fillStyle = st.color;
  if (st.brush === 'highlighter') ctx.globalAlpha = 0.4;
  if (st.brush === 'neon') { ctx.shadowColor = st.color; ctx.shadowBlur = px * NEON_BLUR; }
  const p0 = fromUnits(s.x[0]!, s.y[0]!, w, h);
  if (s.x.length === 1) { ctx.beginPath(); ctx.arc(p0.x, p0.y, px / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < s.x.length; i++) { const p = fromUnits(s.x[i]!, s.y[i]!, w, h); ctx.lineTo(p.x, p.y); }
  ctx.stroke(); ctx.restore();
}

type Phase = 'idle' | 'confirm';

export function InkMode({ canvas }: { canvas: HTMLCanvasElement | null }) {
  const { editor, state } = useEditorState();
  const on = useInkOn();
  const lang = state.lang === 'he' ? 'he' : 'en';
  const T = inkT(lang);
  const [brush, setBrush] = useState<InkBrush>('marker');
  const [color, setColor] = useState('#FFD60A');
  const [widthStep, setWidthStep] = useState<0 | 1 | 2>(1);
  const [strokes, setStrokes] = useState<InkStrokeIn[]>([]);
  const [status, setStatus] = useState<{ text: string; kind?: 'refused' }>({ text: '' });
  const [phase, setPhase] = useState<Phase>('idle');
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [after, setAfter] = useState(false);
  const [box, setBox] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const wet = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  // everything the listeners read lives in one ref, so they are installed once
  const L = useRef({ brush, color, widthStep, strokes, phase, busy, T, lang, ends: [] as number[], start: null as RationalTime | null, ghost: false, fallbackOn: false, cap: null as StrokeCapture | null, pointer: null as number | null, pointerType: '', style: { brush: 'marker', color: '#FFD60A', width: 80 } as Style });
  L.current = { ...L.current, brush, color, widthStep, strokes, phase, busy, T, lang };

  const say = useCallback((text: string, kind?: 'refused') => setStatus(kind ? { text, kind } : { text }), []);
  const why = useCallback((e: unknown) => { const m = e instanceof Error ? e.message : String(e); return translateRefusal(lang, m) ?? m; }, [lang]);

  // ---- the stage box the overlay sits on (as CanvasHandles)
  useLayoutEffect(() => {
    if (!on || !canvas) return;
    const parent = canvas.parentElement;
    const measure = () => {
      if (!parent) return;
      const c = canvas.getBoundingClientRect(), p = parent.getBoundingClientRect();
      setBox({ left: c.left - p.left, top: c.top - p.top, width: c.width, height: c.height });
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(canvas); if (parent) ro?.observe(parent);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [on, canvas]);

  // ---- the wet canvas: size follows the box; the session is drawn on it only when the ghost could not be made
  const redrawWet = useCallback((live?: StrokeCapture | null) => {
    const c = wet.current; if (!c) return;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.scale(dpr, dpr);
    if (L.current.fallbackOn) for (const s of L.current.strokes) paint(ctx, s, s, box.width, box.height);
    if (live && live.count) paint(ctx, live.points, L.current.style, box.width, box.height);
  }, [box]);
  L.current.fallbackOn = fallback;
  useEffect(() => { redrawWet(null); }, [redrawWet, fallback, strokes]);

  // ---- the ghost: the session as add_ink with play 'all' on a copy of the document (never stored)
  const showSession = useCallback((list: InkStrokeIn[]) => {
    const doc = editor.doc;
    if (!list.length || !doc || !L.current.start) { if (L.current.ghost) { editor.showGhost(null); L.current.ghost = false; } setFallback(false); return true; }
    try {
      const r = applyTransaction(doc, [addInkCall(list, L.current.start, 'all')], { idSeed: 'ink_', actor: 'ink-preview' });
      editor.showGhost(r.doc); L.current.ghost = true; setFallback(false);
      return true;
    } catch (e) {
      setFallback(true);
      say(L.current.T('notShown', { why: why(e) }), 'refused');
      return false;
    }
  }, [editor, say, why]);

  const exit = useCallback((text?: string) => {
    if (L.current.ghost) { editor.showGhost(null); L.current.ghost = false; }
    L.current = { ...L.current, strokes: [], ends: [], start: null, cap: null, pointer: null, phase: 'idle', busy: false };
    setStrokes([]); setPhase('idle'); setBusy(false); setDrawing(false); setFallback(false);
    say(text ?? '');
    inkSession.set(false);
  }, [editor, say]);

  const requestLeave = useCallback(() => {
    if (L.current.busy) return;
    if (L.current.strokes.length) { setPhase('confirm'); L.current.phase = 'confirm'; return; }
    exit();
  }, [exit]);
  const keepDrawing = useCallback(() => { setPhase('idle'); L.current.phase = 'idle'; }, []);
  const confirmYes = useCallback(() => exit(), [exit]);

  const done = useCallback(async () => {
    const l = L.current;
    if (l.busy) return;
    if (!l.strokes.length || !l.start) { exit(); return; }
    L.current.busy = true; setBusy(true); say(l.T('saving'));
    const r = await editor.commit([addInkCall(l.strokes, l.start, 'drawn')], 'Add drawing');
    if (r) {
      // saved: the committed drawing replaces the ghost; the stage says how to watch it, and nothing seeks
      exit();
      setAfter(true);
    } else {
      L.current.busy = false; setBusy(false);
      const st = editor.getState();
      say(l.T('notSaved', { why: st.error ?? editor.t(st.save) }), 'refused');
    }
  }, [editor, exit, say]);

  const undoStroke = useCallback(() => {
    const l = L.current;
    if (l.busy) return;
    if (!l.strokes.length) { say(l.T('nothingToUndo')); return; }
    // one session stroke = one add_ink stroke; a long stroke that was split is several, removed one at a time
    const next = l.strokes.slice(0, -1);
    L.current.strokes = next; L.current.ends = L.current.ends.slice(0, -1);
    setStrokes(next);
    if (!next.length) L.current.start = null;
    showSession(next); say('');
  }, [say, showSession]);

  const act = useCallback((a: InkKeyAction) => {
    const l = L.current;
    if (l.phase === 'confirm') { if (a.do === 'cancel' || a.do === 'leave') keepDrawing(); return; }
    switch (a.do) {
      case 'brush': setBrush(a.brush); break;
      case 'width': setWidthStep((s) => Math.max(0, Math.min(2, s + a.step)) as 0 | 1 | 2); break;
      case 'undoStroke': undoStroke(); break;
      case 'done': void done(); break;
      case 'cancel': case 'leave': requestLeave(); break;
      case 'spaceHint': say(l.T('spaceInMode')); break;
      default: break;
    }
  }, [done, keepDrawing, requestLeave, say, undoStroke]);

  // ---- keys: this mode owns every key while it is on (capture phase; inkKeys.ts)
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const onControl = !!el && !!el.closest(`[data-testid="${ID.toolbar}"], [data-testid="${ID.discardConfirm}"]`) && (el.tagName === 'BUTTON' || el.tagName === 'INPUT');
      handleInkKey(e, onControl, act);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on, act]);

  // ---- the mode registers how to leave; a play that starts, or a project that closes, ends or pauses it
  useEffect(() => { if (!on) return; inkSession.leave = requestLeave; return () => { if (inkSession.leave === requestLeave) inkSession.leave = null; }; }, [on, requestLeave]);
  useEffect(() => {
    if (!on) return;
    if (!state.doc) { exit(); return; }
    if (editor.player?.playing) { editor.player.pause(); say(L.current.T('spaceInMode')); }
  }, [on, state.tick, state.doc, editor, exit, say]);
  useEffect(() => { if (on) { say(L.current.T('modeHint')); setAfter(false); } }, [on, say]);
  useEffect(() => { if (on) L.current.style = { brush, color, width: widthOf(brush, widthStep) }; }, [on, brush, color, widthStep]);
  // the hint after «סיום» stays until the next key or click anywhere
  useEffect(() => {
    if (!after) return;
    const clear = () => setAfter(false);
    window.addEventListener('keydown', clear, true); window.addEventListener('pointerdown', clear, true);
    return () => { window.removeEventListener('keydown', clear, true); window.removeEventListener('pointerdown', clear, true); };
  }, [after]);
  // the question: the safe answer holds the focus when it appears (given by this commit, not by a later task)
  useLayoutEffect(() => { if (phase === 'confirm') focusNow(noRef.current); }, [phase]);

  // ---- capture
  const finishCapture = useCallback((cap: StrokeCapture, continues: boolean) => {
    const l = L.current;
    const prev = l.strokes.length ? sessionEnd(l.strokes, l.ends[l.ends.length - 1]!) : null;
    const r = finishStroke(cap.points, { ...l.style }, prev, cap.firstStamp, continues);
    if (!r) return;
    const next = [...l.strokes, ...r.strokes];
    L.current.strokes = next; L.current.ends = [...l.ends, ...r.strokes.map(() => cap.lastStamp)];
    setStrokes(next);
    if (r.split) say(l.T('strokeSplit'));
    showSession(next);
  }, [say, showSession]);
  const addPoint = useCallback((cap: StrokeCapture, clientX: number, clientY: number, stamp: number, rect: DOMRect): StrokeCapture => {
    const u = toUnits(clientX, clientY, rect);
    if (cap.add(u.x, u.y, stamp)) return cap;
    // the raw cap: this stroke ends here and the pen's line goes on in a new one that starts on the same point
    finishCapture(cap, cap.continues);
    const n = new StrokeCapture(true);
    n.add(u.x, u.y, stamp);
    return n;
  }, [finishCapture]);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = L.current;
    if (l.busy || l.phase === 'confirm') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (l.pointer !== null) {
      // a pen takes over from a touch (a resting palm); any other second pointer is ignored
      if (!(e.pointerType === 'pen' && l.pointerType === 'touch')) return;
      L.current.cap = null; L.current.pointer = null;
    } else if (e.pointerType === 'touch' && l.pointerType === 'pen') { return; }
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture refused: the move events still arrive over the surface */ }
    if (!l.strokes.length && !l.start) L.current.start = editor.playhead;
    const cap = new StrokeCapture();
    const rect = e.currentTarget.getBoundingClientRect();
    L.current.cap = addPoint(cap, e.clientX, e.clientY, e.timeStamp, rect);
    L.current.pointer = e.pointerId; L.current.pointerType = e.pointerType;
    setDrawing(true); redrawWet(L.current.cap);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = L.current;
    if (l.pointer !== e.pointerId || !l.cap) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const evs = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
    let cap = l.cap;
    for (const c of evs.length ? evs : [e.nativeEvent]) cap = addPoint(cap, c.clientX, c.clientY, c.timeStamp, rect);
    L.current.cap = cap;
    redrawWet(cap);
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = L.current;
    if (l.pointer !== e.pointerId || !l.cap) return;
    const cap = l.cap;
    L.current.cap = null; L.current.pointer = null; L.current.pointerType = '';
    setDrawing(false);
    finishCapture(cap, cap.continues);
    redrawWet(null); // the wet stroke is cleared at pen-up: the ghost shows the session
  };

  if (!on && !after) return null;
  const parentStyle = { left: box.left, top: box.top, width: box.width, height: box.height } as const;
  if (!on) return <div className="ink-after"><p className="ink-status" role="status" data-testid={ID.status}>{T('afterDone')}</p></div>;
  return (
    <>
      <div ref={overlay} className="ink-overlay" dir="ltr" style={parentStyle} role="group" aria-label={T('overlay')} data-testid={ID.overlay} data-state={drawing ? 'drawing' : 'idle'} data-strokes={strokes.length}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={wet} className="ink-wet" aria-hidden="true" data-testid={ID.wet} data-fallback={fallback ? 'true' : 'false'} />
      </div>
      <div className="ink-bar">
        <InkToolbar brush={brush} color={color} widthStep={widthStep} strokes={strokes.length} lang={lang} busy={busy}
          onBrush={setBrush} onColor={setColor} onWidth={setWidthStep} onUndo={undoStroke} onDone={() => void done()} onCancel={requestLeave} />
        <p className="ink-status" role="status" aria-live="polite" data-testid={ID.status} data-kind={status.kind}>{status.text}</p>
      </div>
      {phase === 'confirm' && (
        <div className="ink-confirm" role="alertdialog" aria-labelledby="ink-confirm-q" dir={lang === 'he' ? 'rtl' : 'ltr'} data-testid={ID.discardConfirm}>
          <p id="ink-confirm-q">{T('discardAsk')}</p>
          <div className="ink-confirm-row">
            <Button size="sm" variant="danger-quiet" onClick={confirmYes} data-testid={ID.discardYes}>{T('discardYes')}</Button>
            <Button ref={noRef} size="sm" variant="primary" onClick={keepDrawing} data-testid={ID.discardNo}>{T('discardNo')}</Button>
          </div>
        </div>
      )}
    </>
  );
}
