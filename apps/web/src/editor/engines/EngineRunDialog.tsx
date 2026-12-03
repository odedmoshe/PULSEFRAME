/**
 * The engine run dialog (wave 8 engines, W3): recipe tiles with their fields and inputs (the selected clip, or a text), the custom
 * command box «פקודה משלכם — מצב מתקדם» (ffmpeg argv, monospace, dir="ltr"), «הרצה», one polite progress line, «עצירה» through the
 * generic job cancel, the result card with «הוספה לציר» / «החלפה בציר» / «לספרייה בלבד», the video-site link box and «הרצות אחרונות».
 * No approval step and no show-before-run: the run starts when «הרצה» is pressed. A server that does not build engines yet answers 501:
 * the dialog says so in words (never a spinner forever). The ds Dialog holds the focus trap; nothing here moves focus in a later task.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactElement } from 'react';
import type { EngineJobReport, EngineRecipeInfo, EngineRunRequest } from '@pulseframe/core';
import { Dialog, Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { enginesApi } from './enginesApi.ts';
import { ENGINES_TESTIDS as TID } from './engines.testids.ts';
import { enginesT } from './engines.strings.ts';
import { clipsUsing, customRequest, errorText, failureText, fieldProblems, isAgentActor, partsText, pollRun, primaryOutput, progressParts, replaceOffer, recentRuns, recipeBlockers, recipeDefaults, recipeRequest, rememberRun, subscribeRecent, type CustomKind, type RecentRun } from './engines.logic.ts';
import { EngineResult } from './EngineResult.tsx';
import { EngineLink } from './EngineLink.tsx';
import './engines.css';

type Phase = 'form' | 'running' | 'result' | 'failed';

export function EngineRunDialog({ onClose }: { onClose: () => void }): ReactElement {
  const { editor, state } = useEditorState();
  const lang = state.lang;
  const t = enginesT(lang);
  const doc = state.doc;
  const projectId = doc?.id ?? '';
  const uid = useId();

  const [recipes, setRecipes] = useState<EngineRecipeInfo[] | 'loading' | 'failed'>('loading');
  const [loadError, setLoadError] = useState('');
  const [chosen, setChosen] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [seconds, setSeconds] = useState('');
  const [custom, setCustom] = useState('');
  const [kind, setKind] = useState<CustomKind>('video');
  const [phase, setPhase] = useState<Phase>('form');
  const [jobId, setJobId] = useState('');
  const [report, setReport] = useState<EngineJobReport | null>(null);
  const [startWarnings, setStartWarnings] = useState<{ why: string; message: string }[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const alive = useRef(true);
  const run = useRef(0);
  const tiles = useRef<Record<string, HTMLButtonElement | null>>({});
  const recent = useSyncExternalStore(subscribeRecent, recentRuns, recentRuns);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let on = true;
    enginesApi.recipes().then((r) => {
      if (!on) return;
      setRecipes(r.recipes);
      const first = r.recipes[0];
      if (first) { setChosen(first.id); setValues(recipeDefaults(first)); }
    }, (e) => { if (on) { setRecipes('failed'); setLoadError(errorText(e, lang)); } });
    return () => { on = false; };
    // opened once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = Array.isArray(recipes) ? recipes : [];
  const recipe = list.find((r) => r.id === chosen);
  const selected = editor.selected;
  const clipAssetId = selected && selected.clip.type === 'media' ? selected.clip.assetId : null;
  const usingCustom = custom.trim() !== '';
  const fieldErrs = useMemo(() => (recipe && !usingCustom ? fieldProblems(recipe, values, lang) : []), [recipe, values, lang, usingCustom]);
  const blockers = recipe && !usingCustom ? recipeBlockers(recipe, { clipAssetId, text }, lang).map((b) => t(b.key, b.vars)) : [];
  const customDraft = { text: custom, kind, seconds: Number(seconds) || 0, clipAssetId, name: t('ui.customCommand') };
  const customCheck = usingCustom ? customRequest(customDraft) : null;
  const customProblems = customCheck && !customCheck.ok ? customCheck.problems.map((p) => t(p.key, p.vars)) : [];
  const secondsNum = Number(seconds) || undefined;
  const canRun = phase === 'form' && !busy && !!projectId && (usingCustom ? !!customCheck?.ok : !!recipe && fieldErrs.length === 0 && blockers.length === 0);

  const pick = (r: EngineRecipeInfo) => { setChosen(r.id); setValues(recipeDefaults(r)); };
  const tileKey = (e: KeyboardEvent, i: number) => {
    const n = list.length;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (lang === 'he' && e.key === 'ArrowRight' ? -1 : 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (lang === 'he' && e.key === 'ArrowLeft' ? 1 : -1) : 0;
    if (!step || !n) return;
    e.preventDefault();
    const next = list[(i + step + n) % n]!;
    pick(next);
    tiles.current[next.id]?.focus(); // in the key handler itself: no later task
  };

  const watch = (id: string, name: string, engine: string) => {
    const mine = ++run.current;
    void pollRun({
      report: () => enginesApi.report(projectId, id),
      sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
      onReport: (x) => { rememberRun({ jobId: id, projectId, name, engine, status: x.status, submittedBy: x.submittedBy }); if (alive.current && run.current === mine) setReport(x); },
      stopped: () => !alive.current || run.current !== mine,
    }).then((fin) => {
      if (!fin || !alive.current || run.current !== mine) return;
      if (fin.status === 'succeeded') setPhase('result');
      else { setMessage(fin.failure ? failureText(fin.failure, lang) : t('ui.canceled')); setPhase('failed'); }
    }, (e) => { if (alive.current && run.current === mine) { setMessage(errorText(e, lang)); setPhase('failed'); } });
  };

  const start = async () => {
    setBusy(true); setMessage('');
    try {
      let body: EngineRunRequest | ReturnType<typeof recipeRequest>;
      let name: string, engine: string, replaceable: string | null = null;
      if (usingCustom) {
        const c = customRequest(customDraft);
        if (!c.ok) return;
        body = c.request; name = c.request.name; engine = 'ffmpeg'; replaceable = c.request.inputs ? clipAssetId : null;
      } else {
        if (!recipe) return;
        const nm = recipe.name[lang];
        body = recipeRequest(recipe, { values, clipAssetId, text, ...(secondsNum !== undefined ? { seconds: secondsNum } : {}), name: nm });
        name = nm; engine = recipe.engine; replaceable = recipe.inputs.some((i) => i.kind !== 'text') ? clipAssetId : null;
      }
      const r = await enginesApi.run(projectId, body);
      if (!alive.current) return;
      setReplaceId(replaceable); setJobId(r.jobId); setStartWarnings(r.warnings); setReport(null); setPhase('running');
      rememberRun({ jobId: r.jobId, projectId, name, engine, status: 'queued' });
      watch(r.jobId, name, engine);
    } catch (e) { if (alive.current) setMessage(errorText(e, lang)); } finally { if (alive.current) setBusy(false); }
  };

  const stop = async () => {
    try { await enginesApi.cancel(jobId); } catch (e) { if (alive.current) setMessage(t('ui.stopFailed', { why: errorText(e, lang) })); }
  };
  const close = () => {
    if (phase === 'result' && jobId) void enginesApi.dismiss(projectId, jobId).catch(() => {});
    onClose();
  };
  const openRecent = (r: RecentRun) => {
    setJobId(r.jobId); setReport(null); setMessage(''); setStartWarnings([]); setReplaceId(null);
    if (r.status === 'succeeded') { setPhase('result'); void enginesApi.report(projectId, r.jobId).then((x) => { if (alive.current) setReport(x); }, (e) => { if (alive.current) { setMessage(errorText(e, lang)); setPhase('failed'); } }); }
    else { setPhase('running'); watch(r.jobId, r.name, r.engine); }
  };

  const apply = async (how: 'place' | 'library' | 'replace') => {
    setBusy(true); setMessage('');
    try {
      const seq = state.activeSequenceId || undefined;
      const prim = report ? primaryOutput(report)?.name : undefined;
      const then = how === 'place' ? { place: { start: editor.playhead }, ...(seq ? { sequenceId: seq } : {}) } : how === 'replace' && replaceId ? { replaceAssetId: replaceId, ...(seq ? { sequenceId: seq } : {}) } : { library: true as const };
      await enginesApi.apply(projectId, jobId, { then, ...(prim ? { primary: prim } : {}), expectedRevision: state.revision });
      onClose();
    } catch (e) { if (alive.current) setMessage(errorText(e, lang)); } finally { if (alive.current) setBusy(false); }
  };

  const used = replaceId && doc ? clipsUsing(doc, replaceId) : 0;
  const offer = replaceOffer(doc, report ? primaryOutput(report) : undefined, replaceId);
  const replaceWhy = phase === 'result' && !!report && replaceId !== null && !offer.offer && offer.why === 'kind';
  const hasMedia = !!report && !!primaryOutput(report);
  const footer = (
    <>
      {phase === 'form' && <Button variant="primary" size="md" disabled={!canRun} busy={busy} onClick={() => void start()} data-testid={TID.run}>{t('run')}</Button>}
      {phase === 'running' && <Button variant="danger" size="md" onClick={() => void stop()} data-testid={TID.stop}>{t('stop')}</Button>}
      {phase === 'result' && <Button variant="primary" size="md" disabled={busy || !hasMedia} onClick={() => void apply('place')} data-testid={TID.place}>{t('place')}</Button>}
      {phase === 'result' && !replaceWhy && <Button variant="secondary" size="md" disabled={busy || !hasMedia || used === 0} title={hasMedia && used === 0 ? t('ui.replaceNone') : undefined} onClick={() => void apply('replace')} data-testid={TID.replace}>{t('replace')}</Button>}
      {phase === 'result' && <Button variant="secondary" size="md" disabled={busy || !hasMedia} onClick={() => void apply('library')} data-testid={TID.library}>{t('library')}</Button>}
      {(phase === 'result' || phase === 'failed') && <Button variant="ghost" size="md" onClick={() => { if (phase === 'result' && jobId) void enginesApi.dismiss(projectId, jobId).catch(() => {}); setPhase('form'); setReport(null); setMessage(''); setJobId(''); }} data-testid={TID.dismiss}>{t('dismiss')}</Button>}
      <Button variant="ghost" size="md" onClick={close}>{t('ui.close')}</Button>
    </>
  );
  const rows = recent.filter((r) => !r.projectId || r.projectId === projectId);
  const statusWord = (s: RecentRun['status']) => t(`ui.status.${s}`);

  return (
    <Dialog open onClose={close} title={t('dialog.title')} size="lg" className="pf-engines-dialog" testId={TID.dialog} footer={footer} closeLabel={t('ui.close')}>
      <div className="pf-engines-body">
        <p className="pf-engines-progress" role="status" aria-live="polite" data-testid={TID.progress}>{phase === 'running' ? partsText(progressParts(report, lang)) : ''}</p>
        {message && <p className="pf-engines-error" role="alert" dir="auto">{phase === 'failed' ? `${t('ui.failedTitle')}: ` : ''}{message}</p>}
        {phase === 'failed' && report?.failure?.logTail && report.failure.logTail.length > 0 && <pre className="pf-engines-log" tabIndex={0} dir="ltr" lang="en" aria-label={t('ui.logLabel')}>{report.failure.logTail.join('\n')}</pre>}
        {replaceWhy && <p className="pf-engines-note" role="status" data-testid={TID.replaceWhy}>{t('ui.replaceKind')}</p>}
        {phase === 'result' && report && <EngineResult projectId={projectId} jobId={jobId} report={report} lang={lang} startWarnings={startWarnings} />}

        {(phase === 'form' || phase === 'running') && (
          <fieldset className="pf-engines-form" disabled={phase === 'running'}>
            <div>
              <span className="pf-engines-h" id={`${uid}-tiles`}>{t('recipes')}</span>
              {recipes === 'loading' && <p className="pf-engines-note">{t('ui.loading')}</p>}
              {recipes === 'failed' && <p className="pf-engines-error" role="alert" dir="auto">{loadError}</p>}
              {Array.isArray(recipes) && recipes.length === 0 && <p className="pf-engines-note">{t('ui.recipesNone')}</p>}
              <div className="pf-engines-tiles" role="radiogroup" aria-labelledby={`${uid}-tiles`}>
                {list.map((r, i) => (
                  <button key={r.id} type="button" role="radio" aria-checked={r.id === chosen} tabIndex={r.id === chosen ? 0 : -1} className="pf-engines-tile" data-testid={TID.recipe(r.id)}
                    ref={(el) => { tiles.current[r.id] = el; }} onClick={() => pick(r)} onKeyDown={(e) => tileKey(e, i)}>
                    <b>{r.name[lang]}</b><br /><span className="pf-engines-note">{r.description[lang]}</span>
                  </button>
                ))}
              </div>
            </div>
            {recipe && !usingCustom && (
              <>
                {recipe.inputs.map((i) => i.kind === 'text'
                  ? <label key={i.name} className="pf-engines-field"><span>{t('ui.inputText', { label: i.label[lang] })}</span>
                      <textarea className="pf-engines-input pf-engines-code" dir="ltr" lang="en" spellCheck={false} rows={6} value={text} onChange={(e) => setText(e.target.value)} data-testid={TID.field(i.name)} /></label>
                  : <p key={i.name} className="pf-engines-note">{clipAssetId ? t('ui.inputSelected', { label: `${i.label[lang]} — ${selected?.clip.id ?? ''}` }) : t('input.none')}</p>)}
                {recipe.fields.length > 0 && (
                  <div className="pf-engines-fields" role="group" aria-label={t('ui.fields')}>
                    {recipe.fields.map((f) => (
                      <label key={f.key} className="pf-engines-field"><span>{f.label[lang]}</span>
                        <input className="pf-engines-input" data-testid={TID.field(f.key)} value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                          {...(f.kind === 'text' ? { type: 'text', dir: 'auto' as const } : f.kind === 'colour' ? { type: 'color' } : { type: 'number', min: f.min, max: f.max, step: 'any' })} />
                      </label>
                    ))}
                  </div>
                )}
                {(fieldErrs.length > 0 || blockers.length > 0) && <ul className="pf-engines-lines" role="alert">{[...fieldErrs, ...blockers].map((p) => <li key={p} dir="auto">{p}</li>)}</ul>}
              </>
            )}
            <label className="pf-engines-field"><span>{t('ui.seconds')}</span>
              <input className="pf-engines-input" type="number" min={5} max={21600} step={1} dir="ltr" value={seconds} placeholder="1800" onChange={(e) => setSeconds(e.target.value)} />
            </label>
            <details className="pf-engines-custom">
              <summary>{t('custom')}</summary>
              <p className="pf-engines-note">{t('custom.hint')}</p>
              {clipAssetId && <p className="pf-engines-note">{t('ui.customUsesClip')}</p>}
              <label className="pf-engines-field"><span>{t('ui.customCommand')}</span>
                <textarea className="pf-engines-input pf-engines-code" dir="ltr" lang="en" spellCheck={false} rows={5} value={custom} data-testid={TID.custom} onChange={(e) => setCustom(e.target.value)} /></label>
              <label className="pf-engines-field"><span>{t('ui.customKind')}</span>
                <select className="pf-engines-input" value={kind} onChange={(e) => setKind(e.target.value as CustomKind)}>
                  <option value="video">{t('ui.kindVideo')}</option><option value="audio">{t('ui.kindAudio')}</option><option value="image">{t('ui.kindImage')}</option>
                </select></label>
              {usingCustom && <p className="pf-engines-note">{t('ui.customOverrides')}</p>}
              {customProblems.length > 0 && <ul className="pf-engines-lines" role="alert">{customProblems.map((p) => <li key={p} dir="auto">{p}</li>)}</ul>}
            </details>
          </fieldset>
        )}

        <EngineLink projectId={projectId} lang={lang} playhead={editor.playhead} {...(state.activeSequenceId ? { sequenceId: state.activeSequenceId } : {})} />

        <section aria-label={t('recent')} data-testid={TID.recent}>
          <h3 className="pf-engines-h">{t('recent')}</h3>
          {rows.length === 0 ? <p className="pf-engines-note">{t('ui.recentNone')}</p> : (
            <ul className="pf-engines-recent">
              {rows.map((r) => (
                <li key={r.jobId} data-testid={TID.recentRow(r.jobId)}>
                  <span dir="auto">{t('ui.recentRow', { name: r.name, engine: r.engine, status: statusWord(r.status) })}{isAgentActor(r.submittedBy) ? ` · ${t('ui.recentAgent', { who: r.submittedBy ?? '' })}` : ''}</span>
                  <Button variant="ghost" size="sm" disabled={phase === 'running'} onClick={() => openRecent(r)}>{t('ui.recentOpen')}</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  );
}

