/**
 * «התבניות שלכם» in the Templates drawer and the button «שמירת הסרט כתבנית» (wave 8 owntemplate). The button (disabled with its reason
 * while the main sequence has no shots) and the delete buttons exist only in the owner's own session (any other session sees the own
 * cards and nothing to press; the server answers for itself). The save dialog is mounted here. After a save the new card is at the top
 * and takes the focus in the same commit (a layout effect: no timer), with a local note «עוד לא ראיתם סרט שנעשה ממנה» that is not stored.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { OwnTemplateSummary } from '@pulseframe/core';
import { api } from '../../api.ts';
import { focusNow } from '../../ds/focus.ts';
import { useEditor } from '../store.ts';
import { clock } from '../templateDialog.logic.ts';
import { TEMPLATE_STRINGS } from '../templates.strings.ts';
import { TEMPLATE_TESTIDS as TID } from '../templates.testids.ts';
import { templateRefusal } from '../templateRefusals.ts';
import { isOwnerActor } from '../library/library.logic.ts';
import { OWN_TEMPLATE_TESTIDS as ID } from './ownTemplate.testids.ts';
import { OWN_TEMPLATE_UI_BUILT, type OwnTemplateSectionProps } from './ownTemplate.contract.ts';
import { OwnTemplateDialog } from './OwnTemplateDialog.tsx';
import { OwnTemplateSchematic } from './OwnTemplateSchematic.tsx';
import { mergeOwn, say, shotCount } from './ownTemplate.logic.ts';
import { useOwnTemplateRequests } from './ownTemplate.commands.ts';
import './owntemplate.css';

export function OwnTemplateSection({ lang, templates, onOpen, onDeleted }: OwnTemplateSectionProps) {
  const editor = useEditor();
  const state = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState); // with a server snapshot, so the section renders to markup in tests
  const S = TEMPLATE_STRINGS[lang];
  const owner = isOwnerActor(state.actor);
  const shots = shotCount(state.doc);
  const [dialog, setDialog] = useState(false);
  const [saved, setSaved] = useState<OwnTemplateSummary[]>([]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const focusId = useRef<string | null>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const requests = useOwnTemplateRequests();
  const handled = useRef(requests);

  // the palette asked for the dialog (its counter went up since this section was drawn)
  useLayoutEffect(() => {
    if (requests === handled.current) return;
    handled.current = requests;
    if (owner && shots > 0) setDialog(true);
  }, [requests]); // eslint-disable-line react-hooks/exhaustive-deps

  // the new card takes the focus in the commit that draws it; the dialog's own close would give it back to the opener, so it is asserted again once the dialog is gone
  const give = () => {
    const id = focusId.current;
    if (!id) return false;
    const el = document.querySelector<HTMLElement>(`[data-testid=${TID.card}][data-template-id="${CSS.escape(id)}"]`);
    return focusNow(el);
  };
  useLayoutEffect(() => { if (focusId.current) give(); }, [saved, dialog]);
  useEffect(() => {
    if (!focusId.current || dialog) return;
    const id = focusId.current;
    const el = document.querySelector<HTMLElement>(`[data-testid=${TID.card}][data-template-id="${CSS.escape(id)}"]`);
    if (el && document.activeElement !== el) focusNow(el);
    focusId.current = null;
  }, [saved, dialog]);

  if (!OWN_TEMPLATE_UI_BUILT) return null;
  const cards = mergeOwn(saved, templates, gone);

  const remove = async (id: string) => {
    setFailed(null);
    try {
      await api.deleteOwnTemplate(id);
      setConfirming(null);
      focusNow(saveBtn.current); // before the card leaves the page
      setGone((g) => new Set(g).add(id));
      setSaved((x) => x.filter((s) => s.id !== id));
      onDeleted(id);
    } catch (e) { const f = templateRefusal(lang, e); setFailed(f.hint ? `${f.message} — ${f.hint}` : f.message); }
  };

  return (
    <>
      {owner && (
        <>
          <button ref={saveBtn} type="button" className="ghost" data-testid={ID.save} disabled={shots === 0} aria-describedby={shots === 0 ? 'own-tpl-save-why' : undefined} onClick={() => setDialog(true)}>{say(lang, 'owntemplate.save')}</button>
          {shots === 0 && <p id="own-tpl-save-why" className="muted pf-own-note">{say(lang, 'owntemplate.saveNone')}</p>}
        </>
      )}
      {(cards.length > 0 || note) && (
        <section className="pf-own-section" data-testid={ID.section} aria-label={say(lang, 'owntemplate.section')}>
          <h3>{say(lang, 'owntemplate.section')}</h3>
          {note && <p className="pf-own-note" role="status">{note}</p>}
          {failed && <p className="danger pf-own-note" role="alert"><bdi dir="auto">{failed}</bdi></p>}
          <ul className="pf-own-cards">
            {cards.map((s) => {
              const reason = s.available ? null : s.unavailableReason ?? '';
              return (
                <li key={s.id} className="pf-own-cardwrap">
                  <button type="button" className={`pf-tpl-card${s.available ? '' : ' unavailable'}`} data-testid={TID.card} data-own="true" data-template-id={s.id} data-available={s.available ? 'true' : 'false'} data-genre={s.genre}
                    aria-disabled={!s.available || undefined} aria-label={s.available ? S.open(s.name[lang]) : `${s.name[lang]} — ${S.unavailable}`}
                    onClick={() => { if (s.available) onOpen(s); }}>
                    <strong className="pf-tpl-name">{s.name[lang]}</strong>
                    <span className="pf-tpl-badges"><span className="pf-tpl-badge" data-testid={ID.badge}>{say(lang, 'owntemplate.badge')}</span>{!s.available && <span className="pf-tpl-badge off">{S.unavailable}</span>}</span>
                    {s.available && <OwnTemplateSchematic lang={lang} schematic={s.own.schematic} compact />}
                    <span className="pf-tpl-meta">{s.available && <><bdi dir="ltr">{clock(s.seconds)}</bdi> · {S.slots(s.slots.length)} · {S.designedFor[s.designedFor]}</>}</span>
                    {reason && <span className="pf-tpl-reason" data-testid={TID.cardReason}><bdi dir="auto">{reason}</bdi></span>}
                  </button>
                  {owner && (confirming === s.id ? (
                    <div className="pf-own-confirm" role="group" aria-label={say(lang, 'owntemplate.delete')}>
                      <span>{say(lang, 'owntemplate.deleteConfirm')}</span>
                      <button type="button" className="ghost" data-testid={ID.del} data-confirm="true" onClick={() => void remove(s.id)}>{say(lang, 'owntemplate.delete')}</button>
                      <button type="button" className="ghost" onClick={() => { setConfirming(null); focusNow(document.querySelector<HTMLElement>(`[data-testid=${ID.del}][data-template-id="${CSS.escape(s.id)}"]`)); }}>{say(lang, 'asr.cancel')}</button>
                    </div>
                  ) : (
                    <button type="button" className="ghost pf-own-del" data-testid={ID.del} data-template-id={s.id} onClick={() => setConfirming(s.id)}>{say(lang, 'owntemplate.delete')}</button>
                  ))}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {dialog && state.doc && (
        <OwnTemplateDialog lang={lang} projectId={state.doc.id} revision={state.revision} onClose={() => setDialog(false)}
          onSaved={(a) => {
            focusId.current = a.templateId; // before the commit that draws the card and closes the dialog
            setSaved((x) => [a.summary, ...x.filter((y) => y.id !== a.summary.id)]);
            setNote(say(lang, 'owntemplate.notSeenYet'));
            setDialog(false);
          }} />
      )}
    </>
  );
}
