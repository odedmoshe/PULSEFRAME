/**
 * The job row of «יצירה»: the stage, the seconds elapsed, «ביטול» (Esc in the panel FOCUSES it and never cancels by itself), a service's
 * refusal quoted after «השירות סירב:» exactly as it came (text in a <bdi>, never markup), and a failure with its next step. Presentational:
 * the panel owns the job and the calls.
 */
import { forwardRef, type ReactElement } from 'react';
import type { GenerationJobView } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';
import { costLine, failureText, isRunning, stageLabel } from './generate.logic.ts';
import { gs, gx } from './generate.strings.ts';

export interface GenJobRowProps { job: GenerationJobView; lang: Lang; cancelling: boolean; cancelNote: string | null; onCancel: () => void }

export const GenJobRow = forwardRef<HTMLButtonElement, GenJobRowProps>(function GenJobRow({ job, lang, cancelling, cancelNote, onCancel }, cancelRef): ReactElement {
  const running = isRunning(job);
  const cost = costLine(lang, job.cost);
  return (
    <section className="pf-gen-job" data-testid={TID.job} data-state={job.state} aria-label={gs(lang, 'jobLabel')}>
      <div className="pf-gen-job-head">
        <span className="pf-gen-stage" role="status" data-testid={TID.stage}>{stageLabel(lang, job)}</span>
        {running && (
          <span className="pf-gen-elapsed" data-testid={TID.elapsed} aria-label={gs(lang, 'elapsedLabel')}>
            <bdi dir="ltr">{gx(lang, 'generate.elapsed', { s: job.elapsedSeconds })}</bdi>
          </span>
        )}
        {running && <Button ref={cancelRef} size="sm" variant="secondary" busy={cancelling} onClick={onCancel} data-testid={TID.cancel}>{gx(lang, 'generate.cancel')}</Button>}
      </div>
      {cost && <p className="pf-gen-muted">{cost}</p>}
      {cancelNote && <p className="pf-gen-muted" role="status">{cancelNote}</p>}
      {job.refused && (
        <div className="pf-gen-refused" role="alert" data-testid={TID.refused}>
          <strong>{gx(lang, 'generate.refused')}</strong>{' '}
          <q className="pf-gen-quote"><bdi dir="auto">{job.refused.providerText}</bdi></q>
          {job.refused.providerCode && <p className="pf-gen-muted">{gs(lang, 'refusedCode', { code: '' })}<bdi dir="ltr">{job.refused.providerCode}</bdi></p>}
          <p className="pf-gen-muted">{gx(lang, 'generate.fail.provider_refused')}</p>
        </div>
      )}
      {job.failure && !job.refused && (
        <p className="pf-gen-failure" role="alert" data-testid={TID.failure} data-code={job.failure.code}>{failureText(lang, job.failure)}</p>
      )}
    </section>
  );
});
