/**
 * The top bar (docs/design/UX_REDESIGN.md §4.2): one row with fixed slots that never wraps.
 * From the start edge: logo, the project name (opens the projects dialog) over the save line, the mode bar, the command bar
 * (opens the palette), presence (the owner and the agent, whose menu holds "pause"), language, the export
 * state and the primary Export button. Export always opens the export sheet (ExportSheet.tsx, owner decision); its progress
 * is a ring chip here, a button that reopens the sheet, never a text run in the bar. Cancel, retry, the finished file and the
 * flash check live in the sheet; the flash check also stays in the status bar (StatusBar.tsx). The format switch and the
 * safe-area guide live at the end of the transport (StageHeader.tsx StageTools); undo and redo, with their words, at the start of
 * the timeline's toolbar (TimelineToolbar.tsx; same test ids, same keys). Styles: ds/chrome.css (everything under .pf-ds).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { focusIn } from '../ds/focus.ts';
import { Bot, Check, ChevronDown, CircleAlert, CloudOff, Pencil, Search, TriangleAlert, User } from 'lucide-react';
import { api } from '../api.ts';
import { LOGO_SVG } from '@pulseframe/brand';
import type { Key } from '@pulseframe/i18n';
import { ModeBar, Ring, Tooltip, type SegOption } from '../ds/index.ts';
import { chordLabel } from './commands.ts';
import { filmClock } from './filmLength.ts';
import { CHROME_STRINGS } from './chrome.strings.ts';
import { onMenuKeyDown } from './menuKeys.ts';
import { InlineRename } from './InlineRename.tsx';
import { openExportSheet, useExportSheet } from './ExportSheet.tsx';
import { describeExport, isActiveJob, jobFraction, overallFraction } from './exportSheet.logic.ts';
import { ProjectsDialog } from './ProjectsDialog.tsx';
import { GROWING_BUILT } from '@pulseframe/core';
import { GROWING_UI_BUILT } from './growing/GrowingDialog.tsx';
import { chosenPictures, enoughPictures } from './growing/growing.link.ts';
import { growingStrings } from './growing/growing.strings.ts';
import { GROWING_TESTIDS as GROWING_ID } from './growing/growing.testids.ts';
import { InterchangeMenuItems } from './interchange/InterchangeMenuItems.tsx';
import { InterchangeHost } from './interchange/InterchangeHost.tsx';
import { IconExport } from './icons.tsx';
import { WORKSPACES, useEditorState, type Workspace } from './store.ts';
import { CraftHost } from './craft/CraftHost.tsx';
import { TeachHost } from './teach/TeachHost.tsx';
import '../ds/chrome.css';
import { focusNow } from '../ds/focus.ts';

const MODES: Workspace[] = ['pro', 'color', 'sound', 'captions', 'deliver', 'shorts', 'perform'];
const TINT: Record<string, string> = { pro: 'var(--pf-m-edit)', color: 'var(--pf-m-look)', sound: 'var(--pf-m-sound)', captions: 'var(--pf-m-captions)', deliver: 'var(--pf-m-deliver)', shorts: 'var(--pf-m-look)', perform: 'var(--pf-m-perform)' };
const MODE_ICON: Record<string, string> = {
  pro: 'M4 6.5 12 12M4 17.5 12 12m0 0 8-7M12 12l8 7M5.5 5.5a2 2 0 1 0 0 .01M5.5 18.5a2 2 0 1 0 0 .01',
  color: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18',
  sound: 'M5 9v6M9 6v12M13 4v16M17 8v8M21 10.5v3',
  captions: 'M4 6h16v12H4zM8 11h3M13 11h3M8 14.5h8',
  deliver: 'M12 4v11m0 0-4-4m4 4 4-4M5 19h14',
  shorts: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM10 18h4',
  // perform (ADR-0025): four pads
  perform: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
};
const ModeGlyph = ({ id }: { id: string }) => (
  <svg className="pf-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={MODE_ICON[id]} /></svg>
);

const isTyping = (el: EventTarget | null) => { const e = el as HTMLElement | null; return !!e && (e.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName)); };

export function Header() {
  const { editor, state, t } = useEditorState();
  const { doc, save, revision, exportJob: job, lang } = state;
  const S = CHROME_STRINGS[lang];
  const exporting = !!job && ['queued', 'running', 'cancel-requested'].includes(job.status);
  const [projectsOpen, setProjectsOpen] = useState(false);

  // Shift+1…7 switch modes (§5; Shift+7 is perform, ADR-0025). Not while typing, not behind a dialog, and not while a take is recorded.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('[aria-modal="true"]')) return;
      // while a take is recorded only the pads, Space and Escape act: leaving perform would drop the take silently
      if (editor.getState().performRecording) return;
      const m = /^Digit([1-7])$/.exec(e.code);
      if (m) { e.preventDefault(); editor.setWorkspace(MODES[Number(m[1]) - 1]!); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [editor]);

  const modeOptions: SegOption<Workspace>[] = MODES.map((m, i) => ({
    value: m, label: S.modes[m as keyof typeof S.modes], ariaLabel: `${S.modes[m as keyof typeof S.modes]} (Shift+${i + 1})`, icon: <ModeGlyph id={m} />, tint: TINT[m], testId: `workspace-${m}`,
  }));
  const shownMode: Workspace = MODES.includes(state.workspace) ? state.workspace : 'pro';

  const clock = filmClock(doc);
  const saveWord = save === 'save.offline' ? S.offline : save === 'save.conflict' ? S.conflict : save === 'save.saving' ? S.saving : S.saved;
  const saveTone = save === 'save.conflict' ? 'warn' : save === 'save.offline' ? 'quiet' : '';
  const SaveIcon = save === 'save.offline' ? CloudOff : save === 'save.conflict' ? CircleAlert : Check;

  return (
    <header className="pf-ds pf-top" data-testid="top-bar">
      <span className="pf-top-logo" role="img" aria-label={S.logo} dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />

      <FileMenu onOpenProjects={() => setProjectsOpen(true)} />

      <div className="pf-top-id">
        <div className="pf-top-nameRow">
          <Tooltip label={S.projectMenu}>
            <button type="button" className="pf-top-name" onClick={() => setProjectsOpen(true)} data-testid="projects-open" aria-haspopup="dialog" aria-label={`${S.projectMenu}: ${doc?.name ?? ''}`.trim()}>
              <span className="pf-top-nameText" dir="auto" data-testid="project-name">{doc?.name ?? t('app.loading')}</span>
              <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
          {doc && <InlineRename value={doc.name} label={t('project.rename')} testid="project-rename" className="pf-top-rename" onCommit={(name) => void editor.commit([{ op: 'rename_project', args: { name } }], 'Rename project')} />}
        </div>
        <span className={`pf-top-save ${saveTone}`} role="status" data-testid="save-state">
          <SaveIcon size={12} strokeWidth={2} aria-hidden="true" />
          <span className="pf-top-saveWord">{saveWord}</span>
          {/* the frame size and the length are at the end of the transport (Transport.tsx) and in the status bar; here, only the word */}
          {doc && save === 'save.saved' && <span className="pf-sr">{doc.settings.width}×{doc.settings.height} · {clock}</span>}
          {/* the revision number only for tools and tests: hidden from sight and from assistive technology (it is not owner language) */}
          <span className="pf-top-rev" data-testid="revision" aria-hidden="true"><bdi>{revision}</bdi></span>
        </span>
      </div>

      <ModeMenu options={modeOptions} value={shownMode} />

      <button type="button" className="pf-top-cmd" onClick={() => editor.set({ paletteOpen: true })} data-testid="open-palette" aria-haspopup="dialog" aria-label={S.cmdOpen}>
        <span className="pf-top-cmdInner">
          <kbd className="pf-top-cmdKeys" dir="ltr"><span>{chordLabel('Mod+KeyK').split('+')[0]}</span><span>K</span></kbd>
          <span className="pf-top-cmdText">{S.cmdShort}</span>
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
      </button>

      <div className="pf-top-end">
        <Presence />
        <Tooltip label={S.language}>
          <button type="button" className="pf-top-lang" onClick={() => editor.setLang(lang === 'he' ? 'en' : 'he')} aria-label={t('lang.label')} data-testid="lang-toggle">{t('lang.toggle')}</button>
        </Tooltip>

        <ExportState />
        <button type="button" className="pf-btn pf-btn-primary pf-btn-md pf-top-export" aria-haspopup="dialog" disabled={!doc || editor.player?.frameCount === 0} onClick={() => openExportSheet({ viewed: state.viewVariantId ?? null })} data-testid="export">
          <IconExport />
          <span className="pf-btn-label">{exporting ? t('export.running') : t('export')}</span>
        </button>
      </div>
      {projectsOpen && <ProjectsDialog onClose={() => { /* return focus to the button that opened the dialog: first, in this task, then close */ focusNow(document.querySelector<HTMLElement>('[data-testid=projects-open]')); setProjectsOpen(false); }} />}
      {/* editing craft (wave 7): the open craft surface — time field, paste dialog, find panel, versions, save field (W3) */}
      <CraftHost />
      {/* «למדו אותי פעם אחת» (wave 8 teach): the dialog «החילו גם על…» while it is open (teach/TeachHost.tsx; nothing until W3) */}
      <TeachHost />
      {/* «ייצוא/ייבוא ציר זמן» (wave 8 interchange): the two dialogs (interchange/InterchangeHost.tsx; nothing until W3) */}
      <InterchangeHost />
    </header>
  );
}

