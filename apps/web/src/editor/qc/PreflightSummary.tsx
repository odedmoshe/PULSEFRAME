/**
 * «בדיקה לפני ייצוא» — the count line at the top of the sheet's section (wave 8 qc): blockers · warnings · notes from the report
 * (without no_loudness_target, as the list) and the sound findings nothing in the edit explains. Never an all-clear: zero is a
 * number, and a sound part that was not measured says so instead of counting.
 */
import type { SoundChecks } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import type { PreflightReport } from '../../api.ts';
import { QC_TESTIDS } from './qc.testids.ts';
import { summaryCounts } from './qc.logic.ts';
import { Say } from './Say.tsx';

export interface PreflightSummaryProps { lang: 'he' | 'en'; report: PreflightReport | null; sound: SoundChecks | null | 'measuring' }
export function PreflightSummary({ lang, report, sound }: PreflightSummaryProps) {
  if (!report) return null;
  const D = dictionaries[lang];
  const c = summaryCounts(report, sound);
  const soundPart = c.sound === 'measuring' ? <>{D['qc.summary.soundMeasuring']}</> : c.sound === 'none' ? <>{D['qc.summary.soundNone']}</> : <Say t={D['qc.summary.sound']} vars={{ n: c.sound }} />;
  return (
    <p className="pf-xs-note" data-testid={QC_TESTIDS.summary} data-blockers={c.blockers} data-warnings={c.warnings} data-notes={c.notes}>
      <Say t={D['qc.summary.blockers']} vars={{ n: c.blockers }} /> · <Say t={D['qc.summary.warnings']} vars={{ n: c.warnings }} /> · <Say t={D['qc.summary.notes']} vars={{ n: c.notes }} /> · {soundPart}
    </p>
  );
}
