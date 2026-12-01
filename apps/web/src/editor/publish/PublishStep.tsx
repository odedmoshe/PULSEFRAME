/**
 * «פרסום» in the editor (wave 8 publish, W3). The step is a dialog opened by «פרסום…» on the finished file card (the export sheet's
 * file card mounts <PublishButton jobId />): destination chips with their state in words, the form drawn from core PUBLISH_RULES,
 * live validatePublish (issues under their field, warnings above the button, publish_outward first), the thumbnail (a PNG export of
 * the frame under the playhead, same sequence and size as the film), the send with its progress and cancel, the result link or the
 * failure with its next step. A part the server does not have yet says so (501 publish_not_built): never a spinner without an end.
 * Mount points (frozen): ExportSheet.tsx FileCard `<PublishButton jobId />`; SettingsDialog.tsx `<PublishConnections />`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Send } from 'lucide-react';
import { PUBLISH_DESTINATIONS, PUBLISH_RULES, validatePublish, type DestinationState, type PublishDestinationId, type PublishIssue, type PublishPlan, type PublishThumbFacts } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { api, ApiFailure } from '../../api.ts';
import { Button, Dialog } from '../../ds/index.ts';
import { sayFailure } from '../sayFailure.ts';
import { setSettingsOpen } from '../chromeState.ts';
import { useEditorState } from '../store.ts';
import { PublishForm, TermRows } from './PublishForm.tsx';
import { PUBLISH_TESTIDS as TID } from './publish.testids.ts';
import { applyPlanMeta, destinationName, emptyForm, failureLine, formToMeta, issuesByField, orderWarnings, px, rovingNext, stageLine, warningLine, fileIssues, type PublishFormState, type PublishKey } from './publish.logic.ts';
import { publishApi } from './publishApi.ts';
import { usePublishJob } from './usePublishJob.ts';
import './publish.css';

export { PublishConnections } from './PublishConnections.tsx';
/** The step and the cards work end to end (proof:publish P12). */
export const PUBLISH_UI_BUILT = true;

const notBuilt = (e: unknown): boolean => e instanceof ApiFailure && (e.status === 501 || e.code === 'publish_not_built');
const newKey = (): string => (globalThis.crypto?.randomUUID?.() ?? `pf-${Date.now()}-${Math.random().toString(36).slice(2)}`);

interface Thumb { jobId: string; frame: number; status: 'making' | 'ready' | 'failed'; bytes: number | null; size: { w: number; h: number } | null }
/** Where a destination that needs setting up leads: Settings › «חיבורים» (opened from the button, never a dead one). */
const needsSetup = (s: DestinationState['state'] | undefined): boolean => s === 'needs_client' || s === 'needs_sign_in' || s === 'needs_folder';

export function PublishButton({ jobId }: { jobId: string }): ReactElement | null {
  const { state } = useEditorState();
  const [open, setOpen] = useState(false);
  if (!PUBLISH_UI_BUILT) return null;
  return (
    <>
      <Button variant="secondary" size="md" icon={<Send size={16} aria-hidden="true" />} data-testid={TID.open} onClick={() => setOpen(true)}>{px(state.lang, 'publish.open')}</Button>
      {/* a portal inside the export sheet's React tree would also send its keys up to the sheet's own focus trap: they stop here */}
      <span className="pf-pub-host" onKeyDown={(e) => e.stopPropagation()}>{open && <PublishDialog exportJobId={jobId} onClose={() => setOpen(false)} />}</span>
    </>
  );
}