/**
 * «קובץ»: the project's own menu, beside the name. New project (created through the same call as the projects dialog, then opened),
 * the projects dialog, rename (the name's own field), export (the export sheet); saving is automatic, said in one line. Duplicate: one server call (the document and its asset
 * records under a new name «<name> — עותק», the media files shared), then the copy is opened.
 */
function FileMenu({ onOpenProjects }: { onOpenProjects: () => void }) {
  const { editor, state } = useEditorState();
  const S = CHROME_STRINGS[state.lang];
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  // the first item takes the focus in the commit that shows the menu
  useLayoutEffect(() => { if (open) focusIn(root.current, '[role=menuitem]:not(:disabled)'); }, [open]);
  const doc = state.doc;
  const close = () => setOpen(false);
  const create = async () => {
    close(); setErr(null);
    try { const r = await api.createProject(S.fileNewName); location.assign(`/?project=${encodeURIComponent(r.project.id)}`); } catch { setErr(S.fileFailed); setOpen(true); }
  };
  const duplicate = async () => {
    if (!doc) return;
    close(); setErr(null);
    try { const r = await api.duplicateProject(doc.id); location.assign(`/?project=${encodeURIComponent(r.project.id)}`); } catch { setErr(S.fileFailed); setOpen(true); }
  };
  return (
    <div className="pf-top-file" ref={root}>
      <button ref={btn} type="button" className="pf-top-fileBtn" data-testid="file-menu" aria-haspopup="menu" aria-expanded={open} aria-controls="pf-top-file-menu" onClick={() => setOpen((o) => !o)}>
        <span>{S.fileMenu}</span><ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <div id="pf-top-file-menu" className="pf-top-filePanel" role="menu" aria-label={S.fileMenu} data-testid="file-menu-panel" hidden={!open}
        onKeyDown={(e) => { if (e.key === 'Tab') close(); else onMenuKeyDown(e); }}>
        <button type="button" role="menuitem" className="pf-top-fileItem" data-testid="file-new" onClick={() => void create()}>{S.fileNew}</button>
        <button type="button" role="menuitem" className="pf-top-fileItem" data-testid="file-open" onClick={() => { close(); onOpenProjects(); }}>{S.fileOpen}</button>
        <button type="button" role="menuitem" className="pf-top-fileItem" data-testid="file-duplicate" title={S.fileDuplicateWhy} disabled={!doc} onClick={() => void duplicate()}>{S.fileDuplicate}</button>
        <button type="button" role="menuitem" className="pf-top-fileItem" data-testid="file-rename" disabled={!doc} onClick={() => { close(); document.querySelector<HTMLElement>('[data-testid=project-rename]')?.click(); }}>{S.fileRename}</button>
        <button type="button" role="menuitem" className="pf-top-fileItem" data-testid="file-export" disabled={!doc || editor.player?.frameCount === 0} onClick={() => { close(); openExportSheet({ viewed: state.viewVariantId ?? null }); }}>{S.fileExport}</button>
        {GROWING_BUILT && GROWING_UI_BUILT && editor.isOwner && <button type="button" role="menuitem" className="pf-top-fileItem" data-testid={GROWING_ID.fileItem} title={S.fileGrowingWhy} disabled={!doc || !enoughPictures(chosenPictures(Object.keys(doc.assets), doc.assets).length)} onClick={() => { close(); editor.openGrowing(); }}>{growingStrings(state.lang).name}</button>}
        {/* «ייצוא לתוכנת עריכה אחרת…» / «ייבוא ציר זמן…» (wave 8 interchange; nothing until W3) */}
        <InterchangeMenuItems close={close} />
        <p className="pf-top-fileNote" role="status" data-testid="file-saved-auto"><Check size={12} strokeWidth={2} aria-hidden="true" /> {err ?? S.fileSavedAuto}</p>
      </div>
    </div>
  );
}

