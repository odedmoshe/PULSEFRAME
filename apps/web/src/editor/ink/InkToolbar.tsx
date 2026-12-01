/**
 * The toolbar of the drawing mode (wave 8 ink): brushes «טוש» «מדגש» «ניאון» (1–3), «צבע», «עובי» דק / בינוני / עבה ([ and ];
 * core INK_WIDTHS), «בטלו קו», «סיום», «ביטול»; role toolbar, follows the reading direction (the stage and the strokes are never
 * mirrored: the toolbar sits beside the picture, the overlay inside it is dir=ltr).
 */
import type { InkBrush } from '@pulseframe/core';
import { Button, Seg } from '../../ds/index.ts';
import { INK_TESTIDS as ID } from './ink.testids.ts';
import { inkT } from './ink.strings.ts';

export interface InkToolbarProps {
  brush: InkBrush; color: string; widthStep: 0 | 1 | 2; strokes: number; lang: 'he' | 'en';
  onBrush: (b: InkBrush) => void; onColor: (c: string) => void; onWidth: (s: 0 | 1 | 2) => void;
  onUndo: () => void; onDone: () => void; onCancel: () => void;
  busy?: boolean;
}
const BRUSH_IDS = { marker: ID.brushMarker, highlighter: ID.brushHighlighter, neon: ID.brushNeon } as const;
const WIDTH_IDS = [ID.widthThin, ID.widthMedium, ID.widthThick] as const;
const WIDTH_KEYS = ['width.thin', 'width.medium', 'width.thick'] as const;

export function InkToolbar(p: InkToolbarProps) {
  const T = inkT(p.lang);
  return (
    <div className="ink-toolbar" role="toolbar" aria-label={T('toolbar')} dir={p.lang === 'he' ? 'rtl' : 'ltr'} data-testid={ID.toolbar} data-strokes={p.strokes}>
      <Seg<InkBrush> label={T('mode')} size="sm" value={p.brush} onChange={p.onBrush}
        options={(['marker', 'highlighter', 'neon'] as const).map((b, i) => ({ value: b, label: `${T(`brush.${b}`)}`, ariaLabel: `${T(`brush.${b}`)} (${i + 1})`, testId: BRUSH_IDS[b] }))} />
      <label className="ink-colour">
        <span>{T('colour')}</span>
        <input type="color" value={p.color.toLowerCase()} aria-label={T('colourFor')} data-testid={ID.colour} onChange={(e) => p.onColor(e.target.value.toUpperCase())} />
      </label>
      <Seg<'0' | '1' | '2'> label={T('width')} size="sm" value={String(p.widthStep) as '0' | '1' | '2'} onChange={(v) => p.onWidth(Number(v) as 0 | 1 | 2)}
        options={([0, 1, 2] as const).map((s) => ({ value: String(s) as '0' | '1' | '2', label: T(WIDTH_KEYS[s]), testId: WIDTH_IDS[s] }))} />
      <span className="ink-count" aria-live="off">{T('strokesCount', { n: p.strokes })}</span>
      <Button size="sm" variant="ghost" onClick={p.onUndo} disabled={p.strokes === 0 || p.busy} data-testid={ID.undoStroke}>{T('undoStroke')}</Button>
      <span className="ink-space" />
      <Button size="sm" variant="primary" onClick={p.onDone} disabled={p.busy} data-testid={ID.done}>{T('done')}</Button>
      <Button size="sm" variant="secondary" onClick={p.onCancel} disabled={p.busy} data-testid={ID.cancel}>{T('cancel')}</Button>
    </div>
  );
}
