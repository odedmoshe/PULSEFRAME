/**
 * «ייבוא ציר זמן» (wave 8 interchange, W3; plan §3.7 as cut by the lead decisions of 2026-12-02). A file picker or a drop for a ‎.otio‎ file (read as
 * text in the browser and sent as `content`), the read-only plan call, the summary and the rate line, one row per media reference
 * («לפי התוכן» / «לפי שם — לבדוק» / «חסר», with «האורך שונה ב־k פריימים» when it does), a select of the project's video, sound and picture files plus
 * «להשאיר חסר», «לבדוק שוב» (the plan again; files are added through the existing media import, there is no add-file button here), the notes and
 * «ייבוא כרצף חדש» (the import call with expectedRevision = the plan's revision and only the bindings the owner changed). After the import the editor opens
 * the new sequence's tab and shows an undo toast. A 409 stale_revision plans again and says so. Errors: translateRefusal + hint. While the server
 * answers 501 the dialog says so (TID.notBuilt). File names are data: <bdi dir="ltr">. ds Dialog; Escape returns the focus to the File menu button.
 */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactElement } from 'react';
import { cleanIxName, IX_LIMITS, type TimelineImportPlanAnswer } from '@pulseframe/core';
import { Button, Dialog } from '../../ds/index.ts';
import { isolate } from '../../ds/util.tsx';
import { useEditorState } from '../store.ts';
import { interchangeApi } from './interchangeApi.ts';
import { INTERCHANGE_TESTIDS as TID } from './interchange.testids.ts';
import { interchangeStrings } from './interchange.strings.ts';
import { closeInterchange } from './interchange.state.ts';
import { effectiveBinding, failureText, fileProblem, foundCount, groupNotes, importBody, isNotBuilt, isStale, keepChoices, projectFiles, rateText, skippedClipCount, type Choices } from './interchange.logic.ts';
import { NoteGroups } from './NoteGroups.tsx';
import './interchange.css';

type Phase = 'idle' | 'reading' | 'planning' | 'importing';