/**
 * The modes (DESIGN_REVIEW WP1 "a calm top bar"): one button «מצב: עריכה ▾» with the mode's glyph and tint; it opens the
 * seven modes as one row with their words (the ModeBar, keys Shift+1…7 unchanged, palette «מצב …»). The row is always in the
 * page and hidden while closed, so it keeps the ids workspace-switch and workspace-<mode>. Choosing a mode, Escape, Tab out or
 * a click outside closes it; the focus returns to the button.
 */
function ModeMenu({ options, value }: { options: SegOption<Workspace>[]; value: Workspace }) {
  const { editor, state } = useEditorState();
  const S = CHROME_STRINGS[state.lang];
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  // the chosen mode's radio takes the focus in the commit that shows the modes, so the arrows move between them at once
  useLayoutEffect(() => { if (open) focusIn(root.current, '.pf-top-modes [aria-checked=true]'); }, [open]);
  const i = MODES.indexOf(value);
  const name = S.modes[value as keyof typeof S.modes];
  return (
    <div className="pf-top-mode" ref={root} style={{ '--pf-mode-tint': TINT[value] } as React.CSSProperties}>
      <Tooltip label={S.modeLabel} keys={['Shift', String(i + 1)]}>
        <button ref={btn} type="button" className="pf-top-modeBtn" data-testid="workspace-menu" aria-haspopup="true" aria-expanded={open} aria-controls="pf-top-modes" onClick={() => setOpen((o) => !o)}>
          <ModeGlyph id={value} /><span className="pf-top-modeWord">{S.modeIs(name)}</span><ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>
      <div id="pf-top-modes" className="pf-top-modes" data-testid="workspace-switch" hidden={!open}
        onKeyDown={(e) => { if (e.key === 'Tab') setOpen(false); }}>
        <ModeBar<Workspace> options={options} value={value} onChange={(v) => { editor.setWorkspace(v); setOpen(false); btn.current?.focus(); }} label={S.modeLabel} />
      </div>
    </div>
  );
}

