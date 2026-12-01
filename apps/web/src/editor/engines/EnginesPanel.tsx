/**
 * «מנועים» in the interface (wave 8 engines, round 1). Mounted by one pre-pass line each, and only once ENGINES_UI_BUILT, so no dead
 * button is shown: Settings › «מנועים» (SettingsDialog.tsx: EnginesPanel), the media drawer's «מנועים» button opening the run dialog
 * (Library.tsx: EngineRunEntry), and the Inspector section of an engine result (InspectorObject.tsx: EngineRecipeSection, which renders
 * nothing for other clips). The parts live in EngineRunDialog / EngineResult / EngineLink / EngineInspector; the words in
 * engines.strings.ts and packages/i18n/src/engines.ts; the pure logic in engines.logic.ts.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { Clip, EngineInfo } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { Cog } from 'lucide-react';
import { Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { enginesApi } from './enginesApi.ts';
import { ENGINES_TESTIDS as TID } from './engines.testids.ts';
import { enginesParts, enginesT } from './engines.strings.ts';
import { Parts } from './EngineResult.tsx';
import { errorText, isNotBuilt } from './engines.logic.ts';
import { EngineRunDialog } from './EngineRunDialog.tsx';
import { EngineInspector } from './EngineInspector.tsx';
import './engines.css';

export const ENGINES_UI_BUILT = true;

type Load = { state: 'loading' } | { state: 'ready'; engines: EngineInfo[] } | { state: 'notBuilt' } | { state: 'failed'; why: string };

/** Settings › «מנועים»: one row per engine (name, state word, version, path, licence line, where the editor looks), planned rows «בגרסה הבאה», the access paragraph. */
export function EnginesPanel(): ReactElement {
  const { state } = useEditorState();
  const lang = state.lang;
  const t = enginesT(lang);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const read = useCallback(() => {
    setLoad({ state: 'loading' });
    let on = true;
    enginesApi.list().then((r) => { if (on) setLoad({ state: 'ready', engines: r.engines }); }, (e) => { if (on) setLoad(isNotBuilt(e) ? { state: 'notBuilt' } : { state: 'failed', why: errorText(e, lang) }); });
    return () => { on = false; };
  }, [lang]);
  useEffect(() => read(), [read]);

  return (
    <section className="pf-engines" data-testid={TID.settings} aria-label={t('settings.title')}>
      <h3 className="pf-set-h">{t('settings.title')}</h3>
      <p className="pf-set-note pf-engines-note">{t('settings.lead')}</p>
      {load.state === 'loading' && <p className="pf-engines-note" role="status">{t('ui.loading')}</p>}
      {load.state === 'notBuilt' && <p className="pf-engines-note" role="status" dir="auto">{t('ui.notBuilt')}</p>}
      {load.state === 'failed' && (
        <div>
          <p className="pf-engines-error" role="alert" dir="auto">{t('ui.loadFailed')}{load.why ? ` (${load.why})` : ''}</p>
          <Button variant="secondary" size="sm" onClick={read}>{t('ui.retry')}</Button>
        </div>
      )}
      {load.state === 'ready' && load.engines.length === 0 && <p className="pf-engines-note">{t('ui.noEngines')}</p>}
      {load.state === 'ready' && load.engines.length > 0 && (
        <ul className="pf-engines-list" aria-label={t('settings.title')}>
          {load.engines.map((e) => <EngineRow key={e.id} e={e} lang={lang} />)}
        </ul>
      )}
      <p className="pf-set-note pf-engines-note" data-testid={TID.access}>{t('settings.access')}</p>
    </section>
  );
}

/** One engine row. Every left-to-right run (version, path, licence name, URL, date, what the engine printed, licence text) is its own isolate, so Hebrew punctuation around it cannot reorder it. */
export function EngineRow({ e, lang }: { e: EngineInfo; lang: Lang }): ReactElement {
  const t = enginesT(lang);
  const stateWord = e.state === 'planned' ? t('settings.planned') : t(`state.${e.state}`);
  return (
    <li className="pf-engines-row" data-state={e.state} data-testid={TID.row(e.id)}>
      <div className="pf-engines-rowhead">
        <b dir="auto" className="pf-engines-iso">{e.title[lang]}</b>
        <span className="pf-engines-state" data-testid={TID.rowState(e.id)}>{stateWord}</span>
        {e.version && <span className="pf-engines-note"><Parts parts={enginesParts(lang, 'settings.version', { v: e.version })} /></span>}
      </div>
      {e.path && <span className="pf-engines-note">{t('ui.pathLabel')}: <bdi dir="ltr" className="pf-engines-mono">{e.path}</bdi></span>}
      {e.problem && <span className="pf-engines-note"><Parts parts={enginesParts(lang, 'ui.problem', { text: e.problem })} /></span>}
      {e.state !== 'planned' && e.state !== 'ready' && e.looksAt && <span className="pf-engines-note"><Parts parts={enginesParts(lang, 'settings.looksAt', { path: e.looksAt })} /></span>}
      {e.state !== 'planned' && <span className="pf-engines-note"><Parts parts={enginesParts(lang, 'settings.licence', { name: e.licence.name })} /> · <bdi dir="ltr" className="pf-engines-mono">{e.licence.url}</bdi>{e.licence.readAt ? <> · <Parts parts={enginesParts(lang, 'ui.licenceRead', { date: e.licence.readAt })} /></> : null}</span>}
      {e.state !== 'planned' && <span className="pf-engines-note pf-engines-iso" dir="auto">{e.licence.note[lang]}</span>}
    </li>
  );
}

/** The media drawer's «מנועים» button opening the run dialog. */
export function EngineRunEntry(): ReactElement {
  const { state } = useEditorState();
  const [open, setOpen] = useState(false);
  const t = enginesT(state.lang);
  return (
    <>
      <Button variant="secondary" size="md" icon={<Cog size={16} aria-hidden="true" />} disabled={!state.doc} onClick={() => setOpen(true)} data-testid={TID.entry}>{t('entry')}</Button>
      {open && <EngineRunDialog onClose={() => setOpen(false)} />}
    </>
  );
}
/** The Inspector section: nothing for a clip whose file has no provenance.engine. */
export function EngineRecipeSection({ clip }: { clip: Clip }): ReactElement | null { return <EngineInspector clip={clip} />; }
