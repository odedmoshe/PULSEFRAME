/**
 * «גיבוי» in Settings: the backup folder (another drive is best), the schedule (off / daily / weekly), how many backups are kept,
 * the last good backup's time and size, the last failure in words, and «גיבוי עכשיו». A failed backup is a visible warning here,
 * never silent, and never blocks editing. The server (backup.ts) runs it; this block only shows and sets.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { api, type BackupStatus } from '../api.ts';
import { Button, Seg } from '../ds/index.ts';
import { BACKUP_STRINGS, backupFailureText, formatSize } from './backupSettings.strings.ts';
import { useEditorState } from './store.ts';

const when = (ms: number, lang: 'he' | 'en') => <bdi dir="ltr">{new Date(ms).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB')}</bdi>;

/** The presentational part (also rendered by the test): what the owner reads for a given status. */
export function BackupSettingsView({ lang, st, folder, onFolder, keep, onKeep, busy, note, onSave, onSchedule, onNow }: {
  lang: 'he' | 'en'; st: BackupStatus; folder: string; onFolder: (v: string) => void; keep: string; onKeep: (v: string) => void; busy: boolean; note: string | null;
  onSave: () => void; onSchedule: (s: 'off' | 'daily' | 'weekly') => void; onNow: () => void;
}): ReactElement {
  const S = BACKUP_STRINGS[lang];
  const failed = st.lastOk === false;
  return (
    <section className="pf-bk-settings" data-testid="backup-settings" aria-labelledby="pf-bk-settings-h">
      <h3 id="pf-bk-settings-h" className="pf-set-h">{S.title}</h3>
      <label className="pf-lib-field" htmlFor="pf-bk-folder"><span>{S.folder}</span>
        <input type="text" id="pf-bk-folder" data-testid="backup-folder" dir="ltr" value={folder} onChange={(e) => onFolder(e.target.value)} autoComplete="off" spellCheck={false} aria-describedby="pf-bk-folder-hint" /></label>
      <p id="pf-bk-folder-hint" className="pf-set-note">{!st.dir ? S.folderNone : st.dirSource === 'env' ? S.folderFromEnv : S.folderHint}</p>
      <div className="pf-set-row"><span>{S.schedule}{st.schedule === 'custom' && <small className="pf-set-note">{S.custom}</small>}</span>
        <Seg size="sm" label={S.schedule} value={st.schedule === 'custom' ? ('' as never) : st.schedule} semantics="pressed"
          onChange={(k) => { if (!busy) onSchedule(k); }}
          options={(['off', 'daily', 'weekly'] as const).map((k) => ({ value: k, label: S[k], testId: `backup-schedule-${k}` }))} /></div>
      <label className="pf-lib-field" htmlFor="pf-bk-keep"><span>{S.keep}</span>
        <input id="pf-bk-keep" data-testid="backup-keep" type="number" dir="ltr" min={1} max={365} step={1} value={keep} onChange={(e) => onKeep(e.target.value)} /></label>
      <p className="pf-set-note">{S.keepNote}</p>
      <div className="row"><Button size="sm" variant="primary" data-testid="backup-save" busy={busy} onClick={onSave}>{S.save}</Button>{note && <span role="status" className="pf-set-note">{note}</span>}</div>
      <dl className="sound-result">
        <dt>{S.lastOk}</dt><dd data-testid="backup-settings-last">{st.lastOkAt ? <>{when(st.lastOkAt, lang)}{st.lastBytes ? <> · {S.size}: <bdi dir="ltr">{formatSize(st.lastBytes)}</bdi></> : null}</> : S.never}</dd>
        {st.nextAt && <><dt>{S.next}</dt><dd>{when(st.nextAt, lang)}</dd></>}
      </dl>
      {failed && <p className="muted danger" role="alert" dir="auto" data-testid="backup-settings-failed">{backupFailureText(lang, st.lastErrorCode)}</p>}
      {st.waiting && <p className="muted" role="status" data-testid="backup-settings-waiting">{S.waiting}</p>}
      <div className="row"><Button size="sm" variant="secondary" data-testid="backup-settings-now" busy={busy || st.running} disabledReason={st.dir ? undefined : S.folderNone} onClick={onNow}>{st.running ? S.running : S.now}</Button></div>
    </section>
  );
}

export function BackupSettings(): ReactElement | null {
  const { state } = useEditorState();
  const lang = state.lang;
  const [st, setSt] = useState<BackupStatus | null>(null);
  const [folder, setFolder] = useState('');
  const [keep, setKeep] = useState('7');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const refresh = useCallback(async (adopt: boolean) => {
    try { const s = await api.backup(); setSt(s); if (adopt) { setFolder(s.dir ?? ''); setKeep(String(s.keep)); } } catch { /* the block stays hidden until the server answers */ }
  }, []);
  useEffect(() => { void refresh(true); }, [refresh]);
  // a run in progress or waiting for an export: look again every few seconds until it is done
  useEffect(() => {
    if (!st || !(st.running || st.waiting)) return;
    const id = setInterval(() => void refresh(false), 3000);
    return () => clearInterval(id);
  }, [st?.running, st?.waiting, refresh]);
  if (!st) return null;
  const act = async (f: () => Promise<BackupStatus>, saved: boolean) => {
    setBusy(true); setNote(null); setFail(null);
    try { setSt(await f()); if (saved) setNote(BACKUP_STRINGS[lang].saved); } catch { await refresh(false); setFail(backupFailureText(lang, null)); } finally { setBusy(false); }
  };
  const save = () => void act(() => api.setBackupSettings({ dir: folder.trim() || null, keep: Math.min(365, Math.max(1, Math.floor(Number(keep)) || 7)) }), true);
  return (
    <>
      <BackupSettingsView lang={lang} st={st} folder={folder} onFolder={setFolder} keep={keep} onKeep={setKeep} busy={busy} note={note}
        onSave={save} onSchedule={(s) => void act(() => api.setBackupSettings({ schedule: s }), true)} onNow={() => void act(() => api.backupNow(), false)} />
      {fail && <p className="muted danger" role="alert">{fail}</p>}
    </>
  );
}