/**
 * The export's own state, in the bar's end slot: one chip that is a button reopening the export sheet on the last run. While
 * the export runs it is a ring with the share done (the sheet's own runs when it started them, else the editor's latest export
 * job); then a done chip, or a quiet chip that says it failed or was canceled. Cancel, retry and the file are in the sheet.
 */
function ExportState() {
  const { state, t } = useEditorState();
  const S = CHROME_STRINGS[state.lang];
  const sheet = useExportSheet();
  const job = state.exportJob;
  const mine = sheet.jobs.length > 0 && (!job || sheet.jobs.some((j) => j.id === job.id));
  const running = mine ? sheet.starting || sheet.jobs.some((j) => isActiveJob(j.status)) : !!job && isActiveJob(job.status);
  if (!mine && !job) return null;
  const frac = mine ? overallFraction([...sheet.jobs]) : job ? jobFraction(job) ?? (typeof job.output?.progress === 'number' ? job.output.progress : null) : null;
  const pct = frac == null ? null : Math.round(frac * 100);
  const status = running ? 'running' : mine ? (sheet.jobs.some((j) => j.status === 'succeeded') ? 'succeeded' : sheet.jobs.every((j) => j.status === 'canceled') ? 'canceled' : 'failed') : job!.status;
  // the chip opens the run it shows: the sheet's own, or the export it follows when the sheet did not start it (an agent's over
  // MCP/REST, another tab's, one still running after a reload), so its cancel or its file and retry are in the sheet either way
  const open = () => openExportSheet({ last: true, followed: job && state.doc ? { ...describeExport(state.doc, null, state.lang), id: job.id, status: job.status, stage: job.stage, output: job.output, error: job.error, pending: true } : null });
  if (running) {
    const label = `${S.exportRing}${pct != null ? ` · ${pct}%` : ''} · ${S.exportOpen}`;
    return (
      <div className="pf-top-export-state">
        <Tooltip label={label}>
          <button type="button" className="pf-top-chip" aria-haspopup="dialog" aria-label={label} data-testid="export-ring" data-status="running" onClick={open}>
            <Ring value={pct} label={S.exportRing} size={28}>{pct != null ? `${pct}%` : undefined}</Ring>
          </button>
        </Tooltip>
      </div>
    );
  }
  if (status === 'succeeded') return <div className="pf-top-export-state"><button type="button" className="pf-top-chip is-done" aria-haspopup="dialog" title={t('export.finished')} data-testid="export-ring" data-status="succeeded" onClick={open}><Check size={14} strokeWidth={2} aria-hidden="true" /><span>{S.exportDone}</span></button></div>;
  if (status === 'failed' || status === 'canceled') return <div className="pf-top-export-state"><button type="button" className="pf-top-chip is-quiet" aria-haspopup="dialog" data-testid="export-ring" data-status={status} onClick={open}>{status === 'failed' && <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />}<span>{status === 'failed' ? S.exportFailed : S.exportCanceled}</span></button></div>;
  return null;
}

