/** The displayed canvas' rect relative to its overlay's parent (the same measure as TrackPicker and CanvasHandles): physical left/top, re-measured on resize. */
import { useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

export interface OverlayRect { left: number; top: number; width: number; height: number }
export function useOverlayRect(canvas: HTMLCanvasElement | null, root: RefObject<HTMLElement | null>, active: boolean): OverlayRect {
  const [rect, setRect] = useState<OverlayRect>({ left: 0, top: 0, width: 0, height: 0 });
  const measure = (parent: HTMLElement): OverlayRect => {
    const c = canvas!.getBoundingClientRect(), p = parent.getBoundingClientRect();
    return { left: c.left - p.left + parent.scrollLeft - parent.clientLeft, top: c.top - p.top + parent.scrollTop - parent.clientTop, width: c.width, height: c.height };
  };
  useLayoutEffect(() => {
    const parent = root.current?.parentElement;
    if (!canvas || !parent || !active) return;
    const next = measure(parent);
    setRect((r) => (r.left === next.left && r.top === next.top && r.width === next.width && r.height === next.height ? r : next));
  });
  useEffect(() => {
    const parent = root.current?.parentElement;
    if (!canvas || !parent || !active || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setRect(measure(parent)));
    ro.observe(canvas);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [canvas, active]); // eslint-disable-line react-hooks/exhaustive-deps
  return rect;
}
