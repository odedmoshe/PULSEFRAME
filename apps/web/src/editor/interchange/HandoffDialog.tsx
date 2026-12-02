/**
 * «ייצוא לתוכנת עריכה אחרת» (wave 8 interchange, W3; plan §3.7 as cut by the lead decisions of 2026-12-02): two format cards as a radio group
 * with arrows (OTIO, XML; both say «לא נבדק עדיין», C13), the sequence chooser (the main one and the others), the linked-format chooser, the static
 * lines «לא נבדק עדיין בפתיחה ב־Resolve או ב־Premiere» and «בתוכנה השנייה בחרו את התיקייה…», «מה עובר ומה לא» from the answer's notes
 * (approximated and dropped groups folded; each row with its count, and «מעבר» to its time when the note has one), «הורדה» = a Blob made from the
 * answer's `text` under its `fileName` and `mimeType` (C6), and «הורדת כתוביות (SRT)» through the EXISTING captions export when the sequence has
 * captions. No export-sheet tile and no title-marker tick box (cut). The file is asked for when the dialog opens and on every change of the
 * choices (a read: nothing is written to the project); while the server answers 501 the dialog says so (TID.notBuilt) and offers no download.
 * ds Dialog: RTL from lang, focus trapped, Escape closes and the focus returns to the File menu button (interchange.state.ts); no deferred focus.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { INTERCHANGE_FORMATS, type InterchangeFormat, type TimelineExportAnswer } from '@pulseframe/core';
import { Button, Dialog } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { interchangeApi } from './interchangeApi.ts';
import { INTERCHANGE_TESTIDS as TID } from './interchange.testids.ts';
import { interchangeStrings } from './interchange.strings.ts';
import { closeInterchange } from './interchange.state.ts';
import { captionsUrl, fetchCaptionsSrt } from './interchange.captions.ts';
import { exportBlob, exportQuery, failureText, groupNotes, hasCaptions, isNotBuilt, jumpFrame, saveBlob, sequenceChoices, variantChoices } from './interchange.logic.ts';
import { NoteGroups } from './NoteGroups.tsx';
import './interchange.css';

export function HandoffDialog(): ReactElement | null {
  const { editor, state } = useEditorState();
  const doc = state.rawDoc;
  const S = interchangeStrings(state.lang);
  const rtl = state.lang === 'he';
  const projectId = doc?.id ?? '';
  const [format, setFormat] = useState<InterchangeFormat>('otio');
  const [sequenceId, setSequenceId] = useState<string>(() => (doc && Object.hasOwn(doc.sequences, state.activeSequenceId) ? state.activeSequenceId : doc?.mainSequenceId ?? ''));
  const [variantId, setVariantId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<TimelineExportAnswer | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<{ text: string; notBuilt: boolean } | null>(null);
  const [captionsBusy, setCaptionsBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const seq = useRef(0);
  const cardRefs = useRef<Partial<Record<InterchangeFormat, HTMLButtonElement | null>>>({});

  const sequences = useMemo(() => (doc ? sequenceChoices(doc, S.mainName) : []), [doc, S.mainName]);
  const variants = useMemo(() => (doc ? variantChoices(doc) : []), [doc]);
  const isMain = !!doc && sequenceId === doc.mainSequenceId;

  // the file for the current choices: a read; a later answer never overwrites a newer question
  useEffect(() => {
    if (!doc || !sequenceId) return;
    const mine = ++seq.current;
    setBusy(true); setError(null); setDone(null);
    interchangeApi.exportTimeline(projectId, exportQuery(format, sequenceId === doc.mainSequenceId ? null : sequenceId, isMain ? variantId : null)).then(
      (a) => { if (mine === seq.current) { setAnswer(a); setBusy(false); } },
      (e: unknown) => { if (mine === seq.current) { setAnswer(null); setError({ text: failureText(state.lang, e, S.notBuilt), notBuilt: isNotBuilt(e) }); setBusy(false); } },
    );
  }, [projectId, format, sequenceId, variantId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!doc) return null;
  const groups = answer ? groupNotes(answer.notes) : [];
  const withCaptions = hasCaptions(doc, sequenceId);

  const close = () => closeInterchange();
  const pickSequence = (id: string) => { setSequenceId(id); if (id !== doc.mainSequenceId) setVariantId(null); };
  const onCardKey = (e: KeyboardEvent) => {
    const i = INTERCHANGE_FORMATS.indexOf(format);
    let n = i;
    if (e.key === 'ArrowRight') n = rtl ? i - 1 : i + 1;
    else if (e.key === 'ArrowLeft') n = rtl ? i + 1 : i - 1;
    else if (e.key === 'ArrowDown') n = i + 1;
    else if (e.key === 'ArrowUp') n = i - 1;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = INTERCHANGE_FORMATS.length - 1;
    else return;
    e.preventDefault();
    const next = INTERCHANGE_FORMATS[(n + INTERCHANGE_FORMATS.length) % INTERCHANGE_FORMATS.length]!;
    setFormat(next);
    cardRefs.current[next]?.focus();
  };
  const download = () => {
    if (!answer) return;
    const { blob, fileName } = exportBlob(answer);
    if (saveBlob(blob, fileName)) setDone(S.own('downloaded', { name: fileName }));
  };
  const downloadCaptions = async () => {
    setCaptionsBusy(true); setError(null);
    try {
      const text = await fetchCaptionsSrt(captionsUrl(projectId, sequenceId, doc.mainSequenceId, isMain ? variantId : null));
      const base = (answer?.fileName ?? 'captions').replace(/\.[^.]+$/, '') || 'captions';
      if (saveBlob(new Blob([text], { type: 'application/x-subrip;charset=utf-8' }), `${base}.srt`)) setDone(S.own('downloaded', { name: `${base}.srt` }));
    } catch (e) { setError({ text: failureText(state.lang, e, S.notBuilt) || S.own('captionsFailed'), notBuilt: false }); } finally { setCaptionsBusy(false); }
  };
  const jump = (at: TimelineExportAnswer['notes'][number]['at']) => {
    const frame = jumpFrame(at, doc.settings.frameRate);
    if (frame === null) return;
    closeInterchange();
    if (answer && answer.sequenceId !== state.activeSequenceId) editor.setActiveSequence(answer.sequenceId);
    editor.seek(frame);
  };

  const footer = (
    <>
      <Button variant="ghost" onClick={close}>{S.own('close')}</Button>
      <span className="pf-ix-spacer" />
      {withCaptions && <Button data-testid={TID.downloadCaptions} busy={captionsBusy} disabledReason={error?.notBuilt ? S.notBuilt : undefined} onClick={() => void downloadCaptions()}>{S.downloadCaptions}</Button>}
      <Button variant="primary" data-testid={TID.download} busy={busy} disabledReason={!answer && !busy ? (error?.text ?? S.own('sequenceNone')) : undefined} onClick={download}>{S.download}</Button>
    </>
  );
  return (
    <Dialog open onClose={close} title={S.exportTitle} size="lg" closeLabel={S.own('close')} footer={footer} testId={TID.exportDialog} className="pf-ix-dialog">
      <div className="pf-ix-body" dir={rtl ? 'rtl' : 'ltr'} lang={state.lang}>
        <div className="pf-ix-cards" role="radiogroup" aria-label={S.own('formatGroup')} data-testid={TID.formats} onKeyDown={onCardKey}>
          {INTERCHANGE_FORMATS.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={format === f} tabIndex={format === f ? 0 : -1} ref={(el) => { cardRefs.current[f] = el; }}
              className="pf-ix-card" data-testid={TID.format(f)} data-format={f} onClick={() => setFormat(f)}>{S.card(f)}</button>
          ))}
        </div>
        <div className="pf-ix-field">
          <label htmlFor="pf-ix-seq">{S.sequence}</label>
          <select id="pf-ix-seq" data-testid={TID.sequence} value={sequenceId} onChange={(e) => pickSequence(e.target.value)}>
            {sequences.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {variants.length > 0 && (
            <>
              <label htmlFor="pf-ix-var">{S.variant}</label>
              <select id="pf-ix-var" data-testid={TID.variant} value={isMain ? variantId ?? '' : ''} disabled={!isMain} onChange={(e) => setVariantId(e.target.value || null)}>
                <option value="">{S.own('variantNone')}</option>
                {variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </>
          )}
        </div>
        <p className="pf-ix-line" data-testid={TID.notTried}>{S.notTried}</p>
        <p className="pf-ix-line" data-testid={TID.relinkThere}>{S.relinkThere}</p>
        {busy && <p className="pf-ix-muted" role="status">{S.own('preparing')}</p>}
        {error && (error.notBuilt
          ? <p className="pf-ix-error" role="alert" data-testid={TID.notBuilt}>{error.text}</p>
          : <p className="pf-ix-error" role="alert" data-testid={TID.error}>{error.text}</p>)}
        {done && <p className="pf-ix-muted" role="status">{done}</p>}
        {answer && (
          <section aria-label={S.whatCarries} data-testid={TID.notes}>
            <h3 className="pf-ix-h">{S.whatCarries}</h3>
            <NoteGroups groups={groups} S={S} onJump={jump} />
          </section>
        )}
        {withCaptions && <p className="pf-ix-muted">{S.own('captionsNote')}</p>}
      </div>
    </Dialog>
  );
}
