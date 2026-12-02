/**
 * Settings › «חיבורים» › «יצירה» (wave 8 generate). One card per generating service (state, the key field in the OWNER'S session only,
 * «משתמש במפתח של הסוכן», what is sent, the service's terms verbatim or «לבדיקה: …», «השירות לא נוסה כאן עדיין») and the limits card
 * (per request; monthly with «בלי מגבלה חודשית»; this month's spent and held; «שחרור הסכום המוחזק» per held row). The key is typed only
 * here, cleared from the field the moment it is sent, and never shown again, in a note, a toast or a log. Until the server builds the
 * runtime it answers 501: the card then says so (generate.state.not_built) and offers nothing to press.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { GEN_LIMITS, type GenerateLimitsAnswer, type GeneratorStateView } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { ApiFailure } from '../../api.ts';
import { Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { sayFailure } from '../sayFailure.ts';
import { isOwnerActor } from '../library/library.logic.ts';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';
import { generateApi } from './generateApi.ts';
import { limitsBody, notTried, termLine } from './generate.logic.ts';
import { gs, gx } from './generate.strings.ts';
import './generate.css';

/** True once W3 has built the interface of «יצירה» (the tab, the card, the Inspector entry). */
export const GENERATE_UI_BUILT: boolean = true;

type Note = { ok: boolean; text: string } | null;

export function ServiceCard({ s, lang, owner, onChanged }: { s: GeneratorStateView; lang: Lang; owner: boolean; onChanged: () => void }): ReactElement {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const run = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote(null);
    try { await f(); setKey(''); setNote({ ok: true, text: done }); onChanged(); } catch (e) { setKey(''); setNote({ ok: false, text: sayFailure(lang, e) }); } finally { setBusy(false); }
  };
  const save = (e: FormEvent) => { e.preventDefault(); const k = key.trim(); if (k) { setKey(''); void run(() => generateApi.setKey(s.id, k), gx(lang, 'generate.card.keySaved')); } };
  const stateText = gx(lang, s.state === 'ready' ? 'generate.state.ready' : s.state === 'not_connected' ? 'generate.state.not_connected' : 'generate.state.not_built');
  const hid = `pf-gen-card-${s.id}`;
  return (
    <section className="pf-gen-card" aria-labelledby={`${hid}-h`} data-testid={TID.card} data-service={s.id}>
      <h4 id={`${hid}-h`}><bdi>{s.name[lang]}</bdi> <span className="pf-gen-muted" data-testid={TID.cardState} data-state={s.state}>{stateText}</span></h4>
      <p className="pf-gen-muted">{gs(lang, 'cardWhere')}</p>
      {s.state === 'not_connected' && s.next && <p>{gs(lang, 'cardNext')}: {s.next[lang]}</p>}
      {s.keySource === 'agent' && <p data-testid={TID.usesAgentKey}>{gx(lang, 'generate.card.usesAgentKey')}</p>}
      <p className="pf-gen-muted">{s.keySource === 'generate' && s.keyAddedAt ? gs(lang, 'cardKeyAt', { at: s.keyAddedAt.slice(0, 10) }) : s.keySource === null ? gs(lang, 'cardNoKey') : ''}</p>
      <p className="pf-gen-muted">{gx(lang, 'generate.card.whatSent')}</p>
      {notTried(s.wireStatus) && <p className="pf-gen-warn">{gx(lang, 'generate.notTried')}</p>}
      {s.terms.length > 0 && (
        <div className="pf-gen-terms" data-testid={TID.terms}>
          <h5>{gs(lang, 'cardTerms')}</h5>
          <ul>{s.terms.map((t) => (
            <li key={t.id}><q><bdi dir="auto">{termLine(lang, t)}</bdi></q>
              <span className="pf-gen-muted"> <bdi dir="auto">{gs(lang, 'cardTermsSource', { source: t.source, date: t.readAt.slice(0, 10) })}</bdi></span></li>
          ))}</ul>
        </div>
      )}
      {owner ? (
        <form className="pf-gen-form" onSubmit={save}>
          <label className="pf-gen-field"><span>{gx(lang, 'generate.card.key')}</span>
            <input type="password" dir="ltr" className="pf-gen-input" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} data-testid={TID.key} />
          </label>
          <p className="pf-gen-muted">{gs(lang, 'cardKeyHelp')}</p>
          <div className="pf-gen-row">
            <Button type="submit" size="sm" variant="secondary" disabled={busy || !key.trim()} data-testid={TID.keySave}>{gs(lang, 'cardSave')}</Button>
            {s.keySource === 'generate' && <Button type="button" size="sm" variant="ghost" disabled={busy} data-testid={TID.keyForget} onClick={() => void run(() => generateApi.deleteKey(s.id), gx(lang, 'generate.card.forget'))}>{gx(lang, 'generate.card.forget')}</Button>}
          </div>
        </form>
      ) : <p className="pf-gen-muted">{gx(lang, 'generate.card.ownerOnly')}</p>}
      <p role="status" className={note && !note.ok ? 'pf-gen-err' : 'pf-gen-muted'} dir="auto">{note?.text}</p>
    </section>
  );
}

