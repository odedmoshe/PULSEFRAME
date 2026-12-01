/**
 * «עקומות» — the curves block under the grade's sliders (wave 8 grade; grade-plan §3.7 with grade-verify C3, C11). Mounted by
 * InspectorObject.tsx ColourTab after ManualGrade. A master, red, green and blue curve of 2–12 points on 0..255; every edit is one
 * registered op (set_grade_curves) through editor.commit. While a point moves (a key held, a drag) the picture shows the uncommitted
 * curve through editor.previewGrade, at most once per animation frame; ONE commit on keyup / pointer release, and previewGrade(id, null)
 * after the commit resolved. The status line is visible text without aria-live (the point's own aria-valuetext is what is announced);
 * only refusals go to the live region. The graph is LTR in both languages. Nothing here calls a curve good or checked.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  canonicalGradeCurves, findClip, gradeCurveTable, gradeCurvePreset, gradeCurvesKey, GRADE_CURVE_CHANNELS, GRADE_CURVE_GRID, GRADE_CURVE_IDENTITY, GRADE_CURVE_PRESETS,
  type Clip, type GradeCurve, type GradeCurveChannel, type GradeCurves, type OpCall,
} from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import { Section } from '../Section.tsx';
import { addPointAfter, curveKeyAction, deletePoint, GRADE_CURVE_HIT_RADIUS, movePoint } from './gradeCurveEdit.ts';
import { gradeT, pointLabel, pointValueText, presetName } from './grade.strings.ts';
import { GRADE_TESTIDS } from './grade.testids.ts';
import './curves.css';

/** Set when the block is built; G11 and G12 (grade-proof.ui.ts) drive it. */
export const CURVES_UI_BUILT = true;

const GP = 12, GS = 280, SCALE = (GS - 2 * GP) / GRADE_CURVE_GRID;
const px = (x: number) => GP + x * SCALE, py = (y: number) => GS - GP - y * SCALE;
const LETTER: Record<GradeCurveChannel, string> = { master: 'M', r: 'R', g: 'G', b: 'B' };
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** One uncommitted edit: the channel's whole curve as it will be saved. `sent` marks the one commit it gets. */
interface Draft { channel: GradeCurveChannel; curve: GradeCurve; sent: boolean }
const identity = (): GradeCurve => GRADE_CURVE_IDENTITY.map((p) => [...p]) as GradeCurve;
const gradeOf = (clip: Clip) => ('effects' in clip ? clip.effects : undefined)?.find((e) => e.type === 'color.grade');

/** The curve as a table, or null while core's tables are not built (the line is then drawn straight between the points). */
function tableOf(curve: GradeCurve): Uint8Array | null { try { return gradeCurveTable(curve); } catch { return null; } }

export function CurvesBlock({ clip }: { clip: Clip }) {
  if (clip.type === 'caption') return null;
  return <CurvesInner key={clip.id} clip={clip} />;
}

