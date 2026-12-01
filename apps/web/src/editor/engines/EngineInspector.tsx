/**
 * The Inspector section of an engine result (wave 8 engines, W3): the engine and its version, the script (left to right, editable) and
 * «עריכה ויצירה מחדש»: GET the recipe, run it with the (edited) script and `then.replaceAssetId`, so the file is replaced on the
 * timeline when the run finishes. Inputs that are no longer in the project are named and the button waits. Renders nothing for a clip
 * whose file has no provenance.engine.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { Clip, EngineAssetRecipe } from '@pulseframe/core';
import { Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { enginesApi } from './enginesApi.ts';
import { ENGINES_TESTIDS as TID } from './engines.testids.ts';
import { enginesT } from './engines.strings.ts';
import { errorText, failureText, pollRun, remakeRequest, rememberRun, scriptOf } from './engines.logic.ts';
import './engines.css';

export function EngineInspector({ clip }: { clip: Clip }): ReactElement | null {
  const { state } = useEditorState();
  const doc = state.doc;
  const assetId = clip.type === 'media' ? clip.assetId : '';
  const rec = doc && assetId ? doc.assets[assetId]?.provenance?.engine : undefined;
  const lang = state.lang;
  const t = enginesT(lang);
  const [recipe, setRecipe] = useState<EngineAssetRecipe | null>(null);
  const [script, setScript] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const projectId = doc?.id ?? '';
  const sha = rec?.jobId ?? '';
  // read the recipe when the clip's file (its record) changes; one call, answered into one state
  useEffect(() => {
    if (!rec || !projectId) return;
    let on = true;
    setRecipe(null); setMessage(t('ui.inspectorLoading'));
    enginesApi.recipe(projectId, assetId).then((r) => { if (on) { setRecipe(r); setScript(scriptOf(r.request)); setMessage(''); } }, (e) => { if (on) setMessage(t('ui.inspectorFailed', { why: errorText(e, lang) })); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetId, sha, projectId]);
  if (!rec) return null;

  const missing = recipe?.missingInputs ?? [];
  const remake = async () => {
    if (!recipe) return;
    setBusy(true); setMessage('');
    try {
      const req = remakeRequest(recipe.request, assetId, script);
      const r = await enginesApi.run(projectId, req);
      rememberRun({ jobId: r.jobId, projectId, name: req.name, engine: req.engine, status: 'queued' });
      if (alive.current) setMessage(t('ui.inspectorStarted'));
      const fin = await pollRun({
        report: () => enginesApi.report(projectId, r.jobId), sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
        onReport: (x) => rememberRun({ jobId: r.jobId, projectId, name: req.name, engine: req.engine, status: x.status }),
        stopped: () => !alive.current,
      });
      if (fin && alive.current) setMessage(fin.status === 'succeeded' ? (fin.autoApply?.status === 'refused' ? errorText(Object.assign(new Error(fin.autoApply.error.message), { hint: fin.autoApply.error.hint }), lang) : t('ui.inspectorReplaced')) : fin.failure ? failureText(fin.failure, lang) : t('ui.canceled'));
    } catch (e) { if (alive.current) setMessage(errorText(e, lang)); } finally { if (alive.current) setBusy(false); }
  };

  return (
    <div className="pf-engines-inspector" data-testid={TID.inspector}>
      <b>{t('inspector', { engine: rec.engine })}</b>
      <p className="pf-engines-note">{t('ui.inspectorEngine', { engine: rec.engine, v: rec.engineVersion })} · {t('inspector.when', { v: rec.engineVersion, job: rec.jobId })}</p>
      <p className="pf-engines-note">{t('unseen')}</p>
      {recipe && <p className="pf-engines-note">{t('ui.inspectorMode', { mode: recipe.request.mode })}</p>}
      {recipe && recipe.request.mode !== 'argv' && (
        <label className="pf-engines-field" style={{ inlineSize: '100%' }}><span>{t('ui.inspectorScript')}</span>
          <textarea className="pf-engines-input pf-engines-code" dir="ltr" lang="en" spellCheck={false} rows={8} value={script} data-testid={TID.inspectorScript} onChange={(e) => setScript(e.target.value)} />
        </label>
      )}
      {missing.length > 0 && <ul className="pf-engines-lines" role="alert">{missing.map((n) => <li key={n} dir="auto">{t('remake.missing', { name: n })}</li>)}</ul>}
      <Button variant="secondary" size="sm" busy={busy} disabled={!recipe || missing.length > 0} onClick={() => void remake()} data-testid={TID.remake}>{t('remake')}</Button>
      <p className="pf-engines-note" role="status" aria-live="polite" dir="auto">{message}</p>
    </div>
  );
}
