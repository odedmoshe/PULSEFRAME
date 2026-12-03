/**
 * «שליחת הקובץ לטלפון» — the dialog of «לטלפון ב־QR» (was «הורדה לטלפון») (wave 8 pickup; ADR-0035; pickup-verify.md C1, C8, C10 and the lead's
 * close-while-waiting decision). Mounted once in App.tsx (<PhonePickupHost />); opened by PickupButton on a finished export.
 * Content in order: the file line; three steps; «להשתמש רק ברשת הביתית שלכם…» directly above «הצגת קוד»; the address picker;
 * then the QR on a white plate with the address to type under it, the countdown (not a live region), the status line
 * (role=status: waiting / sending with bytes / sent / expired …), the device line; «ביטול הקוד», «קוד חדש», «סגירה»; the
 * not-encrypted sentence, the disclosure and «לא נוסה עדיין על טלפון אמיתי». Closing while the link still waits cancels it.
 * PhonePickupBody renders from props only (no fetch), so it is tested without a browser.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { PickupLinkView, PickupOwnerView } from '@pulseframe/core';
import { translateRefusal, type Lang } from '@pulseframe/i18n';
import { api, ApiFailure, pickupApi } from '../../api.ts';
import { Button, Dialog } from '../../ds/index.ts';
import { encodeQr, qrSvgPath } from '../../qr.ts';
import { formatFileSize } from '../exportSheet.logic.ts';
import { useEditorState } from '../store.ts';
import { closeCancels, controlsFor, linkOfJob, pickupClock, problemOf } from './pickup.logic.ts';
import { pickupStatusWord, pickupT } from './pickup.strings.ts';
import { PICKUP_TESTIDS as ID } from './pickup.testids.ts';
import { PICKUP_UI_BUILT } from './PickupButton.tsx';
import '../phoneDrop.css';
import './pickup.css';

export interface PickupFileFacts { format: string; bytes: number | null; seconds: number | null }
export interface PickupProblem { key: string; port?: number; message?: string }
export interface PhonePickupBodyProps {
  lang: Lang;
  file: PickupFileFacts | null;
  addresses: PickupOwnerView['addresses'] | null;
  view: PickupLinkView | null;
  problem: PickupProblem | null;
  busy: boolean;
  now: number;
  onStart(address: string): void;
  onCancel(pickupId: string): void;
  onClose(): void;
}

function Qr({ url, label, failed }: { url: string; label: string; failed: string }): ReactElement {
  let p: { d: string; viewBox: string } | null = null;
  try { p = qrSvgPath(encodeQr(url)); } catch { p = null; }
  if (!p) return <p className="pf-pd-note" data-testid={ID.problem}>{failed}</p>;
  return (
    <div className="pf-pd-qr" data-testid={ID.qr}>
      <svg role="img" aria-label={label} viewBox={p.viewBox} shapeRendering="crispEdges" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" fill="#ffffff" />
        <path d={p.d} fill="#000000" />
      </svg>
    </div>
  );
}

const timeOf = (iso: string, lang: Lang) => new Date(iso).toLocaleTimeString(lang === 'he' ? 'he-IL' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

export function PhonePickupBody(props: PhonePickupBodyProps): ReactElement {
  const { lang, file, addresses, view, problem, now } = props;
  const t = pickupT(lang);
  const selectId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const preferred = addresses?.find((a) => a.preferred) ?? addresses?.[0] ?? null;
  const address = chosen ?? (view && view.address ? view.address : null) ?? preferred?.address ?? null;
  const c = controlsFor(view);
  const waiting = view?.state === 'waiting';
  const remaining = view ? Date.parse(view.claimUntil) - now : 0;
  const noNetwork = !view && addresses !== null && addresses.length === 0;
  const shown: PickupProblem | null = problem ?? (noNetwork ? { key: 'no_private_network' } : null);
  const problemText = shown ? (shown.key === 'other' ? (shown.message ?? '') : t(`problem.${shown.key}`, { port: shown.port ?? '' })) : '';
  const sent = view?.device?.bytesSent ?? 0;
  const size = view?.fileBytes ?? file?.bytes ?? 0;
  return (
    <div className="pf-pd" dir={lang === 'he' ? 'rtl' : 'ltr'}>
      {file && (
        <p className="pf-pd-note" data-testid={ID.file}>
          {t('file', { format: file.format, size: file.bytes === null ? '—' : formatFileSize(file.bytes), length: file.seconds === null ? '—' : pickupClock(file.seconds * 1000) })}
        </p>
      )}
      <ol className="pf-pd-steps"><li>{t('step1')}</li><li>{t('step2')}</li><li>{t('step3')}</li></ol>

      {shown && (
        <div className="pf-pd-problem" role="alert" data-testid={ID.problem}>
          <p>{problemText}</p>
          {shown.key === 'pickup_listen_failed' && address && <Button size="sm" variant="secondary" onClick={() => props.onStart(address)}>{t('retry')}</Button>}
        </div>
      )}

      {c.start && addresses === null && !shown && <p className="pf-pd-note">{t('loadingAddresses')}</p>}
      {c.start && addresses !== null && addresses.length > 0 && (
        <div className="pf-pd-start">
          <p className="pf-pd-note" data-testid={ID.homeOnly}>{t('homeOnly')}</p>
          <label htmlFor={selectId}>{t('chooseAddress')}</label>
          <select id={selectId} data-testid={ID.address} dir="ltr" value={address ?? ''} onChange={(e) => setChosen(e.target.value)}>
            {addresses.map((a) => <option key={a.address} value={a.address}>{a.interfaceName ? `${a.address} (${a.interfaceName})` : a.address}</option>)}
          </select>
          <Button variant="primary" data-testid={ID.start} busy={props.busy} disabled={!address || props.busy} onClick={() => address && props.onStart(address)}>{t('start')}</Button>
        </div>
      )}

      {view && (
        <>
          {c.qr && view.url && (
            <div className="pf-pd-code">
              <Qr url={view.url} label={t('qrLabel')} failed={t('qrFailed')} />
              <p className="pf-pd-note">{t('typeUrl')}</p>
              <p className="pf-pd-typed"><bdi dir="ltr" className="pf-pk-url">{view.url}</bdi></p>
            </div>
          )}
          <div className="pf-pd-statusline">
            <span role="status" data-testid={ID.status}>{pickupStatusWord(lang, view)}{view.state === 'sending' && size > 0 ? ` · ${t('progress', { sent: formatFileSize(Math.min(sent, size)), size: formatFileSize(size) })}` : ''}</span>
            {waiting && <span className="pf-pd-count" data-testid={ID.countdown}> · {t('validFor', { time: pickupClock(remaining) })}</span>}
          </div>
          <div className="pf-sr" role="status" aria-live="polite">{waiting && remaining > 0 && remaining <= 60_000 ? t('oneMinute') : ''}</div>
          {view.device && (
            <p className="pf-pd-note" data-testid={ID.device}>
              {view.device.sentInFullAt ? t('sentAt', { time: timeOf(view.device.sentInFullAt, lang) }) : <>{t('receivedOn', { ip: '' }).replace(/\s*$/, ' ')}<bdi dir="ltr">{view.device.ip}</bdi></>}
            </p>
          )}
          {view.device?.sentInFullAt && <p className="pf-pd-note">{t('sentMeans')}</p>}
          {waiting && <div className="pf-pd-hints" data-testid={ID.hint}><p>{t('hintWindows')}</p><p>{t('hintVpn')}</p></div>}
        </>
      )}

      <div className="pf-pd-actions">
        {c.cancel && view && <Button variant="secondary" data-testid={ID.cancel} onClick={() => props.onCancel(view.pickupId)}>{t('cancel')}</Button>}
        {c.renew && view && address && <Button variant="ghost" data-testid={ID.renew} busy={props.busy} disabled={props.busy} onClick={() => props.onStart(address)}>{t('renew')}</Button>}
        <Button variant={view?.state === 'closed' ? 'primary' : 'ghost'} data-testid={ID.close} aria-describedby={waiting ? `${selectId}-cw` : undefined} onClick={props.onClose}>{t('close')}</Button>
        {waiting && <span id={`${selectId}-cw`} className="pf-pd-note">{t('closeWaiting')}</span>}
      </div>

      <p className="pf-pd-note" data-testid={ID.notEncrypted}>{t('notEncrypted')}</p>
      <details className="pf-pd-disclosure" data-testid={ID.disclosure}>
        <summary><ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" /> {t('disclosureTitle')}</summary>
        <p>{t('disclosureBody')}</p>
      </details>
      <p className="pf-pd-note" data-testid={ID.notTried}>{t('notTried')}</p>
    </div>
  );
}

const FORMAT: Record<string, string> = { 'video/mp4': 'MP4', 'video/webm': 'WEBM', 'image/gif': 'GIF', 'audio/wav': 'WAV', 'image/png': 'PNG', 'image/jpeg': 'JPG' };

/** The host: fed from the editor store (pickupFor, pickups) and the owner routes; a clock ticked once a second while it is open. */
export function PhonePickupHost(): ReactElement | null {
  const { editor, state } = useEditorState();
  const jobId = state.pickupFor;
  const projectId = state.doc?.id ?? null;
  const [addresses, setAddresses] = useState<PickupOwnerView['addresses'] | null>(null);
  const [file, setFile] = useState<PickupFileFacts | null>(null);
  const [problem, setProblem] = useState<PickupProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const asked = useRef<string | null>(null);
  const lang = state.lang;
  useEffect(() => {
    if (!jobId || !projectId) { asked.current = null; return; }
    if (asked.current === jobId) return;
    asked.current = jobId;
    setAddresses(null); setProblem(null); setFile(null);
    void api.job(jobId).then((j) => {
      const o = j.output ?? {};
      const f = o.manifest?.output;
      setFile({ format: FORMAT[o.mimeType] ?? String(o.mimeType ?? '').split('/')[1]?.toUpperCase() ?? '', bytes: typeof o.bytes === 'number' ? o.bytes : null, seconds: f && f.frameRate ? Math.floor((f.frames * f.frameRate.den) / f.frameRate.num) : null });
    }, () => setFile(null));
    void pickupApi.list(projectId).then((r) => { setAddresses(r.addresses); for (const p of r.pickups) editor.setPickup(p); },
      (e: unknown) => { setAddresses([]); if (e instanceof ApiFailure) setProblem({ ...problemOf(e.code, e.details), message: translateRefusal(lang, e.message) ?? e.message }); });
  }, [jobId, projectId, editor, lang]);
  useEffect(() => {
    if (!jobId) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [jobId]);
  if (!PICKUP_UI_BUILT || !jobId || !projectId || state.actor !== 'user:local') return null;
  const view = linkOfJob(state.pickups, jobId);
  const t = pickupT(lang);
  const start = (address: string) => {
    setBusy(true); setProblem(null);
    pickupApi.open(projectId, { jobId, address }).then((r) => editor.setPickup(r.pickup), (e: unknown) => {
      if (e instanceof ApiFailure) setProblem({ ...problemOf(e.code, e.details), message: translateRefusal(lang, e.message) ?? e.message });
    }).finally(() => setBusy(false));
  };
  const cancel = (pickupId: string) => { void pickupApi.close(projectId, pickupId).then((r) => editor.setPickup(r.pickup), () => undefined); };
  const close = () => {
    if (view && closeCancels(view)) cancel(view.pickupId);
    editor.closePickup();
  };
  return (
    <Dialog open onClose={close} title={t('title')} size="md" closeLabel={t('close')} testId={ID.dialog}>
      <PhonePickupBody lang={lang} file={file} addresses={addresses} view={view} problem={problem} busy={busy} now={now} onStart={start} onCancel={cancel} onClose={close} />
    </Dialog>
  );
}