export function LimitsCard({ data, lang, owner, onChanged }: { data: GenerateLimitsAnswer; lang: Lang; owner: boolean; onChanged: () => void }): ReactElement {
  const [per, setPer] = useState(String(data.limits.perRequestCents));
  const [mo, setMo] = useState(data.limits.monthlyCents === null ? '' : String(data.limits.monthlyCents));
  const [none, setNone] = useState(data.limits.monthlyCents === null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  useEffect(() => { setPer(String(data.limits.perRequestCents)); setMo(data.limits.monthlyCents === null ? '' : String(data.limits.monthlyCents)); setNone(data.limits.monthlyCents === null); }, [data.limits.perRequestCents, data.limits.monthlyCents]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setNote(null);
    const r = limitsBody(lang, { perRequest: per, monthly: mo, noMonthly: none });
    if (!r.ok) { setNote({ ok: false, text: r.text }); return; }
    setBusy(true);
    try { await generateApi.setLimits(r.body); setNote({ ok: true, text: gs(lang, 'cardLimitsSaved') }); onChanged(); } catch (err) { setNote({ ok: false, text: sayFailure(lang, err) }); } finally { setBusy(false); }
  };
  const release = async (ledgerId: string) => {
    setBusy(true); setNote(null);
    try { await generateApi.releaseHeld(ledgerId); setNote({ ok: true, text: gs(lang, 'cardReleased') }); onChanged(); } catch (err) { setNote({ ok: false, text: sayFailure(lang, err) }); } finally { setBusy(false); }
  };
  return (
    <section className="pf-gen-card" aria-labelledby="pf-gen-limits-h" data-testid={TID.card} data-card="limits">
      <h4 id="pf-gen-limits-h">{gs(lang, 'cardLimits')}</h4>
      <form className="pf-gen-form" onSubmit={(e) => void save(e)}>
        <label className="pf-gen-field"><span>{gx(lang, 'generate.card.perRequest')}</span>
          <input type="text" inputMode="numeric" dir="ltr" className="pf-gen-input" value={per} readOnly={!owner} onChange={(e) => setPer(e.target.value)} data-testid={TID.perRequest} aria-describedby="pf-gen-limits-max" />
        </label>
        <p className="pf-gen-muted" id="pf-gen-limits-max"><bdi dir="ltr">1–{GEN_LIMITS.maxPerRequestCents}</bdi> {gs(lang, 'cents')}</p>
        <label className="pf-gen-field"><span>{gx(lang, 'generate.card.monthly')}</span>
          <input type="text" inputMode="numeric" dir="ltr" className="pf-gen-input" value={none ? '' : mo} readOnly={!owner} disabled={none} onChange={(e) => setMo(e.target.value)} data-testid={TID.monthly} />
        </label>
        <label className="pf-gen-check"><input type="checkbox" checked={none} disabled={!owner} onChange={(e) => setNone(e.target.checked)} data-testid={TID.noMonthly} /> <span>{gx(lang, 'generate.card.noMonthly')}</span></label>
        {owner ? <div className="pf-gen-row"><Button type="submit" size="sm" variant="secondary" disabled={busy} data-testid={TID.limitsSave}>{gs(lang, 'cardLimitsSave')}</Button></div> : <p className="pf-gen-muted">{gx(lang, 'generate.card.ownerOnly')}</p>}
      </form>
      <p className="pf-gen-muted">{gs(lang, 'cardMonth', { month: data.month })}</p>
      <p data-testid={TID.spent}>{gx(lang, 'generate.card.spent', { spent: data.spentCents, held: data.heldCents })}</p>
      <div data-testid={TID.held}>
        {data.held.length === 0 ? <p className="pf-gen-muted">{gs(lang, 'cardHeldNone')}</p> : (
          <>
            <p className="pf-gen-muted">{gs(lang, 'cardHeldHelp')}</p>
            <ul className="pf-gen-held">{data.held.map((h) => (
              <li key={h.ledgerId}><bdi dir="ltr">{gs(lang, 'cardHeldRow', { cents: h.cents, at: h.at.slice(0, 16).replace('T', ' ') })}</bdi>
                {owner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void release(h.ledgerId)} data-testid={TID.release(h.ledgerId)}>{gx(lang, 'generate.card.release')}</Button>}</li>
            ))}</ul>
          </>
        )}
      </div>
      <p role="status" className={note && !note.ok ? 'pf-gen-err' : 'pf-gen-muted'} dir="auto">{note?.text}</p>
    </section>
  );
}

