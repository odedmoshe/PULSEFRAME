/**
 * The head of the effects tab for an effect clip (an adjustment clip on an effects lane; owner report 2026-12-01 evening): when it
 * plays, its soft start and end (opacity keys, effectClip.logic.ts) and what it acts on: «הכול מתחת» (the default), «שורה אחת» or
 * «קליפ אחד» with a picker of the lanes / clips under it (ONE set_adjustment_target each; a chosen clip that is gone or does not
 * play then is said, and the effect draws nothing). Its effects are listed under it by the
 * ordinary effect stack (LookPanel EffectsBlock: add, remove, reorder, on/off). Every change is one registered op.
 */
import * as T from '@pulseframe/time';
import type { Clip } from '@pulseframe/core';
import { useState } from 'react';
import { useEditorState } from './store.ts';
import { EFFECT_CLIP_STRINGS } from './effectClip.strings.ts';
import { effectTargetOp, effectTargetView, softFadeOps, softFades, type EffectTargetMode } from './effectClip.logic.ts';
import { laneOrder } from './interactions.math.ts';
import { clipLabel } from './Timeline.tsx';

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
      <p className="muted" data-testid="fx-clip-time">{S.clipTime(sec(clip.start), sec(T.add(clip.start, clip.duration)), sec(clip.duration))}</p>
      <fieldset className="fx-clip-soft">
        <legend>{S.softLegend}</legend>
        {field(S.softIn, inF, 'fx-soft-in', (n) => set(n, outF))}
        {field(S.softOut, outF, 'fx-soft-out', (n) => set(inF, n))}
        <p className="muted pf-help">{S.softNote}</p>
      </fieldset>
      <EffectTarget clip={clip} />
    </div>
  );
}

const MODES: readonly EffectTargetMode[] = ['all', 'track', 'clip'];
/** «על מה האפקט חל»: three choices and, for one row or one clip, a picker of what is under the effect clip. */
function EffectTarget({ clip }: { clip: Clip }) {
  const { editor, state } = useEditorState();
  const [why, setWhy] = useState<{ clipId: string; mode: EffectTargetMode; text: string } | null>(null);
  const [pending, setPending] = useState<{ clipId: string; mode: EffectTargetMode } | null>(null);
  const doc = state.doc;
  const v = doc ? effectTargetView(doc, clip) : null;
  if (!doc || !v) return null;
  const S = EFFECT_CLIP_STRINGS[state.lang];
  const codes = new Map(laneOrder(doc.sequences[doc.mainSequenceId]!.tracks).map((l) => [l.track.id, l.code]));
  const sec = (t: T.RationalTime) => T.toSeconds(t).toFixed(1);
  const choose = (mode: EffectTargetMode, id?: string) => {
    const op = effectTargetOp(doc, clip, mode, id);
    if (op && 'why' in op) { setWhy({ clipId: clip.id, mode, text: op.why === 'nolane' ? S.targetNolane : S.targetNoclip }); return; }
    setWhy(null);
    if (!op) return;
    // the choice shows at once; the document's own target takes over when the write has landed (or was refused)
    setPending({ clipId: clip.id, mode });
    void Promise.resolve(editor.commit([op], 'Effect clip: what it acts on')).finally(() => setPending(null));
  };
  const shownWhy = why && why.clipId === clip.id ? why : null;
  const mode = shownWhy?.mode ?? (pending && pending.clipId === clip.id ? pending.mode : v.mode);
  const missing = v.missing === 'gone' ? S.gone : v.missing === 'outside' ? S.outside : v.missing === 'lane_gone' ? S.laneGone : null;
  const name = `fx-target-${clip.id}`;
  return (
    <fieldset className="fx-clip-target" data-testid="fx-target">
      <legend>{S.targetLegend}</legend>
      <div role="radiogroup" aria-label={S.targetLegend}>
        {MODES.map((m) => (
          <label key={m}><input type="radio" name={name} value={m} data-testid={`fx-target-${m}`} checked={mode === m} onChange={() => choose(m)} /> {m === 'all' ? S.targetAll : m === 'track' ? S.targetTrack : S.targetClip}</label>
        ))}
      </div>
      {v.mode === 'track' && !shownWhy && (
        <label><span>{S.pickLane}</span>
          <select data-testid="fx-target-pick" value={v.chosen ?? ''} onChange={(e) => choose('track', e.target.value)}>
            {v.lanes.map((l) => <option key={l.id} value={l.id}>{S.laneOption(codes.get(l.id) ?? '', l.track.name)}</option>)}
            {v.missing && <option value={v.chosen ?? ''}>—</option>}
          </select>
        </label>
      )}
      {v.mode === 'clip' && !shownWhy && (
        <label><span>{S.pickClip}</span>
          <select data-testid="fx-target-pick" value={v.chosen ?? ''} onChange={(e) => choose('clip', e.target.value)}>
            {v.clips.map((c) => <option key={c.id} value={c.id}>{S.clipOption(codes.get(c.track.id) ?? '', clipLabel(doc, c.clip, state.lang), sec(c.clip.start), sec(T.add(c.clip.start, c.clip.duration)))}</option>)}
            {v.missing === 'gone' && <option value={v.chosen ?? ''}>—</option>}
          </select>
        </label>
      )}
      {v.mode === 'clip' && !shownWhy && v.parts && (() => { const c = v.clips.find((x) => x.id === v.chosen); return c ? <p className="muted pf-help" role="note" data-testid="fx-target-parts">{S.partsOf(v.parts, clipLabel(doc, c.clip, state.lang))}</p> : null; })()}
      {shownWhy && <p className="muted" role="note" data-testid="fx-target-why">{shownWhy.text}</p>}
      {!shownWhy && missing && <p className="danger" role="alert" data-testid="fx-target-missing">{missing}</p>}
      {!shownWhy && !missing && <p className="muted pf-help" role="note" data-testid="fx-target-note">{v.mode === 'all' ? S.noteAll : v.mode === 'track' ? S.noteTrack : S.noteClip}</p>}
    </fieldset>
  );
}
