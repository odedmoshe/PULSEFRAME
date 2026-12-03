/**
 * The save dialog of «שמירת הסרט כתבנית» (wave 8 owntemplate), on the ds Dialog (focus trap, Escape, focus back to what opened it). The
 * preview is fetched on open and after each «להשאיר את הטקסט» change (and, a moment after typing stops, after the name changes, so the
 * name warning is the server's), always with the revision the dialog shows. A 409 stale_revision on save shows the lists made anew
 * (the answer carries them) and keeps the dialog open. Every clip is in exactly one list (the server's report; a report that breaks
 * this is said, not hidden). The server's own text is shown for every refusal.
 */
import { useEffect, useRef, useState } from 'react';
import { TEMPLATE_GENRES, type OwnTemplatePreviewAnswer, type ProjectDocument } from '@pulseframe/core';
import { Dialog } from '../../ds/Dialog.tsx';
import { api } from '../../api.ts';
import { useEditorState } from '../store.ts';
import { TEMPLATE_STRINGS } from '../templates.strings.ts';
import { templateRefusal } from '../templateRefusals.ts';
import { OWN_TEMPLATE_TESTIDS as ID } from './ownTemplate.testids.ts';
import type { OwnTemplateDialogProps } from './ownTemplate.contract.ts';
import { OwnTemplateSchematic } from './OwnTemplateSchematic.tsx';
import { axisLine, canConfirm, cutsCloseLine, originLine, reportRows, say, schematicTotal, stalePreview } from './ownTemplate.logic.ts';
import './owntemplate.css';

const say1 = (e: unknown, lang: 'he' | 'en') => { const f = templateRefusal(lang, e); return f.hint ? `${f.message} — ${f.hint}` : f.message; };

