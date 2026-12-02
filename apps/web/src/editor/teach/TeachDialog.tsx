/**
 * The dialog «החילו גם על…» (wave 8 teach; teach-plan.md §3.8 with teach-verify's cuts). BUILDER W3 (sonnet) owns this file after
 * the pre-pass. What it shows, in order (TEACH_TESTIDS names each element):
 *  1. «מה שעשיתם ב־"<שם הקליפ>"»: one tick per part of the derive answer (api.deriveLesson), in its order, with the part's words
 *     (teach.strings part.*) and its detail; the window line (S.window, the heuristic labelled) and its stop; a collapsed «לא נלמד (N)»
 *     with each reason (S.why). An accepted proposal is never in a lesson (the window stops there).
 *  2. «על אילו קליפים»: the clips of the source's sequence, the timeline selection ticked, «כל הקליפים במסלול», at most 200.
 *  3. One row per clip from core planApplyLesson on state.doc (applies / partly / skipped, with each skip's reason through
 *     translateRefusal or S.noSound).
 *  4. The honest lines: S.lookNoPreview whenever a look or an effect part is ticked (there are no before/after stills in version 1),
 *     S.lookNoAdapter when the editor reports no graphics adapter, S.sameSteps with the paste-attributes pointer, S.lightWarning for a
 *     part whose effect has a stir class light* (effects.ts), S.absolute.
 *  5. «החלה על N קליפים» (Enter): editor.commitExact([{ op: 'apply_lesson', args: lessonArgsOf(…) }], LESSON_LABEL, revision, key); a stale
 *     revision shows S.stale and plans again (as PasteAttributesDialog does); then the undo toast with «ביטול».
 * ds Dialog, modal, RTL from lang, focus kept inside, Escape closes, focus back to the opener (craft.state.ts closeSurface's rule);
 * no focus is moved in a later task (deferredFocus.test.ts). Disabled with a toast while a format is viewed (S.notInFormat).
 * TEACH_UI_BUILT (re-exported from teach.state.ts) is true: the chip and the palette entry also wait for core LESSON_OPS_BUILT.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { LESSON_LABEL, LESSON_LIMITS, findClip, type DerivedLessonView } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import { api } from '../../api.ts';
import { Dialog } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { clipLabel } from '../Timeline.tsx';
import { withBdi } from './TeachChip.tsx';
import { clipRows, detailPairs, failureText, hash, honestLines, offeredClips, planOf } from './teach.logic.ts';
import { closeTeach } from './teach.state.ts';
import { teachStrings } from './teach.strings.ts';
import { TEACH_TESTIDS as TID } from './teach.testids.ts';
import { SkillSaveEntry } from './SkillSaveEntry.tsx';
import { tickedWords } from './skills.logic.ts';

export { TEACH_UI_BUILT } from './teach.state.ts';

const short = (t: string) => (t.length > 40 ? `${t.slice(0, 39)}…` : t);

export function TeachDialog({ clipId }: { clipId: string }) {
  const { editor, state } = useEditorState();
  const lang = state.lang, doc = state.doc;
  const S = teachStrings(lang);
  const [opener] = useState<HTMLElement | null>(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const close = () => closeTeach(opener);
  const [lesson, setLesson] = useState<DerivedLessonView | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(state.selection.filter((id) => id !== clipId)));
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectId = doc?.id;
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setReadError(null);
    api.deriveLesson(projectId, clipId).then((l) => { if (live) setLesson(l); }, (e: unknown) => { if (live) { setLesson(null); setReadError(failureText(lang, e)); } });
    return () => { live = false; };
  }, [projectId, clipId, reload, lang]);

  const offered = useMemo(() => (doc ? offeredClips(doc, clipId) : { clips: [], all: 0, sameTrack: [] }), [doc, clipId]);
  const ticked = useMemo(() => (lesson ? lesson.parts.filter((p) => !off.has(p.key)).map((p) => p.key) : []), [lesson, off]);
  const targets = useMemo(() => offered.clips.map((c) => c.id).filter((id) => on.has(id)), [offered, on]);
  const answer = useMemo(() => (doc && lesson ? planOf(doc, lesson, ticked, targets, lang) : { ok: 'nothing' as const }), [doc, lesson, ticked, targets, lang]);
  const rows = useMemo(() => (answer.ok === true ? clipRows(answer.plan, targets) : []), [answer, targets]);
  if (!doc) return null;
  const label = (id: string) => { const c = findClip(doc, id)?.clip; const t = c ? clipLabel(doc, c, lang).replace(/\s+/g, ' ').trim() : id; return short(t || id); };
  const partName = (key: string) => { const p = lesson?.parts.find((x) => x.key === key); return p ? S.part[p.kind] : key; };
  const reason = (code: string, message: string) => (code === 'no_sound' ? S.noSound : translateRefusal(lang, message) ?? message);
  const gpu = state.gpu ? !!state.gpu.available : null;
  const honest = lesson ? honestLines(lesson, ticked, gpu) : null;
  const gets = answer.ok === true ? new Set(answer.plan.applied.map((a) => a.clipId)) : new Set<string>();
  const applies = answer.ok === true && gets.size > 0 && !busy;
  const flip = <K,>(set: ReadonlySet<K>, k: K): Set<K> => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const allOnTrack = offered.sameTrack.length > 0 && offered.sameTrack.every((id) => on.has(id));
  const toggleTrack = () => { const n = new Set(on); for (const id of offered.sameTrack) { if (allOnTrack) n.delete(id); else n.add(id); } setOn(n); setError(null); setStale(false); };
  const apply = async () => {
    if (!applies || answer.ok !== true) return;
    setBusy(true); setError(null); setStale(false);
    const args = answer.args;
    const r = await editor.commitExact([{ op: 'apply_lesson', args }], LESSON_LABEL, state.revision, `teach:${state.revision}:${hash(JSON.stringify(args))}`);
    setBusy(false);
    if (r.kind === 'committed') {
      const out = r.result.results[0]?.output as { applied?: { clipId: string }[]; skipped?: unknown[] } | undefined;
      const clips = new Set(out?.applied?.map((a) => a.clipId)).size;
      const skipped = out?.skipped?.length ?? 0;
      close();
      editor.notify({ kind: r.result.transactionId ? 'undo' : 'info', title: S.done(clips), ...(skipped ? { body: S.skippedBody(skipped) } : {}), ...(r.result.transactionId ? { undoes: r.result.transactionId } : {}) });
    } else if (r.kind === 'stale') { setStale(true); setReload((n) => n + 1); }
    else setError(failureText(lang, new Error(r.message)));
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); void apply(); } };
  const n = gets.size;
  return (
    <Dialog open onClose={close} title={S.dialogTitle} size="md" closeLabel={S.close} testId={TID.dialog}
      footer={<div className="pf-teach-foot">
        {error && <span role="alert" className="err" data-testid={TID.error}><bdi dir="auto">{error}</bdi></span>}
        <SkillSaveEntry clipId={clipId} projectId={projectId} partKeys={ticked} words={tickedWords(lang, lesson?.parts ?? [], ticked)} />
        <button type="button" className="ghost" data-testid={TID.close} onClick={close}>{S.close}</button>
        <button type="button" className="primary" data-testid={TID.apply} disabled={!applies} aria-busy={busy || undefined} onClick={() => void apply()}>{withBdi(S.apply(Math.max(n, 1)))}</button>
      </div>}>
      <div dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang} className="pf-teach" onKeyDown={onKey}>
        {readError ? <p role="status" className="err" data-testid={TID.unreadable}><bdi dir="auto">{readError}</bdi></p>
          : !lesson ? <p role="status" className="hint" data-testid={TID.loading}>{S.loading}</p>
          : lesson.parts.length === 0 ? <p role="status" className="hint">{S.nothing}</p> : (
          <>
            <h3 id="pf-teach-parts">{S.fromClip(label(clipId))}</h3>
            <ul aria-labelledby="pf-teach-parts" data-testid={TID.parts}>
              {lesson.parts.map((p) => {
                const id = `tp-${p.key}`;
                const pairs = detailPairs(p.detail);
                return (
                  <li key={p.key} data-testid={TID.part} data-part={p.key} data-kind={p.kind}>
                    <label htmlFor={id}>
                      <input id={id} type="checkbox" checked={!off.has(p.key)} aria-describedby={pairs.length ? `${id}-d` : undefined} data-testid={TID.partTick} onChange={() => { setOff(flip(off, p.key)); setError(null); setStale(false); }} />
                      <span><strong>{S.part[p.kind]}</strong>{pairs.length > 0 && <span className="detail" id={`${id}-d`}><bdi dir="ltr">{pairs.join(' · ')}</bdi></span>}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="hint" data-testid={TID.window}>{S.window} · {S.stop[lesson.window.stop]} · {withBdi(S.windowNumbers(lesson.window.learningRows, lesson.window.scannedRows))}</p>
            {lesson.notLearned.length > 0 && (
              <details data-testid={TID.notLearned}>
                <summary>{withBdi(S.notLearned(lesson.notLearned.length))}</summary>
                <ul className="scroll">
                  {lesson.notLearned.map((r, i) => <li key={i} className="hint" data-testid={TID.notLearnedRow} data-code={r.reason}><bdi dir="ltr">{r.op}</bdi> — {S.why[r.reason] ?? r.reason}</li>)}
                </ul>
              </details>
            )}
            <h3 id="pf-teach-targets">{S.targets}</h3>
            {offered.all === 0 ? <p className="hint" role="status">{S.noTargets}</p> : (
              <>
                <label><input type="checkbox" checked={allOnTrack} disabled={offered.sameTrack.length === 0} data-testid={TID.allOnTrack} onChange={toggleTrack} /><span>{S.allOnTrack}</span></label>
                <ul className="scroll" aria-labelledby="pf-teach-targets" data-testid={TID.targets}>
                  {offered.clips.map((c) => {
                    const id = `tt-${c.id}`;
                    return (
                      <li key={c.id} data-testid={TID.target} data-clip-id={c.id}>
                        <label htmlFor={id}><input id={id} type="checkbox" checked={on.has(c.id)} data-testid={TID.targetTick} onChange={() => { setOn(flip(on, c.id)); setError(null); setStale(false); }} /><span><bdi dir="auto">{label(c.id)}</bdi></span></label>
                      </li>
                    );
                  })}
                </ul>
                {offered.all > LESSON_LIMITS.targets && <p className="hint">{S.tooManyClips}</p>}
              </>
            )}
            {answer.ok === 'nothing' && <p className="hint" role="status" data-testid={TID.nothingTicked}>{!targets.length && offered.all > 0 ? S.pickClips : S.nothingTicked}</p>}
            {answer.ok === false && <p role="alert" className="err" data-testid={TID.error}><bdi dir="auto">{answer.message}</bdi></p>}
            {rows.length > 0 && (
              <>
                <h3 id="pf-teach-rows">{S.rows}</h3>
                <ul className="rows scroll" aria-labelledby="pf-teach-rows" data-testid={TID.rows}>
                  {rows.map((r) => (
                    <li key={r.clipId} data-testid={TID.row} data-clip-id={r.clipId} data-state={r.state}>
                      <bdi dir="auto">{label(r.clipId)}</bdi> · {S.stateName[r.state]}{r.applied.length > 0 && <> · {withBdi(S.rowApplied(r.applied.length))}</>}
                      {(r.skips.length > 0 || r.rounded.length > 0) && (
                        <ul>
                          {r.skips.map((s) => <li key={`s-${s.part}`} data-testid={TID.rowSkip} data-code={s.code}>{S.rowSkipped(partName(s.part), reason(s.code, s.message))}</li>)}
                          {r.rounded.map((x) => <li key={`r-${x.part}`}>{withBdi(S.rounded(partName(x.part), x.frames))}</li>)}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {honest?.lookNoPreview && <p className="hint" data-testid={TID.lookNoPreview}>{S.lookNoPreview}</p>}
            {honest?.lookNoAdapter && <p className="warn" data-testid={TID.lookNoAdapter}>{S.lookNoAdapter}</p>}
            {honest?.sameSteps && <p className="hint" data-testid={TID.sameSteps}>{S.sameSteps}</p>}
            {honest?.absolute && <p className="hint" data-testid={TID.absolute}>{S.absolute}</p>}
            {honest?.light && <p className="warn" data-testid={TID.lightWarning}>{S.lightWarning}</p>}
            {honest?.speedApprox && <p className="hint" data-testid={TID.speedApprox}>{S.speedApprox}</p>}
          </>
        )}
        {stale && <p role="alert" className="err" data-testid={TID.stale}>{S.stale}</p>}
      </div>
    </Dialog>
  );
}
