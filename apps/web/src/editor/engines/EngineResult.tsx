/**
 * The result card of an engine run (wave 8 engines, W3): stills of picture outputs, a paused video that starts only on a press (never
 * autoplays, also not under prefers-reduced-motion), the measured lines with numbers in <bdi dir="ltr">, the warnings as plain lines,
 * «יומן ההרצה» opening a focusable left-to-right log panel, and the honest line that nobody has watched it. Pure presentation: the
 * dialog owns the buttons and the calls.
 */
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { Pause, Play } from 'lucide-react';
import type { EngineJobReport } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import { enginesApi } from './enginesApi.ts';
import { ENGINES_TESTIDS as TID } from './engines.testids.ts';
import { enginesT, type Part } from './engines.strings.ts';
import { checkLines, errorText, warningLines } from './engines.logic.ts';
import './engines.css';

export function Parts({ parts }: { parts: Part[] }): ReactElement {
  return <>{parts.map((p, i) => ('text' in p ? <span key={i}>{p.text}</span> : <bdi key={i} dir="ltr">{p.num}</bdi>))}</>;
}

function PlayableVideo({ src, label, playLabel, pauseLabel }: { src: string; label: string; playLabel: string; pauseLabel: string }): ReactElement {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const toggle = () => { const v = video.current; if (!v) return; if (v.paused) void v.play().catch(() => setPlaying(false)); else v.pause(); };
  return (
    <div className="pf-engines-media">
      {/* never autoplays: no auto-start attribute, preload only the metadata, played by the button below */}
      <video ref={video} src={src} preload="metadata" muted playsInline loop={false} aria-label={label} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <Button variant="secondary" size="sm" icon={playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} onClick={toggle} aria-pressed={playing}>{playing ? pauseLabel : playLabel}</Button>
    </div>
  );
}

export interface EngineResultProps { projectId: string; jobId: string; report: EngineJobReport; lang: Lang; startWarnings?: { why: string; message: string }[] }
export function EngineResult({ projectId, jobId, report, lang, startWarnings }: EngineResultProps): ReactElement {
  const t = enginesT(lang);
  const checks = checkLines(report, lang);
  const warns = warningLines(report, lang, startWarnings);
  const [logOpen, setLogOpen] = useState(false);
  const [log, setLog] = useState<{ state: 'loading' } | { state: 'ready'; text: string } | { state: 'failed'; why: string }>({ state: 'loading' });
  const panel = useRef<HTMLPreElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const intent = useRef<'open' | 'close' | null>(null);

  // the focus goes where the person just pressed to: an intent set by the click, given by the next render (never from a timer)
  useLayoutEffect(() => {
    if (intent.current === 'open') panel.current?.focus();
    else if (intent.current === 'close') opener.current?.focus();
    intent.current = null;
  }, [logOpen, log.state]);

  const openLog = () => {
    intent.current = 'open';
    setLogOpen(true); setLog({ state: 'loading' });
    void fetch(enginesApi.logUrl(projectId, jobId), { credentials: 'same-origin' }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setLog({ state: 'ready', text: await r.text() });
    }).catch((e) => setLog({ state: 'failed', why: errorText(e, lang) }));
  };
  const closeLog = () => { intent.current = 'close'; setLogOpen(false); };

  return (
    <section className="pf-engines-result" data-testid={TID.result} aria-label={t('result')}>
      <h3 className="pf-engines-h">{t('result')}</h3>
      {(report.outputs ?? []).map((o) => (
        <div key={o.name} className="pf-engines-media">
          <span className="pf-engines-note" dir="auto">{t('ui.output', { name: o.name, kind: o.kind, bytes: o.bytes })}</span>
          {o.kind === 'image' && (
            <div className="pf-engines-stills" role="group" aria-label={t('ui.stills')}>
              {([0, 1, 2] as const).map((k) => <img key={k} src={enginesApi.stillUrl(projectId, jobId, o.name, k)} alt={t('ui.stillAlt', { k: k + 1 })} data-testid={TID.still(o.name, k)} loading="lazy" />)}
            </div>
          )}
          {o.kind === 'video' && <PlayableVideo src={enginesApi.outputUrl(projectId, jobId, o.name)} label={o.name} playLabel={t('ui.play')} pauseLabel={t('ui.pause')} />}
          {o.kind === 'audio' && <audio controls preload="none" src={enginesApi.outputUrl(projectId, jobId, o.name)} aria-label={o.name} />}
        </div>
      ))}
      {checks.length > 0 && (
        <div>
          <h4 className="pf-engines-h">{t('ui.checks')}</h4>
          <ul className="pf-engines-lines" data-testid={TID.checks}>{checks.map((c) => <li key={c.key}><Parts parts={c.parts} /></li>)}</ul>
        </div>
      )}
      {warns.length > 0 && (
        <div data-testid={TID.warnings}>
          <h4 className="pf-engines-h">{t('ui.warnings')}</h4>
          <ul className="pf-engines-lines">{warns.map((w, i) => <li key={i} dir="auto">{w}</li>)}</ul>
        </div>
      )}
      <p className="pf-engines-note">{t('unseen')}</p>
      <div>
        <Button ref={opener} variant="secondary" size="sm" aria-expanded={logOpen} onClick={logOpen ? closeLog : openLog} data-testid={TID.log}>{logOpen ? t('ui.logClose') : t('log')}</Button>
      </div>
      {logOpen && (
        <pre ref={panel} className="pf-engines-log" tabIndex={0} dir="ltr" lang="en" aria-label={t('ui.logLabel')} data-testid={TID.logPanel}>
          {log.state === 'loading' ? t('ui.logLoading') : log.state === 'failed' ? t('ui.logFailed', { why: log.why }) : log.text}
        </pre>
      )}
    </section>
  );
}
