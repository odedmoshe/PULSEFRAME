/**
 * Settings › «מה יש בקליפ» (wave 8 understand, W3): start by itself after an import, the length of a described stretch (10 / 30 s),
 * the describing model (connected agent providers; a cloud provider only with a model table row that takes pictures; a local
 * server with the «המודל המקומי הזה מקבל תמונות» box), frames per stretch, the line of what a cloud model receives and the cost line.
 * Every change is one PUT; a refusal is shown with its next step (translateRefusal). Nothing here is an approval step.
 */
import { useCallback, useEffect, useId, useMemo, useState, type ReactElement } from 'react';
import { UNDERSTAND_LIMITS, type AgentModelRowView, type AgentProviderView, type UnderstandDescriberChoice, type UnderstandSettingsBody } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import { api } from '../../api.ts';
import { Seg, Switch } from '../../ds/index.ts';
import { failureOf } from '../search/search.client.ts';
import { footageT } from '../search/search.strings.ts';
import { useEditorState } from '../store.ts';
import { centsText } from './understand.logic.ts';
import { UNDERSTAND_TESTIDS as ID } from './understand.testids.ts';
import { understandApi, type UnderstandSettingsAnswer } from './understandApi.ts';
import { describerOptions, optionValue, setupLineKey } from './understand.settings.logic.ts';
import './understand.css';

export function UnderstandSettings(): ReactElement {
  const { state } = useEditorState();
  const lang = state.lang;
  const F = footageT(lang);
  const [answer, setAnswer] = useState<UnderstandSettingsAnswer | null>(null);
  const [providers, setProviders] = useState<AgentProviderView[]>([]);
  const [models, setModels] = useState<AgentModelRowView[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const selectId = useId();
  const words = useCallback((e: unknown) => { const f = failureOf(e); return f.status === 501 ? F('understand.describer.not_built') : translateRefusal(lang, f.message) ?? f.message; }, [lang, F]);

  useEffect(() => {
    let on = true;
    understandApi.settings().then((a) => { if (on) setAnswer(a); }, (e) => { if (on) setProblem(words(e)); });
    api.agentProviders().then((a) => { if (on) setProviders(a.providers); }, () => undefined);
    api.agentModels().then((a) => { if (on) setModels([...a.rows, ...a.ownerRows]); }, () => undefined);
    return () => { on = false; };
  }, [words]);

  const save = async (body: UnderstandSettingsBody) => {
    setSaving(true); setProblem(null);
    try { setAnswer(await understandApi.setSettings(body)); } catch (e) { setProblem(words(e)); } finally { setSaving(false); }
  };

  const s = answer?.settings;
  const view = answer?.describer;
  const options = useMemo(() => describerOptions(providers, models, s?.describer ?? null), [providers, models, s?.describer]);
  const d = s?.describer ?? null;
  const local = !!d && providers.find((p) => p.id === d.providerId)?.local === true;
  const frames = d?.framesPerSpan ?? view?.framesPerSpan ?? 1;
  const setupKey = view ? setupLineKey(view.state) : null;

  const choose = (value: string) => {
    const o = options.find((x) => optionValue(x.choice) === value);
    void save({ describer: o ? o.choice : null });
  };
  const patchDescriber = (patch: Partial<UnderstandDescriberChoice>, drop?: 'seeing') => {
    if (!d) return;
    const next: UnderstandDescriberChoice = { ...d, ...patch };
    if (drop) delete next[drop];
    void save({ describer: next });
  };

  return (
    <section className="pf-un-settings" aria-label={F('understand.settings.title')} data-testid={ID.settings}>
      <h3 className="pf-set-h">{F('understand.settings.title')}</h3>
      {s && (
        <>
          <div className="pf-set-row">
            <span>{F('understand.settings.auto')}<small className="pf-set-note" id="pf-un-auto-why">{F('understand.settings.autoHint')}</small></span>
            <Switch checked={s.auto} onChange={(v) => void save({ auto: v })} disabled={saving} label={F('understand.settings.auto')} hideLabel testId={ID.auto} />
          </div>
          <div className="pf-set-row" data-testid={ID.density}><span>{F('understand.settings.density')}</span>
            <Seg size="sm" label={F('understand.settings.density')} value={String(s.density)} onChange={(v) => void save({ density: v === '30' ? 30 : 10 })}
              options={[{ value: '10', label: F('understand.settings.density10') }, { value: '30', label: F('understand.settings.density30') }]} /></div>
          <div className="pf-set-row"><label htmlFor={selectId}>{F('understand.settings.describer')}</label>
            <select id={selectId} className="pf-un-select" data-testid={ID.describer} value={d ? optionValue(d) : ''} disabled={saving} onChange={(e) => choose(e.target.value)}>
              <option value="">{F('understand.settings.describerNone')}</option>
              {options.map((o) => <option key={optionValue(o.choice)} value={optionValue(o.choice)}>{o.label}</option>)}
            </select></div>
          {options.length === 0 && !d && <p className="pf-un-fine">{F('understand.settings.noModels')}</p>}
          {setupKey && d && <p className="pf-un-setup" data-describer={view?.state}>{F(setupKey)}</p>}
          {d && local && (
            <label className="pf-un-check"><input type="checkbox" data-testid={ID.seeing} checked={d.seeing === true} disabled={saving}
              onChange={(e) => (e.target.checked ? patchDescriber({ seeing: true }) : patchDescriber({}, 'seeing'))} /> {F('understand.settings.seeing')}</label>
          )}
          {d && (
            <div className="pf-set-row" data-testid={ID.frames}><span>{F('understand.settings.frames')}</span>
              <Seg size="sm" label={F('understand.settings.frames')} value={String(frames)} onChange={(v) => patchDescriber({ framesPerSpan: Number(v) })}
                options={Array.from({ length: UNDERSTAND_LIMITS.framesPerSpan.max }, (_, k) => ({ value: String(k + 1), label: String(k + 1) }))} /></div>
          )}
          {d && !local && view?.sends === 'frames' && <p className="pf-un-fine" data-testid={ID.sends}>{F('understand.settings.sends', { px: UNDERSTAND_LIMITS.longSide, n: frames })}</p>}
          {d && local && <p className="pf-un-fine" data-testid={ID.sends}>{F('understand.settings.sendsNothing')}</p>}
          {d && <p className="pf-un-fine">{F('understand.settings.cost')}</p>}
          {d && !local && view?.estimate && view.estimate.perSpan.cents !== null && view.estimate.perMinute.cents !== null && <p className="pf-un-fine" data-testid={ID.costBefore}>{F('understand.settings.estimate', { span: centsText(view.estimate.perSpan.cents), minute: centsText(view.estimate.perMinute.cents), limit: view.spendLimitCents !== undefined ? centsText(view.spendLimitCents) : '—' })}</p>}
        </>
      )}
      {!s && !problem && <p className="pf-un-fine">{F('understand.loading')}</p>}
      {problem && <p className="pf-un-problem" role="alert">{problem}</p>}
    </section>
  );
}
