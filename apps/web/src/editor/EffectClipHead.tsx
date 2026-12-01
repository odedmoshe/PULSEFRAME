/**
 * The head of the effects tab for an effect clip (an adjustment clip on an effects lane; owner report 2026-12-01 evening): when it
 * plays, its soft start and end (opacity keys, effectClip.logic.ts) and what it acts on. Its effects are listed under it by the
 * ordinary effect stack (LookPanel EffectsBlock: add, remove, reorder, on/off). Every change is one registered op.
 */
import * as T from '@pulseframe/time';
import type { Clip } from '@pulseframe/core';
import { useEditorState } from './store.ts';
import { EFFECT_CLIP_STRINGS } from './effectClip.strings.ts';
import { softFadeOps, softFades } from './effectClip.logic.ts';

export function EffectClipHead({ clip }: { clip: Clip }) {
  const { editor, state } = useEditorState();
  if (clip.type !== 'adjustment') return null;
  const S = EFFECT_CLIP_STRINGS[state.lang];
  const rate = editor.rate;
  const sec = (t: T.RationalTime) => `${T.toSeconds(t).toFixed(1)}`;
  const { inF, outF } = softFades(clip, rate);
  const set = (a: number, b: number) => {
    const op = softFadeOps(clip, rate, a, b);
    if (op) void editor.commit([op], 'Effect clip: soft start and end');
  };
  const field = (label: string, value: number, testId: string, on: (n: number) => void) => (
    <label>
      <span>{label}</span>
      <input type="number" min={0} step={1} defaultValue={value} key={`${clip.id}:${value}`} data-testid={testId}
        onBlur={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n) && n !== value) on(n); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
  return (
    <div className="fields fx-clip-head" data-testid="fx-clip-head">
      <p className="muted" data-testid="fx-clip-time"><bdi dir="ltr">{S.clipTime(sec(clip.start), sec(T.add(clip.start, clip.duration)), `${sec(clip.duration)} s`)}</bdi></p>
      <fieldset className="fx-clip-soft">
        <legend>{S.softLegend}</legend>
        {field(S.softIn, inF, 'fx-soft-in', (n) => set(n, outF))}
        {field(S.softOut, outF, 'fx-soft-out', (n) => set(inF, n))}
        <p className="muted pf-help">{S.softNote}</p>
      </fieldset>
      <p className="muted pf-help" role="note">{S.scopeNote}</p>
    </div>
  );
}
