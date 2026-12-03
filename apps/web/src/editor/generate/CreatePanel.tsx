/**
 * The «יצירה» tab of the «כלי AI» drawer (wave 8 generate): a picture from words, or a still changed by words (version 1; nothing else is
 * offered). Before any request the panel shows the estimate and «מה נשלח» as the SERVER computed them (POST …/generate/estimate: no call
 * to any service); «יצירה עכשיו» says why it is blocked instead of being dead. A refusal from the service is shown as it came. The
 * panel never says a picture is good: every option is «לא נבדק בעין». Prompts and provider texts are data: text in a <bdi>.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { GEN_LIMITS, type GenerateEstimateAnswer, type GenerationJobView, type GenV1Task } from '@pulseframe/core';
import { Button } from '../../ds/index.ts';
import { focusNow } from '../../ds/focus.ts';
import { useEditorState } from '../store.ts';
import { sayFailure } from '../sayFailure.ts';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';
import { generateApi } from './generateApi.ts';
import { GENERATE_UI_BUILT } from './GenerateConnectionCard.tsx';
import { Candidates } from './Candidates.tsx';
import { GenJobRow } from './GenJobRow.tsx';
import { DEFAULT_CANDIDATES, TASKS, applyBody, defaultService, estimateView, isRunning, modelsFor, notTried, priceReadLine, replaceTarget, requestOf, runBlock, servicesFor, stillsOf, type CreateForm, type Placement } from './generate.logic.ts';
import { gs, gx } from './generate.strings.ts';
import { onCreateRequest, takeCreateRequest } from './generate.requests.ts';
import type { GeneratorsState } from './useGenerators.ts';
import './generate.css';

const JOB_KEY = (projectId: string) => `pf.gen.job.${projectId}`;
const remember = (projectId: string, jobId: string | null) => { try { if (jobId) localStorage.setItem(JOB_KEY(projectId), jobId); else localStorage.removeItem(JOB_KEY(projectId)); } catch { /* storage unavailable: the last request is not remembered */ } };
const recall = (projectId: string): string | null => { try { return localStorage.getItem(JOB_KEY(projectId)); } catch { return null; } };
const newKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

export function CreatePanel({ generators }: { generators: GeneratorsState }): ReactElement | null {
  if (!GENERATE_UI_BUILT) return null;
  return <CreatePanelBody generators={generators} />;
}

