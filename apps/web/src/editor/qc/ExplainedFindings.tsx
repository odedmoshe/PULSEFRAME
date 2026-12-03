/**
 * The file card's folded group «יש לזה הסבר בעריכה (n)» (wave 8 qc): the after-export findings that carry `explained`
 * (core qcContract.ts EXPLAINED_REASONS), each with its reason in words, its time and «מעבר לקטע». Native <details>, closed.
 * Not counted on the card, the ruler or the status bar (C8). The raw measured keys stay as they are.
 */
import type { ExportChecks } from '@pulseframe/core';
import type { RationalTime } from '@pulseframe/time';
import { dictionaries } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import { QC_TESTIDS } from './qc.testids.ts';
import { explainedRows } from '../send/send.logic.ts';
import { slowSeconds } from './qc.logic.ts';
import { Say } from './Say.tsx';

export interface ExplainedFindingsProps { lang: 'he' | 'en'; checks: ExportChecks; rate: { num: number; den: number }; onJump(at: RationalTime): void }
export function ExplainedFindings({ lang, checks, rate, onJump }: ExplainedFindingsProps) {
  const rows = explainedRows(checks, rate);
  if (rows.length === 0) return null;
  const D = dictionaries[lang];
  return (
    <details data-testid={QC_TESTIDS.explained} data-count={rows.length}>
      <summary><Say t={D['qc.explained.title']} vars={{ n: rows.length }} /></summary>
      <ul className="pf-xs-flash-list">
        {rows.map((r) => (
          <li key={r.key} data-testid={QC_TESTIDS.explainedItem} data-why={r.why!} data-kind={r.kind}>
            <b>{D[`send.find.${r.kind}` as 'send.find.black']}</b> · <bdi dir="ltr" className="num">{r.fromText}–{r.toText}</bdi>
            {' · '}<Say t={D[`qc.explained.${r.why}` as 'qc.explained.fade_edge']} vars={{ s: slowSeconds }} />
            {r.measured && <small className="pf-send-measured"> · <bdi dir="ltr" className="num">{r.measured}</bdi></small>}
            <Button size="sm" variant="secondary" onClick={() => onJump(r.from)}>{D['send.jump']}</Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
