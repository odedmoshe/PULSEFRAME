/**
 * «הקלטה» — the recording bar in the stage header and the voice-over bar (wave 8 capture, builder W3). One component, two variants.
 * role="status" with aria-live off: a timer that changes every second must not be read out; its accessible NAME carries «מקליט {time} ·
 * נשמר {size}» and the warnings and the stated-latency line sit in their own polite live lines, so a screen reader hears an event, never a
 * clock. Time and size are isolated (<bdi>) so they keep their digits in a right-to-left line. Esc (handled by the host) = stop and keep.
 * Nothing here calls a take good or in sync; the latency line says «לפי הדפדפן (לא נמדד)».
 */
import type { ReactElement } from 'react';
import { Square, Trash2 } from 'lucide-react';
import type { Key } from '@pulseframe/i18n';
import { Button, Seg } from '../../ds/index.ts';
import { isolate } from '../../ds/util.tsx';
import type { CaptureState } from './capture.contract.ts';
import { barLine, barWarnings, formatBytes, formatClock, type Lang } from './capture.logic.ts';
import { captureStrings } from './capture.strings.ts';
import { CAPTURE_TESTIDS as TID } from './capture.testids.ts';

export interface RecordingBarProps {
  lang: Lang; say: (k: Key) => string; variant: 'record' | 'voice-over';
  rec: Extract<CaptureState, { kind: 'recording' }>;
  stopping: boolean; onStop(): void; onDiscard(): void;
  /** voice-over only */
  filmMuted?: boolean; onFilmMuted?(muted: boolean): void; latencyLine?: string | null; echoLine?: string | null;
}
export function RecordingBar({ lang, say, variant, rec, stopping, onStop, onDiscard, filmMuted = false, onFilmMuted, latencyLine, echoLine }: RecordingBarProps): ReactElement {
  const S = captureStrings(lang);
  const warnings = barWarnings(rec, say, lang);
  return (
    <div className="pf-cap-bar" role="status" aria-live="off" aria-label={barLine(say, rec.elapsedMs, rec.savedBytes)} data-testid={TID.bar} data-variant={variant} data-state={stopping ? 'stopping' : 'recording'}>
      <span className="pf-cap-dot" aria-hidden="true" />
      <span className="pf-cap-name">{variant === 'voice-over' ? S.voiceOverBarLabel : S.barLabel}</span>
      <span className="pf-cap-num" data-testid={TID.barTime} aria-hidden="true"><bdi className="num">{formatClock(rec.elapsedMs)}</bdi></span>
      <span className="pf-cap-num" data-testid={TID.barSaved} aria-hidden="true">{S.barSaved} <bdi className="num">{formatBytes(rec.savedBytes)}</bdi></span>
      {variant === 'voice-over' && (
        <div className="pf-cap-film" data-testid={TID.filmWhile}>
          <Seg label={S.filmWhileLabel} size="sm" value={filmMuted ? 'muted' : 'normal'} onChange={(v) => onFilmMuted?.(v === 'muted')}
            options={[{ value: 'normal', label: say('capture.filmNormal') }, { value: 'muted', label: say('capture.filmMuted') }]} />
        </div>
      )}
      {variant === 'voice-over' && latencyLine && <span className="pf-cap-note" data-testid={TID.latency}>{isolate(latencyLine)}</span>}
      <span className="pf-cap-spacer" />
      <span className="pf-cap-warns" aria-live="polite">
        {warnings.map((w) => <span key={w.key} className="pf-cap-warn" data-testid={TID.barWarning}>{w.text}</span>)}
        {variant === 'voice-over' && echoLine && <span className="pf-cap-warn">{echoLine}</span>}
        {stopping && <span className="pf-cap-note">{S.stopping}</span>}
      </span>
      <Button variant="primary" size="sm" icon={<Square size={14} aria-hidden="true" />} data-testid={TID.stop} aria-label={S.stopAria} title={S.stopKeepsHint} busy={stopping} onClick={onStop}>{say('capture.stop')}</Button>
      <Button variant="danger-quiet" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} data-testid={TID.discard} aria-label={S.discardAria} disabled={stopping} onClick={onDiscard}>{say('capture.discard')}</Button>
    </div>
  );
}
