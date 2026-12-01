/**
 * The captions on the picture (owner report 2026-12-01, row 5): the caption under the playhead has a box over the preview.
 * A click chooses it as the object (the inspector shows every style control of its track and its words). Drag it: ONE `set_caption_style` commit sets the caption track's offsetX / offsetY (captions share one style, so the whole track
 * moves; in a viewed format `update_variant` does it for that format). Arrow keys nudge it. Double-click or Enter edits the words in
 * place: Enter commits through the existing phrase ops (`update_cue` for a hand-written cue, `correct_transcript` for a transcript
 * phrase; a viewed format opens the speech panel as the lane's cue click does, `editor.openSpeechAt`), Escape cancels.
 * Geometry mirrors drawCaption (packages/engine/src/compositor2d.ts); the box is an overlay, never part of a still or an export.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import * as T from '@pulseframe/time';
import { captionAt, TEXT_MAX_WIDTH_FRAC, wrapWords, type CaptionLayer } from '@pulseframe/engine';
import { useEditorState } from './store.ts';
import { CAP_STRINGS } from './captions.strings.ts';
import './interactions.css';

const clamp = (v: number) => Math.max(-0.5, Math.min(0.5, Math.round(v * 10000) / 10000));
let measurer: CanvasRenderingContext2D | null = null;

/** The block of a caption in frame pixels: left, top, width, height (the padding included), as drawCaption lays it out. */
function blockOf(layer: CaptionLayer, fw: number, fh: number) {
  const s = layer.style;
  measurer ??= document.createElement('canvas').getContext('2d');
  const ctx = measurer;
  const px = s.sizeFrac * fh * (s.preset === 'word-pop' ? 1.35 : 1);
  const texts = layer.words.map((w) => w.text);
  if (!ctx || !texts.length) return null;
  ctx.font = `${s.fontWeight} ${px}px "${s.fontFamily}"`;
  const widths = texts.map((x) => ctx.measureText(x).width);
  const space = ctx.measureText(' ').width;
  const lines = wrapWords(widths, space, fw * TEXT_MAX_WIDTH_FRAC);
  const blockW = Math.max(...lines.map((l) => l.reduce((n, i) => n + widths[i]!, 0) + space * (l.length - 1)));
  const blockH = px * 1.25 * lines.length;
  const pad = px * 0.3, margin = s.marginFrac * fh;
  const top = (s.position === 'top' ? margin + pad : s.position === 'center' ? (fh - blockH) / 2 : fh - margin - pad - blockH) + (s.offsetY ?? 0) * fh;
  const midX = fw / 2 + (s.offsetX ?? 0) * fw;
  return { left: midX - blockW / 2 - pad, top: top - pad * 0.7, width: blockW + pad * 2, height: blockH + pad * 1.4, px };
}