export function OwnTemplateDialog({ lang, projectId, revision, onClose, onSaved }: OwnTemplateDialogProps) {
  const { state } = useEditorState();
  const doc = state.doc as ProjectDocument | null;
  const rate = doc?.settings.frameRate ?? { num: 30, den: 1 };
  const S = TEMPLATE_STRINGS[lang];
  const [name, setName] = useState('');
  const [genre, setGenre] = useState<(typeof TEMPLATE_GENRES)[number]>(TEMPLATE_GENRES[0]);
  const [keepWords, setKeepWords] = useState(false);
  const [preview, setPreview] = useState<OwnTemplatePreviewAnswer | null>(null);
  const [rev, setRev] = useState(revision);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [stale, setStale] = useState<string | null>(null);
  const seq = useRef(0);
  const nameRef = useRef(name);
  nameRef.current = name;

  const fetchPreview = (kw: boolean, expected: number) => {
    const mine = ++seq.current;
    setLoading(true); setFailed(null);
    const n = nameRef.current.trim();
    api.previewOwnTemplate(projectId, { lang, keepWords: kw, ...(n ? { name: n.slice(0, 60) } : {}), expectedRevision: expected })
      .then((p) => { if (mine !== seq.current) return; setPreview(p); setRev(p.revision); setLoading(false); })
      .catch((e) => {
        if (mine !== seq.current) return;
        const fresh = stalePreview(e);
        if (fresh) { setPreview(fresh); setRev(fresh.revision); setStale(say1(e, lang)); } else { setPreview(null); setFailed(say1(e, lang)); }
        setLoading(false);
      });
  };
  // on open and after each keepWords change
  useEffect(() => { fetchPreview(keepWords, rev); }, [keepWords]); // eslint-disable-line react-hooks/exhaustive-deps
  // a moment after the name stops changing (only once a name is typed): the name warning comes from the server
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const h = setTimeout(() => fetchPreview(keepWords, rev), 600);
    return () => clearTimeout(h);
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!canConfirm({ name, preview, loading, saving })) return;
    setSaving(true); setFailed(null); setStale(null);
    try {
      const a = await api.saveOwnTemplate(projectId, { lang, keepWords, name: name.trim(), genre, expectedRevision: rev });
      onSaved(a);
    } catch (e) {
      const fresh = stalePreview(e);
      if (fresh) { seq.current++; setPreview(fresh); setRev(fresh.revision); setLoading(false); setStale(say1(e, lang)); } else setFailed(say1(e, lang));
    } finally { setSaving(false); }
  };

  const rows = preview ? reportRows(lang, preview.report, rate) : null;
  const own = preview?.summary.own;
  const origin = preview && own && own.axis === 'beats' ? originLine(lang, { bpm: own.bpm, beats: Math.round(schematicTotal(own.schematic) / 192), seconds: preview.summary.seconds }) : null;
  const confirm = canConfirm({ name, preview, loading, saving });
  const footer = (
    <>
      <button type="button" className="ghost" onClick={onClose}>{S.close}</button>
      <button type="button" className="primary" data-testid={ID.confirm} disabled={!confirm} aria-busy={saving || undefined} onClick={() => void save()}>{saving ? say(lang, 'owntemplate.saving') : say(lang, 'owntemplate.confirm')}</button>
    </>
  );
  return (
    <Dialog open onClose={onClose} title={say(lang, 'owntemplate.dialogTitle')} size="lg" closeLabel={S.close} footer={footer} testId={ID.dialog} className="pf-own-dialog">
      <div className="pf-own-form">
        <label className="pf-own-field">{say(lang, 'owntemplate.name')}
          <input type="text" data-testid={ID.name} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-describedby="own-tpl-name-help" />
        </label>
        <p id="own-tpl-name-help" className="muted pf-own-note">{say(lang, 'owntemplate.nameVisible')}</p>
        {preview?.nameWarnings.length ? <p className="pf-own-note" role="status" data-testid={ID.nameWarning}>{preview.nameWarnings.map((w, i) => <span key={i}>{i > 0 && ' · '}{say(lang, 'owntemplate.nameWarning', { word: '' })}<bdi dir="auto">{w}</bdi></span>)}</p> : null}
        <label className="pf-own-field">{say(lang, 'owntemplate.genre')}
          <select data-testid={ID.genre} value={genre} onChange={(e) => setGenre(e.target.value as typeof genre)}>
            {TEMPLATE_GENRES.map((g) => <option key={g} value={g}>{S.genre[g]}</option>)}
          </select>
        </label>
        <label className="pf-own-field" style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" data-testid={ID.keepWords} checked={keepWords} onChange={(e) => setKeepWords(e.target.checked)} />
          {say(lang, 'owntemplate.keepWords')}
        </label>
        {keepWords && <p className="pf-own-note" role="status">{say(lang, 'owntemplate.keepWordsOn')}</p>}
        {stale && <p className="pf-own-note" role="status" data-testid="own-template-stale">{stale}</p>}
        {failed && <p className="danger pf-own-note" role="alert" data-testid="own-template-error"><bdi dir="auto">{failed}</bdi></p>}
        {loading && !preview && <p className="muted" role="status">{S.loading}</p>}
        {preview && rows && (
          <div aria-busy={loading || undefined}>
            <OwnTemplateSchematic lang={lang} schematic={preview.summary.own!.schematic} />
            {origin && <p className="muted pf-own-note">{origin}</p>}
            <p className="muted pf-own-note">{axisLine(lang, preview.report)}</p>
            <div className="pf-own-lists">
              <section aria-labelledby="own-tpl-carried-h">
                <h4 id="own-tpl-carried-h">{say(lang, 'owntemplate.carried')}</h4>
                <ul data-testid={ID.carried}>
                  {rows.carried.map((r) => <li key={r.kind} data-code={r.kind}>{r.text}</li>)}
                  {preview.summary.builtinMusic ? <li data-code="builtin_music">{say(lang, 'owntemplate.builtinMusic')}</li> : null}
                </ul>
              </section>
              <section aria-labelledby="own-tpl-notkept-h">
                <h4 id="own-tpl-notkept-h">{say(lang, 'owntemplate.notCarried')}</h4>
                <ul data-testid={ID.notCarried}>
                  {rows.notKept.map((r) => (
                    <li key={r.code} data-code={r.code}>{r.text} ({r.count})
                      {r.times.length > 0 && <span className="pf-own-times"> {say(lang, 'owntemplate.at', { times: '' })}{r.times.map((t, i) => <span key={t}>{i > 0 && ', '}<bdi dir="ltr">{t}</bdi></span>)}{r.more > 0 && ` +${r.more}`}</span>}
                    </li>
                  ))}
                  {rows.notKept.length === 0 && <li className="muted" data-code="none">—</li>}
                </ul>
              </section>
            </div>
            {cutsCloseLine(lang, preview.report) && <p className="pf-own-note" role="status">{cutsCloseLine(lang, preview.report)}</p>}
            {rows.problems.length > 0 && <p className="danger pf-own-note" role="alert">{rows.problems[0]}</p>}
            {!preview.scan.ok && <p className="danger pf-own-note" role="alert">{say(lang, 'error.code.privacy_scan_failed')}: {preview.scan.findings.map((f) => f.path).join(', ')}</p>}
          </div>
        )}
        <p className="muted pf-own-note" data-testid={ID.privacy}>{say(lang, 'owntemplate.privacy')}</p>
      </div>
    </Dialog>
  );
}
