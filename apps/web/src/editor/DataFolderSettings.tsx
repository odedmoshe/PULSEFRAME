/**
 * «תיקיית הנתונים» in Settings › storage (whole-system audit 2026-12-02, follow-up round, P2): the folder's path as the server knows
 * it, free space on its drive, the size of temp files and of finished exports, a warning in words when the drive is not a local
 * NTFS/ext-type file system (as far as the server can tell; server dataFolder.ts says how), and a clean of leftover temp files and of
 * exports older than a chosen age. What will be removed and how much is shown before the button; what was freed after. The owner's
 * own window: another credential's tab shows nothing here.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { api, type DataFolderReport } from '../api.ts';
import { Button } from '../ds/index.ts';
import { formatSize } from './backupSettings.strings.ts';
import { DATA_FOLDER_AGES, DATA_FOLDER_STRINGS } from './dataFolder.strings.ts';
import { describeError } from './ProjectsDialog.tsx';
import { useEditorState } from './store.ts';

const N = ({ children }: { children: string }) => <bdi dir="ltr">{children}</bdi>;

export function DataFolderView({ lang, r, age, onAge, tmp, onTmp, exports, onExports, busy, done, onClean }: {
  lang: 'he' | 'en'; r: DataFolderReport; age: number; onAge: (d: number) => void; tmp: boolean; onTmp: (v: boolean) => void; exports: boolean; onExports: (v: boolean) => void;
  busy: boolean; done: string | null; onClean: () => void;
}): ReactElement {
  const S = DATA_FOLDER_STRINGS[lang];
  const count = (tmp ? r.plan.tmp.names.length : 0) + (exports ? r.plan.exports.names.length : 0);
  const bytes = (tmp ? r.plan.tmp.bytes : 0) + (exports ? r.plan.exports.bytes : 0);
  return (
    <section className="pf-bk-settings" data-testid="data-folder" aria-labelledby="pf-df-h">
      <h3 id="pf-df-h" className="pf-set-h">{S.title}</h3>
      <div className="pf-set-row"><span>{S.path}</span><code dir="ltr" data-testid="data-folder-path">{r.path}</code></div>
      <div className="pf-set-row"><span>{S.free}</span><N>{r.freeBytes === null ? S.unknownFree : formatSize(r.freeBytes)}</N></div>
      <p className="pf-set-note" data-testid="data-folder-fs">{r.volume.fileSystem ? S.fsKind(r.volume.fileSystem) : S.fsUnknown}</p>
      {r.volume.verdict === 'warn' && r.volume.reason && <p className="pf-set-note danger" role="alert" data-testid="data-folder-warning">{S.warn[r.volume.reason]}</p>}
      <div className="pf-set-row"><span>{S.tmp}</span><N>{formatSize(r.tmp.bytes)}</N></div>
      <div className="pf-set-row"><span>{S.exports}</span><span><N>{formatSize(r.exports.bytes)}</N> · {S.files(r.exports.files)}</span></div>
      <label className="check"><input type="checkbox" checked={tmp} onChange={(e) => onTmp(e.target.checked)} data-testid="data-folder-tmp" /> {S.cleanTmp}</label>
      <label className="check"><input type="checkbox" checked={exports} onChange={(e) => onExports(e.target.checked)} data-testid="data-folder-exports" /> {S.cleanExports}</label>
      <label className="pf-lib-field" htmlFor="pf-df-age"><span>{S.olderThan}</span>
        <select id="pf-df-age" value={age} disabled={!exports} onChange={(e) => onAge(Number(e.target.value))} data-testid="data-folder-age">
          {DATA_FOLDER_AGES.map((d) => <option key={d} value={d}>{S.days(d)}</option>)}
        </select></label>
      <p data-testid="data-folder-plan">{S.plan(count, bytes)}</p>
      <p className="pf-set-note">{S.planNote}</p>
      <Button size="sm" variant="secondary" data-testid="data-folder-clean" disabled={count === 0 || busy} onClick={onClean}>{busy ? S.cleaning : S.clean}</Button>
      {done && <p role="status" data-testid="data-folder-done">{done}</p>}
    </section>
  );
}

export function DataFolderSettings(): ReactElement | null {
  const { state } = useEditorState();
  const lang = state.lang;
  const [r, setR] = useState<DataFolderReport | null>(null);
  const [age, setAge] = useState(30);
  const [tmp, setTmp] = useState(true);
  const [exports, setExports] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback((d: number) => { api.dataFolder(d).then(setR, () => setR(null)); }, []);
  useEffect(() => { load(age); }, [load, age]);
  if (!r) return null; // not the owner's window, or the server does not answer
  const clean = () => {
    setBusy(true);
    setDone(null);
    api.cleanDataFolder({ olderThanDays: age, tmp, exports })
      .then((x) => setDone(DATA_FOLDER_STRINGS[lang].done(x.freedBytes, x.freeBytes)), (e) => setDone(describeError(e)))
      .finally(() => { setBusy(false); load(age); });
  };
  return <DataFolderView lang={lang} r={r} age={age} onAge={setAge} tmp={tmp} onTmp={setTmp} exports={exports} onExports={setExports} busy={busy} done={done} onClean={clean} />;
}
