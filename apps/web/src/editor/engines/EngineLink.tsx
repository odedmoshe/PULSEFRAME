/**
 * «ייבוא מאתר וידאו» (wave 8 engines, W3): the address box beside the run dialog. The server builds the whole yt-dlp command; the box sends
 * only the address (and where to put the file). The unchecked-requests line and the site-terms line are always shown, YouTube's own
 * quoted line too; the import continues (decisions «engines», C). One polite answer line.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { YTDLP_TERMS, type EngineLinkRequest } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import type { RationalTime } from '@pulseframe/time';
import { enginesApi } from './enginesApi.ts';
import { ENGINES_TESTIDS as TID } from './engines.testids.ts';
import { enginesT } from './engines.strings.ts';
import { errorText, failureText, pollRun, rememberRun, warningText } from './engines.logic.ts';

export const isLinkAddress = (s: string): boolean => /^https?:\/\/\S+$/i.test(s.trim());

export function EngineLink({ projectId, lang, playhead, sequenceId }: { projectId: string; lang: Lang; playhead: RationalTime; sequenceId?: string }): ReactElement {
  const t = enginesT(lang);
  const [url, setUrl] = useState('');
  const [place, setPlace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState('');
  const [bad, setBad] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const go = async () => {
    if (!isLinkAddress(url)) { setBad(true); setAnswer(''); return; }
    setBad(false); setBusy(true); setAnswer('');
    try {
      const req: EngineLinkRequest = { url: url.trim(), then: place ? { place: { start: playhead }, ...(sequenceId ? { sequenceId } : {}) } : { library: true } };
      const r = await enginesApi.link(projectId, req);
      rememberRun({ jobId: r.jobId, projectId, name: url.trim().slice(0, 80), engine: 'yt-dlp', status: 'running' });
      if (alive.current) setAnswer(`${t('ui.linkStarted')}${r.warnings.length ? `. ${r.warnings.map((w) => warningText(w, lang)).join('. ')}` : ''}`);
      const fin = await pollRun({
        report: () => enginesApi.report(projectId, r.jobId), sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
        onReport: (x) => rememberRun({ jobId: r.jobId, projectId, name: url.trim().slice(0, 80), engine: 'yt-dlp', status: x.status }),
        stopped: () => !alive.current,
      });
      if (fin && alive.current) setAnswer(fin.status === 'succeeded' ? [t('ui.applied'), ...fin.warnings.map((w) => warningText(w, lang))].join('. ') : fin.failure ? failureText(fin.failure, lang) : t('ui.canceled'));
    } catch (e) { if (alive.current) setAnswer(errorText(e, lang)); } finally { if (alive.current) setBusy(false); }
  };

  return (
    <section className="pf-engines-link" aria-label={t('link')}>
      <h3 className="pf-engines-h">{t('link')}</h3>
      <p className="pf-engines-note">{t('link.hint')}</p>
      <label className="pf-engines-field"><span>{t('ui.linkLabel')}</span>
        <input className="pf-engines-input pf-engines-code" type="url" dir="ltr" lang="en" spellCheck={false} value={url} data-testid={TID.linkInput} aria-invalid={bad} onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void go(); } }} />
      </label>
      <label className="pf-engines-note"><input type="checkbox" checked={place} onChange={(e) => setPlace(e.target.checked)} /> {t('ui.linkPlace')}</label>
      <p className="pf-engines-note">{t('link.unchecked')}</p>
      <p className="pf-engines-note">{t('link.terms')}</p>
      <p className="pf-engines-note" dir="ltr" lang="en"><a href={YTDLP_TERMS.url} target="_blank" rel="noreferrer">{YTDLP_TERMS.host}</a>: “{YTDLP_TERMS.quote}”</p>
      <div><Button variant="secondary" size="md" busy={busy} disabled={!url.trim()} onClick={() => void go()} data-testid={TID.linkImport}>{t('ui.linkTitle')}</Button></div>
      <p className="pf-engines-note" role="status" aria-live="polite" data-testid={TID.linkAnswer}>{bad ? t('ui.linkBad') : answer}</p>
    </section>
  );
}