function CreatePanelBody({ generators: g }: { generators: GeneratorsState }): ReactElement {
  const { editor, state } = useEditorState();
  const { lang, doc } = state;
  const projectId = doc?.id ?? null;
  const [form, setForm] = useState<{ task: GenV1Task; prompt: string; service: string; model: string; size: string; candidates: number; inputAssetId: string }>({ task: 'image', prompt: '', service: '', model: '', size: '', candidates: DEFAULT_CANDIDATES, inputAssetId: '' });
  const [est, setEst] = useState<{ key: string; answer?: GenerateEstimateAnswer; error?: string } | null>(null);
  const [job, setJob] = useState<GenerationJobView | null>(null);
  const [sending, setSending] = useState(false);
  const [applying, setApplying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNote, setCancelNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pollN, setPollN] = useState(0);
  const [pollFailed, setPollFailed] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const wantPrompt = useRef(false);
  const idem = useRef<{ body: string; id: string } | null>(null);

  // a request from the Inspector or the palette: its task and picture, then the keyboard goes to the prompt (given in this commit's layout effect)
  const take = useCallback(() => {
    const r = takeCreateRequest();
    if (!r) return;
    setForm((f) => ({ ...f, task: r.task, inputAssetId: r.inputAssetId ?? '' }));
    wantPrompt.current = true;
  }, []);
  useLayoutEffect(() => { take(); return onCreateRequest(take); }, [take]);
  useLayoutEffect(() => { if (wantPrompt.current) { wantPrompt.current = false; focusNow(promptRef.current); } });

  const list = g.list ?? [];
  const services = servicesFor(list, form.task);
  const svc = services.find((s) => s.id === form.service) ?? defaultService(list, form.task);
  const models = modelsFor(svc, form.task);
  const mdl = models.find((m) => m.id === form.model) ?? models[0];
  const sizes = mdl?.sizes ?? [];
  const stills = stillsOf(doc);
  const selTarget = replaceTarget(doc, editor.selected?.clip);
  const inputId = stills.some((s) => s.id === form.inputAssetId) ? form.inputAssetId : selTarget?.assetId ?? '';
  const eff: CreateForm = { task: form.task, prompt: form.prompt, service: svc?.id ?? '', model: mdl?.id ?? '', size: sizes.includes(form.size) ? form.size : sizes[0] ?? '', candidates: form.candidates, inputAssetId: inputId };
  const body = requestOf(eff);
  const bodyKey = body ? JSON.stringify(body) : '';
  const ready = svc?.state === 'ready';

  // the estimate: server-computed, no call to any service; it must match the form as it stands before anything can be sent
  useEffect(() => {
    if (!body || !projectId || !ready) return;
    let live = true;
    const t = setTimeout(() => {
      generateApi.estimate(projectId, body).then((answer) => { if (live) setEst({ key: bodyKey, answer }); }, (e: unknown) => { if (live) setEst({ key: bodyKey, error: sayFailure(lang, e) }); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [bodyKey, projectId, ready, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const estimate = est && est.key === bodyKey ? est : null;
  const answer = estimate?.answer ?? null;
  const estimating = !!body && ready && !estimate;
  const running = isRunning(job);
  const block = runBlock(lang, { form: eff, service: svc, estimate: answer, estimating, running, sending });
  const view = answer ? estimateView(lang, answer) : null;

  // the last request of this project comes back after a reload (the server keeps its options 7 days)
  useEffect(() => {
    if (!projectId || job) return;
    const id = recall(projectId);
    if (!id) return;
    let live = true;
    generateApi.get(projectId, id).then((j) => { if (live) setJob(j); }, () => { if (live) remember(projectId, null); });
    return () => { live = false; };
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // a running request is asked about once a second (a slower retry while the answer fails)
  useEffect(() => {
    if (!job || !isRunning(job)) return;
    let live = true;
    const t = setTimeout(() => {
      generateApi.get(job.projectId, job.jobId).then((j) => { if (live) { setJob(j); if (pollFailed) setError(null); setPollFailed(false); setPollN((n) => n + 1); } }, (e: unknown) => { if (live) { setError(sayFailure(lang, e)); setPollFailed(true); setPollN((n) => n + 1); } });
    }, pollFailed ? 3000 : 1000);
    return () => { live = false; clearTimeout(t); };
  }, [job?.jobId, job?.state, pollN]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    if (!body || !projectId || block) return;
    if (!idem.current || idem.current.body !== bodyKey) idem.current = { body: bodyKey, id: newKey() };
    setSending(true); setError(null); setNote(null); setCancelNote(null);
    try {
      const j = await generateApi.start(projectId, { ...body, idempotencyKey: idem.current.id });
      idem.current = null;
      setJob(j); setPollFailed(false); remember(projectId, j.jobId);
    } catch (e) { setError(sayFailure(lang, e)); } finally { setSending(false); }
  };
  const cancel = async () => {
    if (!job || cancelling) return;
    const sent = job.state !== 'queued';
    setCancelling(true); setError(null);
    try { const j = await generateApi.cancel(job.projectId, job.jobId); setJob(j); setCancelNote(sent ? gx(lang, 'generate.cancelMaybeCharged') : null); } catch (e) { setError(sayFailure(lang, e)); } finally { setCancelling(false); }
  };
  const apply = async (how: Placement, i: number) => {
    if (!job || !doc || applying) return;
    setApplying(true); setError(null); setNote(null);
    try {
      const b = applyBody(how, i, { playhead: editor.playhead, ...(state.activeSequenceId ? { sequenceId: state.activeSequenceId } : {}), ...(selTarget ? { replaceClipId: selTarget.clipId } : {}) });
      await generateApi.apply(job.projectId, job.jobId, b);
      await editor.load(doc.id);
      setJob(await generateApi.get(job.projectId, job.jobId));
      setNote(gs(lang, how === 'library' ? 'placedLibrary' : how === 'replace' ? 'placedReplaced' : 'placed'));
    } catch (e) { setError(`${gs(lang, 'applyFailed')} ${sayFailure(lang, e)}`); } finally { setApplying(false); }
  };
  const dismissAll = async () => {
    if (!job || applying) return;
    setApplying(true); setError(null);
    try { setJob(await generateApi.dismiss(job.projectId, job.jobId)); setNote(gs(lang, 'dismissedAll')); } catch (e) { setError(sayFailure(lang, e)); } finally { setApplying(false); }
  };

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void run(); return; }
    // Esc while a request runs: the keyboard goes to «ביטול». It never cancels by itself.
    if (e.key === 'Escape' && running && cancelRef.current) { e.preventDefault(); e.stopPropagation(); focusNow(cancelRef.current); }
  };
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const why = block ? `pf-gen-why-${projectId ?? 'x'}` : undefined;

  return (
    <section className="pf-gen" data-testid={TID.panel} aria-label={gs(lang, 'panel')} onKeyDown={onKey}>
      {g.notBuilt && (
        <div className="pf-gen-notice" role="status" data-testid={TID.notBuilt}><strong>{gx(lang, 'generate.state.not_built')}</strong><p className="pf-gen-muted">{gs(lang, 'notBuiltBody')}</p></div>
      )}
      {!g.notBuilt && !g.list && !g.error && <p className="pf-gen-muted" role="status">{gs(lang, 'loading')}</p>}
      {!!g.error && <p className="pf-gen-err" role="alert" data-testid={TID.error}>{sayFailure(lang, g.error)}</p>}
      {!g.notBuilt && g.list && g.list.length === 0 && <p className="pf-gen-muted" role="status">{gs(lang, 'noServices')}</p>}
      {!g.notBuilt && g.list && g.list.length > 0 && (
        <>
          <div role="radiogroup" aria-label={gs(lang, 'kinds')} className="pf-gen-kinds" data-testid={TID.kinds}>
            {TASKS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={form.task === k} tabIndex={form.task === k ? 0 : -1} className="pf-gen-chip" data-testid={TID.kind(k)}
                onClick={() => set({ task: k })}
                onKeyDown={(e) => { const i = TASKS.indexOf(form.task); const rtl = lang === 'he'; const n = e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown' ? 1 : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp' ? -1 : 0; if (n) { e.preventDefault(); const to = TASKS[(i + n + TASKS.length) % TASKS.length]!; set({ task: to }); (e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-testid="${TID.kind(to)}"]`))?.focus(); } }}>
                {gx(lang, k === 'image' ? 'generate.kind.image' : 'generate.kind.image-edit')}
              </button>
            ))}
          </div>

          <label className="pf-gen-field">
            <span>{gx(lang, 'generate.prompt')}</span>
            <textarea ref={promptRef} dir="auto" rows={4} maxLength={GEN_LIMITS.maxPromptChars} className="pf-gen-input" value={form.prompt} placeholder={gx(lang, 'generate.promptHint')} data-testid={TID.prompt} autoComplete="off"
              onChange={(e) => set({ prompt: e.target.value })} aria-describedby={`pf-gen-count-${projectId ?? 'x'}`} />
          </label>
          <p className="pf-gen-muted" id={`pf-gen-count-${projectId ?? 'x'}`}><bdi dir="ltr">{gs(lang, 'promptCount', { n: form.prompt.length, max: GEN_LIMITS.maxPromptChars })}</bdi></p>

          {form.task === 'image-edit' && (
            <label className="pf-gen-field">
              <span>{gs(lang, 'inputAsset')}</span>
              {stills.length === 0 ? <span className="pf-gen-muted">{gs(lang, 'inputMissing')}</span> : (
                <select className="pf-gen-input" value={inputId} onChange={(e) => set({ inputAssetId: e.target.value })}>
                  {inputId === '' && <option value="">{gs(lang, 'inputNone')}</option>}
                  {stills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
            </label>
          )}

          <div className="pf-gen-grid">
            <label className="pf-gen-field"><span>{gx(lang, 'generate.service')}</span>
              <select className="pf-gen-input" value={svc?.id ?? ''} data-testid={TID.service} onChange={(e) => set({ service: e.target.value, model: '', size: '' })}>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name[lang]}{s.state === 'ready' ? '' : ` · ${gx(lang, s.state === 'not_connected' ? 'generate.state.not_connected' : 'generate.state.not_built')}`}</option>)}
              </select>
            </label>
            <label className="pf-gen-field"><span>{gx(lang, 'generate.model')}</span>
              <select className="pf-gen-input" value={mdl?.id ?? ''} data-testid={TID.model} onChange={(e) => set({ model: e.target.value, size: '' })}>
                {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="pf-gen-field"><span>{gx(lang, 'generate.size')}</span>
              <select className="pf-gen-input" value={eff.size} disabled={sizes.length === 0} data-testid={TID.size} onChange={(e) => set({ size: e.target.value })}>
                {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="pf-gen-field"><span>{gx(lang, 'generate.candidates')}</span>
              <select className="pf-gen-input" value={form.candidates} data-testid={TID.count} onChange={(e) => set({ candidates: Number(e.target.value) })}>
                {Array.from({ length: GEN_LIMITS.candidates.max - GEN_LIMITS.candidates.min + 1 }, (_, i) => GEN_LIMITS.candidates.min + i).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>

          <div className="pf-gen-estimate" role="status" aria-live="polite" data-testid={TID.estimate}>
            <p className="pf-gen-muted">{gs(lang, 'estimateHead')}</p>
            {estimating && <p>{gs(lang, 'estimating')}</p>}
            {estimate?.error && <p className="pf-gen-err">{gs(lang, 'estimateFailed')} {estimate.error}</p>}
            {view?.price && <p className="pf-gen-price"><bdi dir="ltr">{view.price}</bdi></p>}
            {view?.unknown && <p className="pf-gen-err">{view.unknown}</p>}
            {answer && priceReadLine(lang, answer) && <p className={view?.stale ? 'pf-gen-warn' : 'pf-gen-muted'}><bdi dir="ltr">{priceReadLine(lang, answer)}</bdi></p>}
            {view && <p className="pf-gen-muted">{view.limits}</p>}
          </div>
          {view?.over && <p className="pf-gen-err" role="alert" data-testid={TID.overLimit}>{view.over}</p>}
          {view && <p className="pf-gen-sent" data-testid={TID.sentLine}><strong>{gs(lang, 'sentLabel')}:</strong> <bdi dir="auto">{view.sent}</bdi></p>}
          {svc && notTried(answer?.wireStatus ?? svc.wireStatus) && <p className="pf-gen-warn" data-testid={TID.notTried}>{gx(lang, 'generate.notTried')}</p>}

          <div className="pf-gen-row">
            <Button variant="primary" busy={sending} {...(block && !sending ? { disabledReason: block.text } : {})} aria-describedby={why} onClick={() => void run()} data-testid={TID.run}>{gx(lang, 'generate.run')}</Button>
            <kbd dir="ltr" className="pf-gen-kbd">{gs(lang, 'runKeys')}</kbd>
          </div>
          {block && !sending && <p className="pf-gen-why" id={why}>{block.text}</p>}
        </>
      )}

      {error && <p className="pf-gen-err" role="alert" data-testid={TID.error}>{error}</p>}
      {job && <GenJobRow ref={cancelRef} job={job} lang={lang} cancelling={cancelling} cancelNote={cancelNote} onCancel={() => void cancel()} />}
      {job && job.state === 'held' && (
        <Candidates job={job} lang={lang} busy={applying} replaceReason={selTarget ? null : gs(lang, 'replaceNeedsClip')}
          onChoose={(i) => void apply('timeline', i)} onLibrary={(i) => void apply('library', i)} onReplace={(i) => void apply('replace', i)} onDismissAll={() => void dismissAll()} />
      )}
      {note && <p className="pf-gen-muted" role="status">{note}</p>}
    </section>
  );
}