export function GenerateConnectionCard(): ReactElement | null {
  const { state } = useEditorState();
  const lang = state.lang;
  const owner = isOwnerActor(state.actor);
  const [list, setList] = useState<GeneratorStateView[] | null>(null);
  const [limits, setLimits] = useState<GenerateLimitsAnswer | null>(null);
  const [notBuilt, setNotBuilt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const changed = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    let live = true;
    const fail = (e: unknown) => { if (!live) return; if (e instanceof ApiFailure && e.code === 'generate_not_built') setNotBuilt(true); else setError(sayFailure(lang, e)); };
    generateApi.list().then((r) => { if (live) { setList(r); setNotBuilt(false); setError(null); } }, fail);
    generateApi.limits().then((r) => { if (live) setLimits(r); }, () => undefined);
    return () => { live = false; };
  }, [n, lang]);
  return (
    <section className="pf-gen-conn" aria-labelledby="pf-gen-conn-h">
      <h3 className="pf-set-h" id="pf-gen-conn-h">{gx(lang, 'generate.card.title')}</h3>
      {error && <p className="pf-gen-err" role="alert" data-testid={TID.error} dir="auto">{error}</p>}
      {!list && !error && !notBuilt && <p className="pf-gen-muted" role="status">{gs(lang, 'cardLoading')}</p>}
      {notBuilt && <p className="pf-gen-muted" role="status" data-testid={TID.notBuilt}><strong>{gx(lang, 'generate.state.not_built')}</strong>. {gs(lang, 'cardNotBuilt')}</p>}
      {!owner && list && !notBuilt && <p className="pf-gen-muted">{gx(lang, 'generate.card.ownerOnly')}</p>}
      {!notBuilt && list?.filter((s) => s.where === 'cloud').map((s) => <ServiceCard key={s.id} s={s} lang={lang} owner={owner} onChanged={changed} />)}
      {limits && <LimitsCard data={limits} lang={lang} owner={owner} onChanged={changed} />}
    </section>
  );
}
