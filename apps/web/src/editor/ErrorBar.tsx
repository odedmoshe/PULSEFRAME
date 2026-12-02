/** The error bar under the top bar: a refused edit or a failed export, with its dismissal. Split out of panels.tsx unchanged. */
import { useEditorState } from './store.ts';
import { IconClose } from './icons.tsx';
import { translateRefusal } from '@pulseframe/i18n';

/**
 * The bar's message as ONE element (journey audit 2026-12-02): the bar is a flex row with space-between, so a headline, a bare
 * ": " and the detail written as siblings were spread over the whole width with a lone colon in the middle.
 */
export function ErrorMessage({ error, headline, exportFailed, jobError }: { error: string | null; headline: string | null; exportFailed: string; jobError: string | null }) {
  return (
    <span className="error-text">
      {/* a coded refusal: translated headline, then the server's detail in its own direction (it is English) */}
      {error && headline && error.startsWith(`${headline}: `)
        ? <><span data-testid="error-headline">{headline}</span>: <bdi dir="auto" data-testid="error-detail">{error.slice(headline.length + 2)}</bdi></>
        : error ?? `${exportFailed}: ${jobError ?? ''}`}
    </span>
  );
}

export function ErrorBar() {
  const { editor, state, t } = useEditorState();
  const { error, exportJob: job } = state;
  if (!error && job?.status !== 'failed') return null;
  return (
    <div className="error" role="alert">
      <ErrorMessage error={error} headline={state.errorHeadline} exportFailed={t('export.failed')} jobError={job?.error?.message ? (translateRefusal(state.lang, job.error.message) ?? job.error.message) : null} />
      <button className="ghost" onClick={() => editor.set({ error: null, ...(job?.status === 'failed' ? { exportJob: null } : {}) })} aria-label={t('close')}><IconClose /></button>
    </div>
  );
}