function CurvesInner({ clip }: { clip: Clip }) {
  const { editor, state } = useEditorState();
  const lang = state.lang;
  const g = gradeT(lang);
  const gpu = !!state.gpu?.available;
  const stored: GradeCurves | undefined = gradeOf(clip)?.curves;
  const [channel, setChannel] = useState<GradeCurveChannel>('master');
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [refusal, setRefusal] = useState('');
  const draftRef = useRef<Draft | null>(null);
  const storedRef = useRef(stored); storedRef.current = stored;
  const frame = useRef(0);
  const drag = useRef<{ index: number; pointer: number } | null>(null);
  const held = useRef(false);
  const want = useRef<{ channel: GradeCurveChannel; index: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({});
  const graphId = useId(); // the tabs' panel: the graph of the channel chosen
  const alive = useRef(true);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; cancelAnimationFrame(frame.current); if (draftRef.current) editor.previewGrade(clip.id, null); }; }, [editor, clip.id]);

  const curveOf = (ch: GradeCurveChannel, d: Draft | null = draft): GradeCurve => (d && d.channel === ch ? d.curve : stored?.[ch] ?? identity());
  const shown = curveOf(channel);
  const withDraft = (d: Draft): GradeCurves | null => canonicalGradeCurves({ ...(storedRef.current ?? {}), [d.channel]: d.curve });
  const hasCurves = !!stored && GRADE_CURVE_CHANNELS.some((c) => stored[c]);
  const off = !gpu;

  // the focus the last add/delete asked for, given once the point it names is drawn (no timer: a layout effect after the render)
  useLayoutEffect(() => {
    const w = want.current;
    if (!w || w.channel !== channel) return;
    const el = svg.current?.querySelector<SVGElement>(`[data-testid="${GRADE_TESTIDS.point}"][data-index="${w.index}"]`);
    if (el) { want.current = null; el.focus(); }
  });

  const setWork = (d: Draft | null) => { draftRef.current = d; setDraftState(d); };
  const schedule = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const d = draftRef.current;
      if (d) editor.previewGrade(clip.id, { curves: withDraft(d) });
    });
  };
  /** ONE commit of the draft; the picture goes back to the document only after it resolved and only when nothing newer is moving. */
  const commitDraft = async () => {
    const d = draftRef.current;
    if (!d || d.sent) return;
    d.sent = true;
    cancelAnimationFrame(frame.current); frame.current = 0;
    const next = withDraft(d);
    const done = () => { if (draftRef.current === d) { setWork(null); editor.previewGrade(clip.id, null); } };
    if (gradeCurvesKey(next) === gradeCurvesKey(storedRef.current)) { done(); return; }
    const r = await editor.commit(() => (findClip(editor.getState().doc!, clip.id) ? [{ op: 'set_grade_curves', args: { clipId: clip.id, curves: next } } as OpCall] : null), 'Colour curves');
    if (!r) setRefusal(editor.getState().error ?? '');
    if (alive.current) done();
  };
  const start = (index: number, curve: GradeCurve): Draft => { const d = { channel, curve, sent: false }; setWork(d); setSel(index); setRefusal(''); return d; };

  const onKeyDown = (index: number) => (e: ReactKeyboardEvent<SVGCircleElement>) => {
    const act = curveKeyAction(e.key, e.shiftKey);
    if (e.key === 'Escape' && drag.current) { e.preventDefault(); e.stopPropagation(); drag.current = null; setWork(null); editor.previewGrade(clip.id, null); return; }
    if (!act) return;
    e.preventDefault(); e.stopPropagation();
    if (off || e.repeat && act.kind !== 'move') return;
    const cur = curveOf(channel, draftRef.current);
    if (act.kind === 'move') {
      held.current = true;
      start(index, movePoint(cur, index, act.dx, act.dy));
      schedule();
    } else if (act.kind === 'add') {
      let table: Uint8Array | null = null;
      try { table = gradeCurveTable(cur); } catch { table = null; }
      if (!table) { setRefusal(g('notBuilt')); return; }
      const r = addPointAfter(cur, index, table);
      if ('refused' in r) { setRefusal(g(r.refused)); return; }
      want.current = { channel, index: r.index };
      start(r.index, r.curve);
      void commitDraft();
    } else {
      const r = deletePoint(cur, index);
      if ('refused' in r) { setRefusal(g(r.refused)); return; }
      want.current = { channel, index: r.focus };
      start(r.focus, r.curve);
      void commitDraft();
    }
  };
  const onKeyUp = (e: ReactKeyboardEvent<SVGCircleElement>) => {
    if (!ARROWS.has(e.key) || !held.current) return;
    held.current = false;
    void commitDraft();
  };
  const onBlur = () => { if (held.current) { held.current = false; void commitDraft(); } };

  const toCode = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * GS, y = ((e.clientY - r.top) / r.height) * GS;
    return { x: Math.round((x - GP) / SCALE), y: Math.round((GS - GP - y) / SCALE) };
  };
  const onPointerDown = (index: number) => (e: ReactPointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.currentTarget.focus();
    setSel(index);
    if (off) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { index, pointer: e.pointerId };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGCircleElement>) => {
    const dr = drag.current;
    if (!dr || dr.pointer !== e.pointerId) return;
    const cur = curveOf(channel, draftRef.current), p = cur[dr.index]!, to = toCode(e);
    const next = movePoint(cur, dr.index, to.x - p[0], to.y - p[1]);
    if (next[dr.index]![0] === p[0] && next[dr.index]![1] === p[1] && draftRef.current) return;
    start(dr.index, next);
    schedule();
  };
  const onPointerUp = (e: ReactPointerEvent<SVGCircleElement>) => {
    const dr = drag.current;
    if (!dr || dr.pointer !== e.pointerId) return;
    drag.current = null;
    void commitDraft();
  };
  const onPointerCancel = (e: ReactPointerEvent<SVGCircleElement>) => {
    if (drag.current?.pointer !== e.pointerId) return;
    drag.current = null; setWork(null); editor.previewGrade(clip.id, null);
  };

  const preset = (id: (typeof GRADE_CURVE_PRESETS)[number]['id']) => {
    if (off) return;
    setRefusal('');
    void editor.commit([{ op: 'set_grade_curves', args: { clipId: clip.id, curves: gradeCurvePreset(id) } }], 'Colour curves').then((r) => { if (!r) setRefusal(editor.getState().error ?? ''); });
  };
  const reset = () => {
    if (off || !hasCurves) return;
    setRefusal('');
    void editor.commit([{ op: 'set_grade_curves', args: { clipId: clip.id, curves: null } }], 'Reset colour curves').then((r) => { if (!r) setRefusal(editor.getState().error ?? ''); });
  };
  /** A typed «כניסה» / «יציאה»: committed when the field is left or Enter is pressed (the number input's own change). */
  const typed = (which: 'in' | 'out', text: string) => {
    if (off || sel === null || text.trim() === '') return;
    const v = Number(text);
    if (!Number.isFinite(v)) return;
    const cur = curveOf(channel, draftRef.current), p = cur[sel];
    if (!p) return;
    const next = which === 'in' ? movePoint(cur, sel, v - p[0], 0) : movePoint(cur, sel, 0, v - p[1]);
    if (next[sel]![0] === p[0] && next[sel]![1] === p[1]) return;
    start(sel, next);
    void commitDraft();
  };

  // the drawn lines: the table of each curve (or straight segments between the points while core's tables are not built)
  const key = (c: GradeCurve) => c.map((p) => `${p[0]},${p[1]}`).join(' ');
  const lineOf = (c: GradeCurve) => {
    const t = tableOf(c);
    return t ? Array.from(t, (y, x) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(' ') : c.map((p) => `${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(' ');
  };
  const lines = useMemo(() => Object.fromEntries(GRADE_CURVE_CHANNELS.map((c) => [c, lineOf(curveOf(c))])), [key(curveOf('master')), key(curveOf('r')), key(curveOf('g')), key(curveOf('b'))]); // eslint-disable-line react-hooks/exhaustive-deps
  const approx = !tableOf(shown);
  const tabName = (c: GradeCurveChannel) => g(`tab.${c}`);
  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault(); e.stopPropagation();
    const i = GRADE_CURVE_CHANNELS.indexOf(channel), rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : -(rtl ? -1 : 1);
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? GRADE_CURVE_CHANNELS.length - 1 : (i + step + GRADE_CURVE_CHANNELS.length) % GRADE_CURVE_CHANNELS.length;
    const to = GRADE_CURVE_CHANNELS[j]!;
    setChannel(to); setSel(null);
    tabs.current[to]?.focus();
  };

  const point = sel !== null ? shown[sel] : undefined;
  return (
    <Section id="curves" title={g('curves')} help={g('help')}>
      <div className="gc" data-testid={GRADE_TESTIDS.block} data-state={gpu ? 'ready' : 'no-gpu'}>
        {off && <p className="muted" role="note">{editor.t('look.gpu.needed')}</p>}
        <div role="tablist" aria-label={g('curves')} className="gc-tabs">
          {GRADE_CURVE_CHANNELS.map((c) => (
            <button key={c} type="button" role="tab" id={`${graphId}-tab-${c}`} ref={(el) => { tabs.current[c] = el; }} aria-selected={channel === c} aria-controls={graphId} tabIndex={channel === c ? 0 : -1} className="gc-tab" data-testid={GRADE_TESTIDS.tab} data-channel={c}
              data-has-curve={!!(draft?.channel === c ? draft.curve : stored?.[c]) || undefined}
              onClick={() => { setChannel(c); setSel(null); }} onKeyDown={onTabKey}>{tabName(c)}</button>
          ))}
        </div>
        <svg ref={svg} id={graphId} className="gc-graph" {...{ dir: 'ltr' }} style={{ direction: 'ltr' }} viewBox={`0 0 ${GS} ${GS}`} role="tabpanel" aria-labelledby={`${graphId}-tab-${channel}`} data-testid={GRADE_TESTIDS.graph} data-channel={channel} data-approx={approx || undefined}>
          {[0.25, 0.5, 0.75].map((f) => <g key={f}><line x1={px(255 * f)} x2={px(255 * f)} y1={py(0)} y2={py(255)} className="gc-rule" /><line x1={px(0)} x2={px(255)} y1={py(255 * f)} y2={py(255 * f)} className="gc-rule" /></g>)}
          <line x1={px(0)} y1={py(0)} x2={px(255)} y2={py(255)} className="gc-ident" />
          {GRADE_CURVE_CHANNELS.filter((c) => c !== channel && (draft?.channel === c || stored?.[c])).map((c) => (
            <g key={c} className="gc-other"><polyline points={lines[c]} /><text x={px(255) - 2} y={py(curveOf(c).at(-1)![1]) + 10} textAnchor="end">{LETTER[c]}</text></g>
          ))}
          <polyline points={lines[channel]} className="gc-line" />
          {shown.map((p, i) => (
            <g key={i}>
              <circle cx={px(p[0])} cy={py(p[1])} r={6} className="gc-dot" data-selected={sel === i || undefined} aria-hidden="true" />
              <circle cx={px(p[0])} cy={py(p[1])} r={GRADE_CURVE_HIT_RADIUS} className="gc-hit" tabIndex={0} role="slider" data-testid={GRADE_TESTIDS.point} data-index={i} data-channel={channel}
                aria-label={pointLabel(lang, channel, i + 1, shown.length)} aria-valuemin={0} aria-valuemax={GRADE_CURVE_GRID} aria-valuenow={p[1]} aria-valuetext={pointValueText(lang, p[0], p[1])} aria-orientation="vertical" aria-disabled={off || undefined}
                onFocus={() => setSel(i)} onBlur={onBlur} onKeyDown={onKeyDown(i)} onKeyUp={onKeyUp} onPointerDown={onPointerDown(i)} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} />
            </g>
          ))}
        </svg>
        <div className="gc-fields">
          <label>{g('in')}
            <input type="number" dir="ltr" min={0} max={GRADE_CURVE_GRID} step={1} data-testid={GRADE_TESTIDS.inField} aria-disabled={off || sel === null || sel === 0 || sel === shown.length - 1 || undefined}
              readOnly={off || sel === null || sel === 0 || sel === shown.length - 1} key={`in${channel}:${sel}:${point?.[0] ?? ''}`} defaultValue={point?.[0] ?? ''}
              onBlur={(e) => typed('in', e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); typed('in', e.currentTarget.value); } }} />
          </label>
          <label>{g('out')}
            <input type="number" dir="ltr" min={0} max={GRADE_CURVE_GRID} step={1} data-testid={GRADE_TESTIDS.outField} aria-disabled={off || sel === null || undefined} readOnly={off || sel === null}
              key={`out${channel}:${sel}:${point?.[1] ?? ''}`} defaultValue={point?.[1] ?? ''}
              onBlur={(e) => typed('out', e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); typed('out', e.currentTarget.value); } }} />
          </label>
        </div>
        <p className="muted gc-status" data-testid={GRADE_TESTIDS.status}>{point ? <bdi dir="ltr">{pointValueText(lang, point[0], point[1])}</bdi> : ''}</p>
        <p className="gc-refusal" role="status" aria-live="polite" data-testid={GRADE_TESTIDS.refusal}>{refusal}</p>
        <div className="gc-presets" role="group" aria-label={g('presets')}>
          {GRADE_CURVE_PRESETS.map((p) => <button key={p.id} type="button" className="ghost" data-testid={GRADE_TESTIDS.preset} data-preset={p.id} aria-disabled={off || undefined} onClick={() => preset(p.id)}>{presetName(lang, p.id)}</button>)}
          <button type="button" className="ghost" data-testid={GRADE_TESTIDS.reset} aria-disabled={off || !hasCurves || undefined} onClick={reset}>{g('reset')}</button>
        </div>
        <p className="muted pf-help" data-testid={GRADE_TESTIDS.presetsUnseen}>{g('presetsUnseen')}</p>
      </div>
    </Section>
  );
}
