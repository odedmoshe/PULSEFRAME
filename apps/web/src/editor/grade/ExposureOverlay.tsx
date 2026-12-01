/**
 * Zebra «זברה» over the viewer (wave 8 grade; grade-plan §3.7/§4.2 with grade-verify C7): a separate <canvas aria-hidden> with
 * pointer-events none and the preview's box, mounted in App.tsx `.canvas-wrap` beside CanvasHandles. Drawn ONLY while paused (hidden
 * while the preview's data-quality is 'draft' or data-playing is 'true'; the chip then says grade.zebraPaused), only in the Colour workspace with zebra on
 * (zebraPref.ts). Static 45° stripes where luma ≥ 251 and a dot grid where luma ≤ 4 (scopeMarks.ts thresholds), drawn per pixel into
 * ImageData at the preview's width (at most 640): no fonts or filters. Exposes data-clipped-px, data-crushed-px and data-frame; never
 * read by the scopes (they select the preview by test id), never in a still or an export (it is a DOM canvas, not part of the picture).
 * The chip (SCOPE_TESTIDS.overlayNote, role=note) says grade.zebraNote and the legend grade.zebraLegend, or grade.zebraPaused while playing.
 * The counts are measurements of the picture on screen, not a verdict.
 */
import { useEffect, useRef, useState } from 'react';
import { useEditorState } from '../store.ts';
import { gradeT } from './grade.strings.ts';
import { SCOPE_TESTIDS as SID } from './grade.testids.ts';
import { lumaOf, ZEBRA_CLIPPED_LUMA, ZEBRA_CRUSHED_LUMA } from './scopeMarks.ts';
import { readZebra, subscribeZebra } from './zebraPref.ts';
import './exposure.css';

/** Set when the overlay is built and grade-proof.scopes.ts G15/G16 pass. */
export const ZEBRA_BUILT = true;
const MAX_W = 640;

export function ExposureOverlay() {
  const { state } = useEditorState();
  const g = gradeT(state.lang);
  const [on, setOn] = useState(readZebra);
  useEffect(() => subscribeZebra(setOn), []);
  const active = ZEBRA_BUILT && on && state.workspace === 'color';
  const ref = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState(false);
  const [counts, setCounts] = useState<{ clipped: number; crushed: number; frame: string } | null>(null);
  const [box, setBox] = useState({ left: 0, top: 0, width: 0, height: 0 });
  useEffect(() => {
    if (!active) { setCounts(null); return; }
    const preview = document.querySelector<HTMLCanvasElement>('[data-testid=preview]');
    const out = ref.current;
    if (!preview || !out) return;
    const small = document.createElement('canvas');
    const place = () => {
      const parent = out.parentElement, c = preview.getBoundingClientRect();
      if (!parent) return;
      const p = parent.getBoundingClientRect();
      const next = { left: c.left - p.left + parent.scrollLeft - parent.clientLeft, top: c.top - p.top + parent.scrollTop - parent.clientTop, width: c.width, height: c.height };
      setBox((b) => (b.left === next.left && b.top === next.top && b.width === next.width && b.height === next.height ? b : next));
    };
    const paint = () => {
      place();
      const isDraft = preview.dataset.quality === 'draft' || preview.dataset.playing === 'true'; // moving: playing, shuttling or scrubbing, at any picture size
      setDraft(isDraft);
      const ctx = out.getContext('2d');
      if (!ctx) return;
      if (isDraft || !preview.width || !preview.height) { ctx.clearRect(0, 0, out.width, out.height); setCounts(null); return; } // C7: nothing is drawn while playing
      const w = Math.min(preview.width, MAX_W), h = Math.max(1, Math.round((w * preview.height) / preview.width));
      small.width = w; small.height = h;
      const sctx = small.getContext('2d', { willReadFrequently: true })!;
      sctx.drawImage(preview, 0, 0, w, h);
      const src = sctx.getImageData(0, 0, w, h).data;
      out.width = w; out.height = h;
      const img = ctx.createImageData(w, h);
      let clipped = 0, crushed = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, l = lumaOf(src[i]!, src[i + 1]!, src[i + 2]!);
        if (l >= ZEBRA_CLIPPED_LUMA) {
          clipped++;
          const light = (x + y) % 8 < 4; // static stripes at 45°, period 8 px: half white, half black
          img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 0; img.data[i + 3] = 153;
        } else if (l <= ZEBRA_CRUSHED_LUMA) {
          crushed++;
          if (x % 4 < 2 && y % 4 < 2) { img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = 204; } // a dot grid, 4 px apart
        }
      }
      ctx.putImageData(img, 0, 0);
      setCounts({ clipped, crushed, frame: preview.dataset.frame ?? '' });
    };
    paint();
    const mo = new MutationObserver(paint);
    mo.observe(preview, { attributes: true, attributeFilter: ['data-frame', 'data-quality', 'data-playing', 'width', 'height'] });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(preview); if (out.parentElement) ro?.observe(out.parentElement);
    return () => { mo.disconnect(); ro?.disconnect(); };
  }, [active]);
  if (!active) return null;
  return (
    <>
      <canvas ref={ref} className="exposure-overlay" aria-hidden="true" data-testid={SID.overlay} data-state={draft ? 'paused-only' : 'shown'}
        data-clipped-px={counts?.clipped} data-crushed-px={counts?.crushed} data-frame={counts?.frame}
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }} />
      <p className="exposure-overlay-note" role="note" data-testid={SID.overlayNote}>{draft ? g('zebraPaused') : `${g('zebraNote')} · ${g('zebraLegend')}`}</p>
    </>
  );
}
