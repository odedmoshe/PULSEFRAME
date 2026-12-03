/**
 * The clip panel of a drawing (wave 8 ink), registered for the drawn kind `ink` (drawnPanels.tsx): «הופעה» כפי שצויר / הכול מיד and
 * «היעלמות בסוף» (one edit_ink each), the chip «לא נבדק בעין», «הציור לא מסתיים לפני סוף הקליפ» when the clip is shorter than the drawing,
 * the other-format note, the neon note when this browser cannot blur. Follow is the carrier's Position tab (set_clip_follow); no text
 * control, no stroke editing.
 */
import * as T from '@pulseframe/time';
import { inkDrawMs, isInkPayload, type InkPlay } from '@pulseframe/core';
import { registerDrawnPanel, type DrawnPanelProps } from '../drawnPanels.tsx';
import { Seg, Switch } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { INK_TESTIDS as ID } from './ink.testids.ts';
import { inkT } from './ink.strings.ts';
import { INK_UI_BUILT } from './InkMode.tsx';
import './ink.css';

/** Whether this browser's canvas draws blur (the neon glow); read once. */
const canBlur = (): boolean => typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

export function InkPanel({ clip, lang }: DrawnPanelProps) {
  const { editor, state } = useEditorState();
  const t = inkT(lang);
  if (!isInkPayload(clip.drawn)) return null;
  const ink = clip.drawn;
  const ms = inkDrawMs(ink);
  const clipMs = T.toSeconds(clip.duration) * 1000;
  const fades = !!clip.keyframes?.opacity?.length;
  const otherFormat = Object.keys(state.doc?.variants ?? {}).length > 0;
  const neon = ink.strokes.some((s) => s.brush === 'neon');
  const edit = (args: { play?: InkPlay; fadeOut?: true }, label: string) => void editor.commit([{ op: 'edit_ink', args: { clipId: clip.id, ...args } }], label);
  return (
    <div className="ink-panel" data-testid={ID.panel} dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <Seg<InkPlay> label={t('play')} size="sm" value={ink.play} onChange={(v) => { if (v !== ink.play) edit({ play: v }, 'Change drawing appearance'); }}
        options={[{ value: 'drawn', label: t('play.drawn'), testId: ID.playDrawn }, { value: 'all', label: t('play.all'), testId: ID.playAll }]} />
      <Switch label={t('fadeOut')} checked={fades} disabled={fades} testId={ID.fadeOut} onChange={(v) => { if (v) edit({ fadeOut: true }, 'Fade out drawing'); }} />
      <span className="ink-chip" data-testid={ID.notLooked}>{t('notLooked')}</span>
      <span className="ink-count">{t('strokesCount', { n: ink.strokes.length })}</span>
      <ul className="ink-notes">
        {ink.play === 'drawn' && clipMs < ms && <li data-testid={ID.notEnds}>{t('notEnds')}</li>}
        {otherFormat && <li data-testid={ID.otherFormat}>{t('otherFormat')}</li>}
        {neon && !canBlur() && <li data-testid={ID.neonNote}>{t('neonNeedsBlur')}</li>}
        <li>{t('noStrokesAgain')}</li>
      </ul>
    </div>
  );
}
if (INK_UI_BUILT) registerDrawnPanel('ink', InkPanel);
