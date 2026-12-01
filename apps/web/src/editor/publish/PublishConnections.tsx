/**
 * Settings › «חיבורים» — the publishing cards (wave 8 publish, W3): YouTube (the owner's own Google client, the sign-in the owner
 * opens in their own browser, the 7-day ESTIMATE, «ניתוק», «מה נשלח») and the folder. The client and the sign-in are the owner's own
 * session only; any other session sees the state line. Nothing here ever shows a token or a stored secret: the secret input is
 * emptied after saving and the server never sends it back.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { type DestinationState, type PublishSettings, type SignInStart } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { ApiFailure } from '../../api.ts';
import { Button } from '../../ds/index.ts';
import { sayFailure } from '../sayFailure.ts';
import { isOwnerActor } from '../library/library.logic.ts';
import { useEditorState } from '../store.ts';
import { TermRows } from './PublishForm.tsx';
import { PUBLISH_TESTIDS as TID } from './publish.testids.ts';
import { px, safeHref, type PublishKey } from './publish.logic.ts';
import { publishApi } from './publishApi.ts';
import './publish.css';

const notBuilt = (e: unknown): boolean => e instanceof ApiFailure && (e.status === 501 || e.code === 'publish_not_built');
const when = (lang: Lang, iso: string | null | undefined): string => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(lang); };
type Note = { ok: boolean; text: string } | null;

function Field({ id, label, value, onChange, type = 'text', testId, mono = true }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'password'; testId?: string; mono?: boolean }): ReactElement {
  return (
    <label className="pf-pub-field" htmlFor={id}>
      <span className="pf-pub-label">{label}</span>
      <input id={id} type={type} dir={mono ? 'ltr' : 'auto'} className="pf-pub-input" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} {...(testId ? { 'data-testid': testId } : {})} />
    </label>
  );
}

/** The YouTube card. Presentational over its props so it renders without a server (the tests do). */
export function YoutubeCard({ lang, owner, s, onState }: { lang: Lang; owner: boolean; s: DestinationState; onState: (s: DestinationState) => void }): ReactElement {
  const [cid, setCid] = useState(''); const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [start, setStart] = useState<SignInStart | null>(null);
  const run = async (f: () => Promise<DestinationState>, done: string, clear = false) => {
    setBusy(true); setNote(null);
    try { onState(await f()); if (clear) { setCid(''); setSecret(''); } setNote({ ok: true, text: done }); } catch (e) { setNote({ ok: false, text: sayFailure(lang, e) }); } finally { setBusy(false); }
  };
  const signIn = async () => {
    setBusy(true); setNote(null); setStart(null);
    try { setStart(await publishApi.signIn()); } catch (e) { setNote({ ok: false, text: sayFailure(lang, e) }); } finally { setBusy(false); }
  };
  // while the owner signs in at Google, the state is read again until it changes or the listener's time is over
  useEffect(() => {
    if (!start) return;
    const until = Date.parse(start.listensUntil);
    let live = true;
    const before = s.signedInAt ?? null;
    const t = setInterval(() => {
      if (Number.isFinite(until) && Date.now() > until) { setStart(null); return; }
      publishApi.destinations().then((l) => { const y = l.find((d) => d.destination === 'youtube'); if (live && y && y.signedInAt && y.signedInAt !== before) { onState(y); setStart(null); setNote({ ok: true, text: px(lang, 'publish.connect.signInDone') }); } }).catch(() => undefined);
    }, 2000);
    return () => { live = false; clearInterval(t); };
  }, [start, lang, onState, s.signedInAt]);
  const href = start ? safeHref(start.authorizeUrl) : null;
  const signed = !!s.signedInAt;
  return (
    <section className="pf-pub-card" data-testid={TID.youtubeCard} aria-labelledby="pf-pub-yt-h">
      <h4 id="pf-pub-yt-h">{px(lang, 'publish.connect.youtube')} <span className="pf-pub-chip-state" data-state={s.state}>{px(lang, `publish.state.${s.state}` as PublishKey)}</span></h4>
      <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.connect.guide')}</p>
      <p dir="auto">{s.clientSet ? px(lang, 'publish.connect.clientSet') : px(lang, 'publish.connect.noClient')}{' · '}{signed ? px(lang, 'publish.connect.signedInAt', { at: when(lang, s.signedInAt) }) : px(lang, 'publish.connect.notSignedIn')}</p>
      {signed && s.signInExpiresEstimate && <p className="pf-pub-muted" data-testid="publish-connect-estimate" dir="auto">{px(lang, 'publish.connect.expiresEstimate', { at: when(lang, s.signInExpiresEstimate) })}</p>}
      <details className="pf-pub-details">
        <summary>{px(lang, 'publish.connect.termsTitle')}</summary>
        <TermRows lang={lang} ids={['youtube.testing_expiry', 'youtube.quota', 'youtube.api_terms_unread']} />
      </details>
      {owner ? (
        <form className="pf-pub-stack" onSubmit={(e: FormEvent) => { e.preventDefault(); if (cid.trim() && secret.trim()) void run(() => publishApi.setClient({ clientId: cid.trim(), clientSecret: secret.trim() }), px(lang, 'publish.connect.stored'), true); }}>
          <Field id="pf-pub-cid" label={px(lang, 'publish.connect.clientId')} value={cid} onChange={setCid} testId={TID.clientId} />
          <Field id="pf-pub-secret" label={px(lang, 'publish.connect.clientSecret')} value={secret} onChange={setSecret} type="password" testId={TID.clientSecret} />
          <div className="pf-pub-row">
            <Button type="submit" size="sm" variant="secondary" disabled={busy || !cid.trim() || !secret.trim()} data-testid={TID.saveClient}>{px(lang, 'publish.connect.saveClient')}</Button>
            {s.clientSet && <Button type="button" size="sm" variant="ghost" disabled={busy} data-testid={TID.forgetClient} onClick={() => void run(() => publishApi.deleteClient(), px(lang, 'publish.connect.removed'))}>{px(lang, 'publish.connect.forgetClient')}</Button>}
          </div>
          {s.clientSet && (
            <div className="pf-pub-row">
              <Button type="button" size="sm" variant="primary" disabled={busy} data-testid={TID.signIn} onClick={() => void signIn()}>{px(lang, 'publish.connect.signIn')}</Button>
              {signed && <Button type="button" size="sm" variant="ghost" disabled={busy} data-testid={TID.signOut} onClick={() => void run(() => publishApi.signOut(), px(lang, 'publish.connect.removed'))}>{px(lang, 'publish.connect.signOut')}</Button>}
            </div>
          )}
          {start && href && (
            <div className="pf-pub-signin" role="status">
              <span dir="auto">{px(lang, 'publish.connect.openBrowser', { until: when(lang, start.listensUntil) })}</span>
              <a href={href} target="_blank" rel="noopener noreferrer" dir="ltr" className="pf-pub-url" data-testid={TID.signInLink}>{px(lang, 'publish.connect.signInLink')}</a>
              <span className="pf-pub-muted" dir="auto">{px(lang, 'publish.connect.waitingSignIn')}</span>
            </div>
          )}
        </form>
      ) : <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.connect.stateOnly')}</p>}
      <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.connect.whatIsSent')}</p>
      <p role="status" className={note && !note.ok ? 'pf-pub-problem' : 'pf-pub-muted'} dir="auto">{note?.text}</p>
    </section>
  );
}

/** The folder card: the full path of an existing folder; any session that may edit sets it (guarded mode: the owner), the server says when it refuses. */
export function FolderCard({ lang, s, onSettings }: { lang: Lang; s: PublishSettings; onSettings: (s: PublishSettings, d?: DestinationState) => void }): ReactElement {
  const [path, setPath] = useState(s.folder ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  useEffect(() => { setPath(s.folder ?? ''); }, [s.folder]);
  const run = async (folder: string | null, done: string) => {
    setBusy(true); setNote(null);
    try { onSettings(await publishApi.setFolder(folder)); setNote({ ok: true, text: done }); } catch (e) { setNote({ ok: false, text: sayFailure(lang, e) }); } finally { setBusy(false); }
  };
  return (
    <section className="pf-pub-card" data-testid={TID.folderCard} aria-labelledby="pf-pub-folder-h">
      <h4 id="pf-pub-folder-h">{px(lang, 'publish.connect.folder')}</h4>
      <p dir="auto">{s.folder ? px(lang, 'publish.connect.folderSet', { path: '\u0000' }).split('\u0000').flatMap((x, i) => (i === 0 ? [x] : [<bdi key="p" dir="ltr" className="pf-pub-path">{s.folder}</bdi>, x])) : px(lang, 'publish.connect.folderNone')}</p>
      <p className="pf-pub-muted" dir="auto">{px(lang, 'publish.connect.folderHint')}</p>
      <form className="pf-pub-stack" onSubmit={(e: FormEvent) => { e.preventDefault(); if (path.trim()) void run(path.trim(), px(lang, 'publish.connect.stored')); }}>
        <Field id="pf-pub-folder" label={px(lang, 'publish.connect.folderPath')} value={path} onChange={setPath} testId={TID.folderInput} />
        <div className="pf-pub-row">
          <Button type="submit" size="sm" variant="secondary" disabled={busy || !path.trim()} data-testid={TID.folderSave}>{px(lang, 'publish.connect.saveFolder')}</Button>
          {s.folder && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(null, px(lang, 'publish.connect.removed'))}>{px(lang, 'publish.connect.forgetFolder')}</Button>}
        </div>
      </form>
      <p role="status" className={note && !note.ok ? 'pf-pub-problem' : 'pf-pub-muted'} dir="auto">{note?.text}</p>
    </section>
  );
}

export function PublishConnections(): ReactElement {
  const { state } = useEditorState();
  const lang = state.lang;
  const owner = isOwnerActor(state.actor);
  const [list, setList] = useState<DestinationState[] | null>(null);
  const [settings, setSettings] = useState<PublishSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([publishApi.destinations(), publishApi.settings()]).then(([l, s]) => { if (live) { setList(l); setSettings(s); setProblem(null); } })
      .catch((e) => { if (live) setProblem(notBuilt(e) ? px(lang, 'publish.connect.notBuilt') : sayFailure(lang, e)); });
    return () => { live = false; };
  }, [lang]);
  const youtube = list?.find((d) => d.destination === 'youtube');
  const onYoutube = useCallback((s: DestinationState) => setList((l) => (l ? l.map((d) => (d.destination === 'youtube' ? s : d)) : l)), []);
  const onFolder = useCallback((s: PublishSettings) => { setSettings(s); publishApi.destinations().then(setList).catch(() => undefined); }, []);
  return (
    <section className="pf-pub-conn" data-testid={TID.connections} aria-labelledby="pf-pub-conn-h">
      <h3 className="pf-set-h" id="pf-pub-conn-h">{px(lang, 'publish.connect.title')}</h3>
      {problem && <p className="pf-pub-problem" role="alert" dir="auto" data-testid="publish-connect-problem">{problem}</p>}
      {!list && !problem && <p className="pf-pub-muted" role="status">{px(lang, 'publish.connect.loading')}</p>}
      {youtube && <YoutubeCard lang={lang} owner={owner} s={youtube} onState={onYoutube} />}
      {settings && <FolderCard lang={lang} s={settings} onSettings={onFolder} />}
    </section>
  );
}