export function ImportTimelineDialog(): ReactElement | null {
  const { editor, state } = useEditorState();
  const doc = state.rawDoc;
  const S = interchangeStrings(state.lang);
  const rtl = state.lang === 'he';
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [plan, setPlan] = useState<TimelineImportPlanAnswer | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<{ text: string; notBuilt: boolean } | null>(null);
  const [stale, setStale] = useState(false);
  const [over, setOver] = useState(false);
  const seq = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const files = useMemo(() => (doc ? projectFiles(doc) : []), [doc]);
  const assetIds = useMemo(() => new Set(files.map((f) => f.id)), [files]);
  if (!doc) return null;
  const projectId = doc.id;

  const fail = (e: unknown) => setError({ text: failureText(state.lang, e, S.notBuilt), notBuilt: isNotBuilt(e) });
  /** The plan call (read-only). `keep` carries the owner's choices over to the new plan for the refs it still lists. */
  const planFor = async (f: { name: string; content: string }, keep: Choices): Promise<boolean> => {
    const mine = ++seq.current;
    setPhase('planning'); setError(null);
    try {
      const p = await interchangeApi.planImport(projectId, { content: f.content, fileName: cleanIxName(f.name, IX_LIMITS.maxFileName) || 'timeline.otio' });
      if (mine !== seq.current || !alive.current) return false;
      setPlan(p); setChoices(keepChoices(keep, p.media, assetIds));
      return true;
    } catch (e) {
      if (mine === seq.current && alive.current) { setPlan(null); fail(e); }
      return false;
    } finally { if (mine === seq.current && alive.current) setPhase('idle'); }
  };
  const take = async (picked: File | null | undefined) => {
    if (!picked) return;
    const problem = fileProblem(picked);
    if (problem) { setPlan(null); setFile(null); setError({ text: S.own(problem), notBuilt: false }); return; }
    setPhase('reading'); setError(null); setStale(false);
    try {
      const content = await picked.text();
      if (!alive.current) return;
      const f = { name: picked.name, content };
      setFile(f); setChoices({});
      await planFor(f, {});
    } catch (e) { if (alive.current) { setPhase('idle'); fail(e); } }
  };
  const again = () => { if (file) { setStale(false); void planFor(file, choices); } };
  const choose = (ref: string, value: string) => setChoices((c) => ({ ...c, [ref]: value === '' ? null : value }));
  const doImport = async () => {
    if (!file || !plan || phase !== 'idle') return;
    setPhase('importing'); setError(null);
    try {
      const r = await interchangeApi.importTimeline(projectId, importBody(plan, file.content, file.name, choices, state.lang));
      await editor.load(projectId);
      editor.setActiveSequence(r.sequenceId);
      const name = cleanIxName(plan.summary.name || file.name.replace(/\.otio$/i, ''), IX_LIMITS.maxSequenceName);
      editor.notify({ kind: 'undo', title: S.imported(name), body: [S.own('placed', { n: r.placed }), ...(r.missing ? [S.own('missingMarked', { n: r.missing })] : []), ...(skippedClipCount(r.skipped) ? [S.own('skippedLine', { n: skippedClipCount(r.skipped) })] : [])].join(' · '), undoes: r.transactionId });
      closeInterchange();
    } catch (e) {
      if (!alive.current) return;
      setPhase('idle');
      if (isStale(e)) { setStale(true); await planFor(file, choices); return; }
      fail(e);
    }
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files?.[0]); };

  const busy = phase !== 'idle';
  const found = plan ? foundCount(plan.media, choices) : 0;
  const anyMissing = !!plan && plan.media.some((m) => effectiveBinding(m, choices).assetId === null);
  const footer = (
    <>
      <Button variant="ghost" onClick={() => closeInterchange()}>{S.own('close')}</Button>
      <span className="pf-ix-spacer" />
      {plan && <Button data-testid={TID.checkAgain} disabled={busy} onClick={again}>{S.checkAgain}</Button>}
      <Button variant="primary" data-testid={TID.importButton} busy={phase === 'importing'} disabledReason={!plan ? S.own('pickFile') : phase === 'planning' || phase === 'reading' ? S.own('planning') : undefined} onClick={() => void doImport()}>{S.importAsNew}</Button>
    </>
  );
  return (
    <Dialog open onClose={() => closeInterchange()} title={S.importTitle} size="lg" closeLabel={S.own('close')} dismissOnBackdrop={false} footer={footer} testId={TID.importDialog} className="pf-ix-dialog">
      <div className="pf-ix-body" dir={rtl ? 'rtl' : 'ltr'} lang={state.lang}>
        <div className={`pf-ix-drop${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          {/* a button, as every other file picker of the editor (styles.css .file): the browser's own «No file chosen / Choose File» is English in a Hebrew dialog (visual audit 2026-12-02) */}
          <label className="ghost file" htmlFor="pf-ix-file">{S.chooseFile}
            <input id="pf-ix-file" type="file" accept=".otio,application/json" data-testid={TID.file} onChange={(e) => { const f = e.target.files?.[0]; void take(f); e.target.value = ''; }} /></label>
          <span className="pf-ix-muted">{S.dropHere}</span>
          {file && <span className="pf-ix-muted">{S.own('fileChosen')}: <bdi dir="auto" className="pf-ix-name">{cleanIxName(file.name, IX_LIMITS.maxFileName)}</bdi></span>}
        </div>
        <p className="pf-ix-line" data-testid={TID.notTried}>{S.notTriedImport}</p>
        {phase === 'reading' && <p className="pf-ix-muted" role="status">{S.own('reading')}</p>}
        {phase === 'planning' && <p className="pf-ix-muted" role="status">{S.own(stale ? 'again' : 'planning')}</p>}
        {phase === 'importing' && <p className="pf-ix-muted" role="status">{S.own('importing')}</p>}
        {error && (error.notBuilt
          ? <p className="pf-ix-error" role="alert" data-testid={TID.notBuilt}>{error.text}</p>
          : <p className="pf-ix-error" role="alert" data-testid={TID.error}>{error.text}</p>)}
        {stale && phase === 'idle' && <p className="pf-ix-muted" role="status">{S.own('stale')}</p>}
        {plan && (
          <>
            <p className="pf-ix-summary" data-testid={TID.summary}>
              {isolate(S.summary(plan.summary.clips, plan.summary.tracks, rateText(plan.summary.rate)))}
              {plan.summary.markers > 0 && <> · {isolate(S.own('markers', { n: plan.summary.markers }))}</>}
            </p>
            {plan.rateDiffers && <p className="pf-ix-line" data-testid={TID.rateLine}>{isolate(S.rateDiffers(rateText(plan.summary.rate), rateText(plan.summary.projectRate), plan.maxShiftFrames))}</p>}
            <section aria-label={S.own('mediaTitle')}>
              <h3 className="pf-ix-h">{S.own('mediaTitle')}</h3>
              {plan.media.length === 0 ? <p className="pf-ix-muted">{S.own('mediaNone')}</p> : (
                <>
                  <p className="pf-ix-muted" data-testid={TID.found}>{isolate(S.found(found, plan.media.length))}</p>
                  <ul className="pf-ix-media" data-testid={TID.media}>
                    {plan.media.map((m) => {
                      const b = effectiveBinding(m, choices);
                      const how = b.how === 'hash' ? S.byHash : b.how === 'name' ? S.byName : b.how === 'owner' ? S.byOwner : S.missing;
                      return (
                        <li key={m.ref} className="pf-ix-mediaRow" data-testid={TID.mediaRow(m.ref)} data-how={b.how} data-ref={m.ref}>
                          <bdi dir="auto" className="pf-ix-name">{m.name}</bdi>
                          <span className="pf-ix-how">{how}</span>
                          {b.durationOffFrames > 1 && <span className="pf-ix-muted">{isolate(S.durationOff(b.durationOffFrames))}</span>}
                          <select data-testid={TID.mediaSelect(m.ref)} aria-label={`${S.own('pickFor', { name: m.name })}`} value={b.assetId ?? ''} onChange={(e) => choose(m.ref, e.target.value)}>
                            <option value="">{S.leaveMissing}</option>
                            {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                  {files.length === 0 && <p className="pf-ix-muted">{S.own('noProjectFiles')}</p>}
                  {anyMissing && <p className="pf-ix-muted">{S.addViaLibrary}</p>}
                </>
              )}
            </section>
            <section aria-label={S.own('notesTitle')} data-testid={TID.importNotes}>
              <h3 className="pf-ix-h">{S.own('notesTitle')}</h3>
              <NoteGroups groups={groupNotes(plan.notes)} S={S} />
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
