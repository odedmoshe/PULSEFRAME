/**
 * «בדיקה לפני ייצוא» — the silence and clipped findings of the CHOSEN output's measurement, shown before export (wave 8 qc).
 * Mounted by ExportSheet.tsx `Checks` under the loudness row; `sound` is the same measure_loudness call the row makes. One row per
 * finding with its time, its numbers and «מעבר לקטע». Findings the edit explains are listed apart and not counted (C8).
 */
import { TriangleAlert } from 'lucide-react';
import type { SoundChecks } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import { QC_TESTIDS } from './qc.testids.ts';
import { soundViewAt, slowSeconds } from './qc.logic.ts';
import { Say } from './Say.tsx';
import type { FindingRow } from '../send/send.logic.ts';

export interface PreflightSoundProps { lang: 'he' | 'en'; sound: SoundChecks | null; rate: { num: number; den: number }; onJump(frame: number): void }
export function PreflightSound({ lang, sound, rate, onJump }: PreflightSoundProps) {
  const view = soundViewAt(sound, rate);
  if (!view || (view.open.length === 0 && view.explained.length === 0)) return null;
  const D = dictionaries[lang];
  const kind = (k: string) => D[`send.find.${k}` as 'send.find.silence'];
  const row = (r: FindingRow) => (
    <li key={r.key} className="pf-xs-check is-warn" data-testid={QC_TESTIDS.soundItem} data-kind={r.kind}>
      {!r.why && <TriangleAlert size={16} aria-hidden="true" />}
      <span>
        <b>{kind(r.kind)}</b> · <bdi dir="ltr" className="num">{r.fromText}–{r.toText}</bdi>
        {r.why && <small><Say t={D[`qc.explained.${r.why}` as 'qc.explained.fade_edge']} vars={{ s: slowSeconds }} /></small>}
        {r.measured && <small><bdi dir="ltr" className="num">{r.measured}</bdi></small>}
        <small>{D['qc.ruleOfThumb']}</small>
      </span>
      <Button size="sm" variant="secondary" data-testid={QC_TESTIDS.soundJump} data-frame={r.frame} onClick={() => onJump(r.frame)}>{D['send.jump']}</Button>
    </li>
  );
  return (
    <>
      <li className="pf-xs-check" data-testid={QC_TESTIDS.sound} data-found={view.open.length}><span><b>{D['qc.sound.title']}</b></span></li>
      {view.open.map(row)}
      {view.explained.length > 0 && (
        <li className="pf-xs-check"><details><summary><Say t={D['qc.sound.explainedTitle']} vars={{ n: view.explained.length }} /></summary><ul>{view.explained.map(row)}</ul></details></li>
      )}
    </>
  );
}