/** The owner, and the agent: a violet ring and a status dot; its menu pauses it. The menu is a plain popover with a real focus order. */
function Presence() {
  const { editor, state } = useEditorState();
  const S = CHROME_STRINGS[state.lang];
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const paused = state.agentsPaused;
  const doc = state.doc;
  return (
    <div className="pf-top-presence" role="group" aria-label={S.presence} ref={root}>
      <span className="pf-top-avatar is-owner" title={S.owner}><User size={16} strokeWidth={1.75} aria-hidden="true" /><span className="pf-sr">{S.owner}</span></span>
      <button ref={btn} type="button" className={`pf-top-avatar is-agent${paused ? ' is-paused' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-label={`${S.agentMenu}: ${paused ? S.agentPaused : S.agentReady}`} title={`${S.agentMenu}: ${paused ? S.agentPaused : S.agentReady}`} disabled={!doc} onClick={() => setOpen((o) => !o)} data-testid="agent-menu">
        <Bot size={16} strokeWidth={1.75} aria-hidden="true" /><i className="pf-top-dot" aria-hidden="true" />
      </button>
      {paused && <span className="pf-top-paused" role="status" data-testid="agents-paused">{S.agentPaused}</span>}
      {open && (
        <div className="pf-top-menu" role="menu" aria-label={S.agentMenu} onKeyDown={(e) => { if (e.key === 'Tab') setOpen(false); else onMenuKeyDown(e); }}>
          <div className="pf-top-menuHead" aria-hidden="true">{S.agentMenu} · {paused ? S.agentPaused : S.agentReady}</div>
          <button type="button" role="menuitemcheckbox" aria-checked={paused} autoFocus className="pf-top-menuItem" data-testid="pause-agent" onClick={() => { editor.setAgentsPaused(!paused); setOpen(false); btn.current?.focus(); }}>{paused ? S.resumeAgent : S.pauseAgent}</button>
          <button type="button" role="menuitem" className="pf-top-menuItem is-danger" aria-disabled="true" title={S.undoAgentWhy} onClick={(e) => e.preventDefault()}>{S.undoAgent}<span className="pf-top-menuWhy"> · {S.undoAgentWhy}</span></button>
        </div>
      )}
    </div>
  );
}

// Referenced so the workspace list stays the single source of truth for the old selector's values.
void WORKSPACES; void Pencil; void ({} as Key);