export function PublishDialog({ exportJobId, onClose }: { exportJobId: string; onClose: () => void }): ReactElement {
  const { editor, state } = useEditorState();
  const lang: Lang = state.lang;
  const projectId = state.doc!.id;
  const [dests, setDests] = useState<DestinationState[] | null>(null);
  const [destsProblem, setDestsProblem] = useState<{ notBuilt: boolean; text: string } | null>(null);
  const [dest, setDest] = useState<PublishDestinationId>('youtube');
  const [form, setForm] = useState<PublishFormState>(() => emptyForm(state.doc?.name ?? ''));
  const [plan, setPlan] = useState<PublishPlan | null>(null);
  const [planProblem, setPlanProblem] = useState(false);
  const prefilled = useRef<Set<string>>(new Set());
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const [thumbProblem, setThumbProblem] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendProblem, setSendProblem] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<PublishIssue[]>([]);
  const [cancelProblem, setCancelProblem] = useState<string | null>(null);
  const idemKey = useRef<string>(newKey());
  const { view, stale } = usePublishJob(jobId, jobId ? state.publishJobs[jobId] ?? null : null);

  useEffect(() => {
    let live = true;
    publishApi.destinations().then((l) => { if (live) { setDests(l); setDestsProblem(null); } }).catch((e) => { if (live) setDestsProblem({ notBuilt: notBuilt(e), text: notBuilt(e) ? px(lang, 'publish.notConnectedYet') : sayFailure(lang, e) }); });
    return () => { live = false; };
  }, [lang]);
  // the server's prefill (title from the project's name, the credit lines in the description) is taken once per destination
  useEffect(() => {
    let live = true;
    setPlan(null); setPlanProblem(false);
    publishApi.plan(projectId, { destination: dest, exportJobId, lang }).then((p) => {
      if (!live) return;
      setPlan(p);
      if (!prefilled.current.has(dest)) { prefilled.current.add(dest); setForm((f) => applyPlanMeta(f, p.meta)); }
    }).catch(() => { if (live) setPlanProblem(true); });
    return () => { live = false; };
  }, [projectId, exportJobId, dest, lang]);

  const rovers = useRef<(HTMLButtonElement | null)[]>([]);
  // until the server answers (or when it cannot), the chips are the two destinations of core with no state of their own
  const chips: DestinationState[] = dests ?? PUBLISH_DESTINATIONS.map((d) => ({ destination: d, state: 'not_built' as const }));
  const current = dests?.find((d) => d.destination === dest);
  const ready = current?.state === 'ready';

  const thumbFacts: PublishThumbFacts | null = thumb?.status === 'ready' && thumb.size && thumb.bytes !== null ? { mimeType: 'image/png', bytes: thumb.bytes, width: thumb.size.w, height: thumb.size.h } : null;
  const check = useMemo(() => validatePublish(dest, formToMeta(form), null, PUBLISH_RULES[dest].thumbnail ? thumbFacts : null, Date.now()), [dest, form, thumbFacts?.bytes, thumbFacts?.width, thumbFacts?.height]);
  const issues = useMemo(() => [...check.issues, ...(plan ? fileIssues(plan.issues) : []), ...serverIssues.filter((i) => !check.issues.some((c) => c.code === i.code && c.field === i.field))], [check, plan, serverIssues]);
  const byField = issuesByField(issues);
  const warnings = orderWarnings([...check.warnings, ...(plan?.warnings ?? []).filter((w) => w.code === 'thumbnail_ratio' && !check.warnings.some((c) => c.code === w.code))]);

  const change = useCallback((patch: Partial<PublishFormState>) => { setForm((f) => ({ ...f, ...patch })); setServerIssues([]); }, []);
  const running = sending || (view !== null && (view.phase === 'waiting' || view.phase === 'running'));
  const finished = view?.phase === 'done';

  // «יצירה מהפריים הנוכחי»: the existing PNG export of the frame under the playhead, same sequence and size as the film
  const makeThumb = async () => {
    setThumbProblem(null);
    const frame = editor.frame;
    try {
      const film = await api.job(exportJobId);
      const o = (film.options ?? {}) as { variantId?: string; sequenceId?: string; scale?: number };
      const opts = { format: 'png' as const, frame, ...(o.variantId ? { variantId: o.variantId } : {}), ...(o.sequenceId ? { sequenceId: o.sequenceId } : {}), ...(typeof o.scale === 'number' ? { scale: o.scale } : {}) };
      const started = await api.startExport(projectId, opts);
      setThumb({ jobId: started.jobId, frame, status: 'making', bytes: null, size: null });
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const j = await api.job(started.jobId);
        if (j.status === 'succeeded') { setThumb({ jobId: started.jobId, frame, status: 'ready', bytes: typeof j.output?.bytes === 'number' ? j.output.bytes : null, size: null }); return; }
        if (j.status === 'failed' || j.status === 'canceled') break;
      }
      setThumb(null); setThumbProblem(px(lang, 'publish.thumbnail.failed'));
    } catch (e) { setThumb(null); setThumbProblem(sayFailure(lang, e)); }
  };

  const send = async () => {
    setSending(true); setSendProblem(null); setServerIssues([]); setCancelProblem(null);
    try {
      const a = await publishApi.publish(projectId, { destination: dest, exportJobId, meta: formToMeta(form), ...(thumb?.status === 'ready' && PUBLISH_RULES[dest].thumbnail ? { thumbnail: { exportJobId: thumb.jobId } } : {}), idempotencyKey: idemKey.current });
      setJobId(a.jobId);
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'publish_invalid') setServerIssues(((e.details as { issues?: PublishIssue[] } | undefined)?.issues ?? []));
      setSendProblem(notBuilt(e) ? px(lang, 'publish.notConnectedYet') : sayFailure(lang, e));
      idemKey.current = newKey();
    } finally { setSending(false); }
  };
  const cancel = async () => { if (!jobId) return; setCancelProblem(null); try { await api.cancelJob(jobId); } catch { setCancelProblem(px(lang, 'publish.fail.cancelFailed')); } };
  const again = () => { setJobId(null); idemKey.current = newKey(); };

  const blockedReason = !dests ? (destsProblem ? (destsProblem.notBuilt ? px(lang, 'publish.notConnectedYet') : px(lang, 'publish.stateUnknown')) : px(lang, 'publish.loading')) : !ready ? px(lang, 'publish.destNotReady') : issues.length === 1 ? px(lang, 'publish.sendBlockedOne') : issues.length > 1 ? px(lang, 'publish.sendBlocked', { n: issues.length }) : null;
  const chipKey = (i: number) => (e: KeyboardEvent) => {
    const to = rovingNext(chips.length, i, e.key, lang === 'he');
    if (to === null) return;
    e.preventDefault(); setDest(chips[to]!.destination); rovers.current[to]?.focus();
  };
  const fail = view?.phase === 'failed' && view.error ? failureLine(lang, view.error) : null;
  const result = view?.result;
  const stage = stageLine(lang, view?.progress ?? null);
  const folderParts = px(lang, 'publish.done.folder', { name: '\u0000' }).split('\u0000');

  const footer = (
    <div className="pf-pub-foot">
      <div className="pf-pub-warnings" data-testid={TID.warnings} role="note">
        {warnings.map((w) => <p key={w.code} data-warning={w.code} dir="auto">{warningLine(lang, w)}</p>)}
        {dest === 'youtube' && <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.cannotUndo')}</p>}
      </div>
      {jobId && !finished && !fail && view?.phase !== 'canceled' && (
        <div className="pf-pub-progress" data-testid={TID.progress} data-stage={view?.progress?.stage ?? ''} role="status">
          <span dir="auto">{stage.text}</span>
          <progress max={100} {...(stage.pct !== null ? { value: stage.pct } : {})} aria-label={px(lang, 'publish.progress.label')} />
          {stale && <span className="pf-pub-muted" dir="auto">{px(lang, 'publish.progress.noUpdate')}</span>}
          <span className="pf-pub-muted" dir="auto">{px(lang, 'publish.runsOnServer')}</span>
        </div>
      )}
      {finished && result && (
        <div className="pf-pub-result" data-testid={TID.result} role="status">
          <b>{px(lang, 'publish.result.title')}</b>
          {result.destination === 'youtube' ? (
            <>
              <a href={result.url} target="_blank" rel="noopener noreferrer" dir="ltr" data-testid={TID.resultLink}>{result.url}</a>
              <span dir="auto">{px(lang, 'publish.result.visibility', { v: px(lang, `publish.visibility.${result.visibility}` as PublishKey) })}{result.publishAt ? ` · ${px(lang, 'publish.result.scheduled', { at: new Date(result.publishAt).toLocaleString(lang) })}` : ''}</span>
              {result.thumbnail === 'not_set' && <span dir="auto">{px(lang, 'publish.done.thumbnailNotSet')}</span>}
            </>
          ) : (
            <span dir="auto">{folderParts[0]}<bdi dir="ltr" className="pf-pub-path" data-testid={TID.resultLink}>{result.folderName}</bdi>{folderParts[1]}</span>
          )}
          {result.warnings.filter((w) => w.code !== 'publish_outward' && w.code !== 'visibility_default_private').map((w) => <span key={w.code} className="pf-pub-muted" dir="auto">{warningLine(lang, w)}</span>)}
        </div>
      )}
      {(fail || view?.phase === 'canceled' || sendProblem || cancelProblem) && (
        <div className="pf-pub-failure" data-testid={TID.failure} role="alert">
          {fail ? <><b>{px(lang, 'publish.fail.title')}</b><span dir="auto">{fail.text}</span>{fail.detail && <bdi dir="ltr" className="pf-pub-path">{fail.detail}</bdi>}</>
            : view?.phase === 'canceled' ? <span dir="auto">{px(lang, 'publish.fail.canceled')}</span> : null}
          {sendProblem && <span dir="auto">{sendProblem}</span>}
          {cancelProblem && <span dir="auto">{cancelProblem}</span>}
        </div>
      )}
      <div className="pf-pub-actions">
        {running && jobId && <Button variant="secondary" size="md" onClick={() => void cancel()} data-testid={TID.cancel}>{px(lang, 'publish.cancel')}</Button>}
        {!finished && (
          <Button variant="primary" size="md" icon={<Send size={16} aria-hidden="true" />} busy={sending} disabledReason={running || blockedReason ? (blockedReason ?? px(lang, 'publish.progress.waiting')) : undefined}
            onClick={() => { if (fail || view?.phase === 'canceled') again(); void send(); }} data-testid={TID.send}>{px(lang, 'publish.send')}</Button>
        )}
        {blockedReason && !running && <span className="pf-pub-muted" role="note" dir="auto">{blockedReason}</span>}
        {needsSetup(current?.state) && <Button variant="ghost" size="md" onClick={() => { onClose(); setSettingsOpen(true); }}>{px(lang, 'publish.openSettings')}</Button>}
        <Button variant="ghost" size="md" onClick={onClose}>{px(lang, 'publish.close')}</Button>
      </div>
    </div>
  );

  return (
    <Dialog open onClose={onClose} title={px(lang, 'publish.step')} closeLabel={px(lang, 'publish.close')} size="lg" className="pf-pub" testId={TID.step} footer={footer}>
      <div className="pf-pub-body">
        {destsProblem && <p className="pf-pub-problem" role="alert" dir="auto">{destsProblem.text}</p>}
        <div className="pf-pub-dest-head"><span className="pf-pub-label" id="pf-pub-dest-label">{px(lang, 'publish.destination')}</span></div>
        <div role="radiogroup" aria-labelledby="pf-pub-dest-label" className="pf-pub-chips">
          {chips.map((d, i) => (
            <button key={d.destination} type="button" role="radio" aria-checked={dest === d.destination} tabIndex={dest === d.destination ? 0 : -1} ref={(el) => { rovers.current[i] = el; }}
              className={`pf-pub-chip${dest === d.destination ? ' is-on' : ''}`} data-testid={TID.destination(d.destination)} disabled={running}
              onClick={() => setDest(d.destination)} onKeyDown={chipKey(i)}>
              <bdi>{destinationName(lang, d.destination)}</bdi>
              <span className="pf-pub-chip-state" data-testid={TID.destinationState(d.destination)} data-state={d.state}>{dests ? px(lang, `publish.state.${d.state}` as PublishKey) : destsProblem ? (destsProblem.notBuilt ? px(lang, 'publish.state.not_built') : '—') : px(lang, 'publish.loading')}</span>
            </button>
          ))}
        </div>
        {planProblem && <p className="pf-pub-muted" role="note" dir="auto">{px(lang, 'publish.prefillFailed')}</p>}
        {plan && plan.meta.description && <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.credits')}</p>}
        <PublishForm lang={lang} dest={dest} form={form} onChange={change} issues={byField} disabled={running || finished} />
        {PUBLISH_RULES[dest].thumbnail && (
          <div className="pf-pub-field pf-pub-thumb">
            <span className="pf-pub-label">{px(lang, 'publish.thumbnail')}</span>
            <div className="pf-pub-row">
              <Button variant="secondary" size="md" onClick={() => void makeThumb()} disabled={running || thumb?.status === 'making'} data-testid={TID.thumbFromFrame}>{thumb?.status === 'making' ? px(lang, 'publish.thumbnail.making') : px(lang, 'publish.thumbnail.fromFrame')}</Button>
              {thumb && <Button variant="ghost" size="md" onClick={() => { setThumb(null); setThumbProblem(null); }} disabled={running} data-testid={TID.thumbNone}>{px(lang, 'publish.thumbnail.none')}</Button>}
              {!thumb && <span className="pf-pub-muted" data-testid={TID.thumbNone} dir="auto">{px(lang, 'publish.thumbnail.none')}</span>}
            </div>
            {thumb?.status === 'ready' && (
              <figure className="pf-pub-figure">
                <img className="pf-pub-img" data-testid={TID.thumbImage} src={`/api/v1/jobs/${encodeURIComponent(thumb.jobId)}/output`} alt={px(lang, 'publish.thumbnail.alt')}
                  onLoad={(e) => { const im = e.currentTarget; setThumb((t) => (t && t.jobId === thumb.jobId ? { ...t, size: { w: im.naturalWidth, h: im.naturalHeight } } : t)); }} />
                <figcaption className="pf-pub-muted" dir="auto">{px(lang, 'publish.thumbnail.picked', { frame: thumb.frame })}{thumb.size && thumb.bytes !== null ? ` · ${px(lang, 'publish.thumbnail.size', { w: thumb.size.w, h: thumb.size.h, bytes: thumb.bytes })}` : ''}</figcaption>
              </figure>
            )}
            {thumbProblem && <p className="pf-pub-problem" role="alert" dir="auto">{thumbProblem}</p>}
            <p className="pf-pub-issue" aria-live="polite" data-testid={TID.issue('thumbnail')}>{(byField.thumbnail ?? []).map((i) => <span key={i.code} className="pf-pub-issue-line" dir="auto">{px(lang, `publish.issue.${i.code}` as PublishKey, i.numbers)}</span>)}</p>
          </div>
        )}
        {(byField.file ?? []).length > 0 && <p className="pf-pub-issue" role="alert" data-testid={TID.issue('file')}>{(byField.file ?? []).map((i) => <span key={i.code} className="pf-pub-issue-line" dir="auto">{px(lang, `publish.issue.${i.code}` as PublishKey, i.numbers)}</span>)}</p>}
        {PUBLISH_RULES[dest].terms.length > 0 && (
          <details className="pf-pub-details">
            <summary>{px(lang, 'publish.terms')}</summary>
            <TermRows lang={lang} ids={PUBLISH_RULES[dest].terms} testId={TID.terms} />
          </details>
        )}
      </div>
    </Dialog>
  );
}