export function CaptionOnPicture({ canvas }: { canvas: HTMLCanvasElement | null }) {
  const { editor, state } = useEditorState();
  const L = CAP_STRINGS[state.lang];
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [rect, setRect] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [shift, setShift] = useState<{ dx: number; dy: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  useLayoutEffect(() => {
    const parent = root.current?.parentElement;
    if (!canvas || !parent) return;
    const c = canvas.getBoundingClientRect(), p = parent.getBoundingClientRect();
    const next = { left: c.left - p.left + parent.scrollLeft - parent.clientLeft, top: c.top - p.top + parent.scrollTop - parent.clientTop, width: c.width, height: c.height };
    setRect((r) => (r.left === next.left && r.top === next.top && r.width === next.width && r.height === next.height ? r : next));
  });

  const doc = editor.viewDoc;
  const seq = doc?.sequences[doc.mainSequenceId];
  let layer: CaptionLayer | null = null;
  if (doc && seq) {
    const at = T.frameTime(editor.frame, doc.settings.frameRate);
    for (const tr of seq.tracks) { layer = captionAt(doc, seq, tr, at); if (layer) break; }
  }
  const b = doc && layer && rect.width > 0 ? blockOf(layer, doc.settings.width, doc.settings.height) : null;
  const shell = (inner: React.ReactNode) => <div className="ch-clip" data-testid="caption-handles-clip"><div ref={root} className="ch-root" dir="ltr" data-testid="caption-handles" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>{inner}</div></div>;
  if (!doc || !layer || !b) return shell(null);

  const k = rect.width / doc.settings.width;
  const style = layer.style;
  const viewed = state.viewVariantId;
  const move = (dx: number, dy: number) => {
    const patch = { offsetX: clamp((style.offsetX ?? 0) + dx), offsetY: clamp((style.offsetY ?? 0) + dy) };
    if (patch.offsetX === (style.offsetX ?? 0) && patch.offsetY === (style.offsetY ?? 0)) return;
    void editor.commit(viewed ? [{ op: 'update_variant', args: { variantId: viewed, captionStyle: patch } }] : [{ op: 'set_caption_style', args: { trackId: layer!.trackId, style: patch } }], 'Move captions');
  };
  /** The words being edited: the whole cue, or the whole transcript phrase this page belongs to. */
  const source = () => {
    for (const tr of seq!.tracks) for (const c of tr.clips) if (c.id === layer!.sourceId && c.type === 'caption') return { kind: 'cue' as const, id: c.id, text: c.text };
    for (const [assetId, tr] of Object.entries(doc.transcripts)) { const s = tr.segments.find((x) => x.id === layer!.sourceId); if (s) return { kind: 'phrase' as const, id: s.id, assetId, text: s.text }; }
    return null;
  };
  const edit = () => {
    if (viewed) { editor.openSpeechAt(T.frameTime(editor.frame, editor.rate)); return; }
    if (source()) setEditing(layer!.sourceId);
  };
  const save = (text: string) => {
    const src = source();
    setEditing(null);
    const words = text.trim();
    if (!src || !words || words === src.text) return;
    void editor.commit([src.kind === 'cue' ? { op: 'update_cue', args: { clipId: src.id, text: words } } : { op: 'correct_transcript', args: { assetId: src.assetId, segmentId: src.id, text: words } }], 'Edit caption');
  };

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const mv = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
    d.moved = true;
    setShift({ dx: e.clientX - d.x, dy: e.clientY - d.y });
  };
  const up = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setShift(null);
    if (d.moved) move((e.clientX - d.x) / rect.width, (e.clientY - d.y) / rect.height);
    else choose();
  };
  /**
   * A click (no drag) chooses the caption as the object (owner report 2026-12-01): a cue of a manual track is selected as the clip
   * it is; a caption of a transcript-following track is chosen through its phrase (editor.pickCaption). The inspector then shows
   * every style control of the caption's track, and its words.
   */
  const choose = () => {
    const src = source();
    if (src?.kind === 'cue') { if (!(state.selection.length === 1 && state.selection[0] === src.id)) editor.select(src.id); return; }
    const pk = state.captionPick;
    if (!(pk && pk.trackId === layer!.trackId && pk.sourceId === layer!.sourceId)) editor.pickCaption({ trackId: layer!.trackId, sourceId: layer!.sourceId, frame: editor.frame });
  };
  const chosen = state.selection.includes(layer.sourceId) || (state.captionPick?.trackId === layer.trackId && state.captionPick.sourceId === layer.sourceId);
  const key = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && drag.current) { drag.current = null; setShift(null); return; }
    if (e.key === 'Enter') { e.preventDefault(); edit(); return; }
    if (e.key === ' ') { e.preventDefault(); choose(); return; }
    const a: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const v = a[e.key];
    if (!v) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.05 : 0.01;
    move(v[0] * step, v[1] * step);
  };
  const box = { left: b.left * k + (shift?.dx ?? 0), top: b.top * k + (shift?.dy ?? 0), width: b.width * k, height: b.height * k };
  const src = editing === layer.sourceId ? source() : null;
  return shell(
    <>
      <button type="button" className={`ch-caption${chosen ? ' is-chosen' : ''}`} data-testid="caption-on-picture" data-chosen={chosen ? 'true' : undefined} aria-pressed={chosen} aria-label={L.onPicture} title={L.onPicture} style={box}
        onPointerDown={down} onPointerMove={mv} onPointerUp={up} onPointerCancel={() => { drag.current = null; setShift(null); }} onDoubleClick={edit} onKeyDown={key} />
      {src && (
        <input className="ch-caption-edit" data-testid="caption-edit" aria-label={L.editWords} defaultValue={src.text} autoFocus dir="auto"
          style={{ left: box.left, top: box.top, width: Math.max(box.width, 220 * 0.9), minHeight: box.height, fontSize: Math.max(12, b.px * k) }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(e.currentTarget.value); } else if (e.key === 'Escape') setEditing(null); }}
          onBlur={(e) => save(e.currentTarget.value)} />
      )}
    </>,
  );
}
