/**
 * The inspector column (UX_REDESIGN §4.6, §4.9). What it shows follows the mode and the selection:
 *   the selection   a header that names the object, its own tab set (one category per screen), closed sections with a summary
 *                   of their values, help behind "?", and a quiet footer;
 *   the mode        Sound adds the mixer, Captions the caption and transcript panels, Deliver the delivery, review and
 *                   recipe panels; Look holds the object on its colour tab with the scopes above it.
 * "All tools on one screen" (the legacy `all` panel, still chosen by `pf.inspector.tab.v1 = all`) lays every panel and every
 * tab of the object out in one scroll with every section open.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { LayoutList, ListCollapse } from 'lucide-react';
import * as T from '@pulseframe/time';
import { clipEnd } from '@pulseframe/core';
import { dictionaries, type Key } from '@pulseframe/i18n';
import type { Keymap } from './commands.ts';
import { Scopes } from './Scopes.tsx';
import { useEditorState, type PanelTarget } from './store.ts';
import { actorKind, actorWord } from './actorLabel.ts';
import { DeliverPanel } from './DeliverPanel.tsx';
import { ShortsPanel } from './ShortsPanel.tsx';
import { RecipesPanel } from './RecipesPanel.tsx';
import { SoundPanel } from './SoundPanel.tsx';
import { PacingPanel } from './PacingPanel.tsx';
import { Section, SECTION_STRINGS, SectionsContext, setAllSections } from './Section.tsx';
import { formatBytes } from './ProjectsDialog.tsx';
import { AccessPanel } from './AccessPanel.tsx';
import { ActivityDialog } from './ActivityDialog.tsx';
import { CaptionControls, CaptionHostContext, FillerPanel, SilencePanel, TranscribeAll, TranscriptPanel } from './TranscriptPanel.tsx';
import { TAB_ICON_COMPONENTS } from './icons.tsx';
import { INSPECTOR_STRINGS } from './inspector.strings.ts';
import { activeTab, effectsThatOpenTheTab, INSPECTOR_PAGES, objectKind, pagesFor, pinnedTab, REAL_PAGES, tabsFor, type InspectorPage, type ObjectTab } from './inspector.model.ts';
import { ObjectFooter, ObjectHeader, ObjectPanels } from './InspectorObject.tsx';
import { LayersBlock } from './LaneLayers.tsx';
import { STAGE_STRINGS } from './stage.strings.ts';
import { useWideStage } from './Transport.tsx';
import { useChrome } from './chromeState.ts';
import { Copilot } from './Copilot.tsx';
import { VersionsButton } from './craft/VersionsButton.tsx';
import { InterruptedWork } from './InterruptedWork.tsx';
import { INTERRUPTED_STRINGS, interruptedCount, interruptedRows } from './interruptedWork.ts';
import './inspector.css';
import { PEARLS_UI_BUILT } from './pearls/PearlsList.tsx';
import { ScreenTimePanel } from './pearls/ScreenTimePanel.tsx';
import { SUBJECT_UI_BUILT } from './subject/subject.contract.ts';
import { SubjectRow } from './subject/SubjectRow.tsx';
import { TeachChip } from './teach/TeachChip.tsx';
import { focusNow } from '../ds/focus.ts';
import { FOCUS_APPROVALS_EVENT } from './focusRequests.ts';

const TAB_KEY = 'pf.inspector.tab.v1';
const CUSTOM_TABS_KEY = 'pf.workspace.custom.v1';
function loadCustomTabs(): InspectorPage[] {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_TABS_KEY) ?? 'null');
    const ok = Array.isArray(v) ? REAL_PAGES.filter((x) => v.includes(x)) : [];
    if (ok.length) return ok;
  } catch { /* fall through */ }
  return ['clip', 'sound', 'deliver'];
}
function loadTab(): InspectorPage {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if ((INSPECTOR_PAGES as readonly string[]).includes(v ?? '')) return v as InspectorPage;
  } catch { /* storage unavailable */ }
  return 'clip';
}

/** The tab of an object that holds what the ride bar asks for (editor.openPanel); null when the object has none (the gallery targets open the gallery instead). */
export function panelTab(target: PanelTarget, kind: string): ObjectTab | null {
  switch (target) {
    case 'speed': return 'speed';
    case 'animation': return kind === 'text' ? 'anim' : kind === 'drawn' ? 'place' : 'motion'; // a drawn clip's movement is its position keys
    case 'effects': return 'effects';
    case 'transition': return 'transition';
    case 'sound': return 'audio';
    case 'replace': return kind === 'sound' ? 'beat' : 'basic';
    // «מאחורי הדמות» of a title or a drawing is on its Place tab, the subject of a picture on its Mask tab (InspectorObject.tsx)
    case 'subject': return kind === 'text' || kind === 'drawn' ? 'place' : kind === 'video' || kind === 'image' ? 'mask' : null;
    default: return null;
  }
}
/** The control the focus moves to once the tab of a panel request is shown: the kept test ids of that content. */
const PANEL_FOCUS: Partial<Record<PanelTarget, string>> = {
  speed: '[data-testid=clip-speed]', animation: '[data-testid=text-animation], [data-testid=animate-controls]', transition: '[data-testid=transition-type], [data-testid=transition-controls]',
  replace: '[data-testid=replace-media-block]', sound: '[data-testid=insp-panel-audio]',
  // the format view's row (SubjectRow, at the top of the clip page) first, else the selected clip's «מאחורי הדמות» block
  subject: '[data-testid=subject-row], [data-testid=behind-section], [data-testid=behind-subject-section]',
};
/** Opens the closed section around `el` (its toggle), scrolls it into view and moves the focus to its first control. */
/** Scroll the control (or the first control inside it) into view and focus it, now: the caller has made sure it is shown (see the layout effect in Inspector). */
function revealControl(el: HTMLElement): void {
  el.scrollIntoView({ block: 'center' });
  focusNow(el.matches('button, input, select, textarea, [tabindex]') ? el : el.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]'), { preventScroll: true });
}

function FillerSection() {
  const { state, t } = useEditorState();
  if (!state.doc || !Object.keys(state.doc.transcripts).length) return null;
  return (<><h2>{t('filler')}</h2><FillerPanel /></>);
}

/** Fills the track of every native slider of the inspector up to its value (the --v custom property; inspector.css draws it). */
function paintRanges(root: HTMLElement | null) {
  root?.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((el) => {
    const min = Number(el.min || 0), max = Number(el.max || 100);
    const v = max > min ? `${(((Number(el.value) - min) / (max - min)) * 100).toFixed(1)}%` : '0%';
    if (el.style.getPropertyValue('--v') !== v) el.style.setProperty('--v', v);
  });
}

export function Inspector({ keymap }: { keymap: Keymap }) {
  const { editor, state, t } = useEditorState();
  const S = INSPECTOR_STRINGS[state.lang];
  const sel = editor.selected;
  const root = useRef<HTMLElement>(null);
  const [page, setPageState] = useState<InspectorPage>(loadTab);
  const [activityOpen, setActivityOpen] = useState(false);
  const setPage = (next: InspectorPage) => {
    setPageState(next);
    try { localStorage.setItem(TAB_KEY, next); } catch { /* ignore */ }
  };
  const flat = page === 'all';
  // The custom workspace offers the panels the user ticked (kept in this browser), in the usual order; at least one.
  const [custom, setCustom] = useState<InspectorPage[]>(loadCustomTabs);
  const toggleCustom = (id: (typeof REAL_PAGES)[number]) => {
    const next = REAL_PAGES.filter((x) => (x === id ? !custom.includes(x) : custom.includes(x)));
    if (!next.length) return; // the last panel stays
    setCustom(next);
    try { localStorage.setItem(CUSTOM_TABS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    if (!(next as readonly InspectorPage[]).includes(page)) setPage(next[0]!);
  };
  const waiting = state.proposals.length + state.approvals.length;
  // interrupted work (InterruptedWork.tsx) also offers the «סקירה» page it sits on; the badge still counts proposals and approvals only
  const interrupted = useSyncExternalStore(interruptedCount.subscribe, interruptedCount.get, () => 0);
  // and its own count on the tab, with its own name: interrupted or failed work that can be started again
  const interruptedN = useSyncExternalStore(interruptedRows.subscribe, interruptedRows.get, () => 0);
  const pages = pagesFor(state.workspace, { custom, waiting: waiting + interrupted, flat });
  // The mode narrows the panels on offer. Choosing a mode shows its first panel; a panel that is no longer offered gives way to the first one.
  const lastWs = useRef(state.workspace);
  useEffect(() => {
    if (lastWs.current !== state.workspace) { lastWs.current = state.workspace; setPage(pagesFor(state.workspace, { custom, waiting, flat: false })[0]!); }
    else if (!pages.includes(page)) setPage(pages[0]!);
  }, [state.workspace, pages.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the object ----
  const kind = objectKind(state.doc, state.selection, state.cutClipId, state.captionPick);
  const [chosen, setChosen] = useState<ObjectTab | null>(null);
  const tab = activeTab(kind, chosen, state.workspace);
  const selKey = state.selection.length || !state.captionPick ? state.selection.join(',') : `caption:${state.captionPick.trackId}:${state.captionPick.sourceId}`;
  const lastSel = useRef(selKey);
  useEffect(() => {
    if (lastSel.current === selKey) return;
    lastSel.current = selKey;
    // A new selection always opens the object's first tab, and the object itself when the mode offers it beside another panel.
    setChosen(null);
    if (selKey && !flat && page !== 'clip' && pages.includes('clip')) setPage('clip');
    // A title, a drawn overlay or a caption chosen while the playhead is elsewhere: the playhead moves into it, so it shows in the viewer.
    // A move of the view only, never an edit.
    const one = state.selection.length === 1 ? editor.selected : undefined;
    if (one && (one.clip.type === 'text' || one.clip.type === 'drawn' || one.clip.type === 'caption') && !editor.player?.playing && !(T.lte(one.clip.start, editor.playhead) && T.lt(editor.playhead, clipEnd(one.clip)))) {
      const a = T.frameIndexAt(one.clip.start, editor.rate), b = T.frameIndexAt(clipEnd(one.clip), editor.rate);
      editor.seek(Math.min(b - 1, a + Math.floor((b - a) / 2)));
      editor.sayOnStage(STAGE_STRINGS[state.lang][one.clip.type === 'text' ? 'movedIntoTitle' : one.clip.type === 'drawn' ? 'movedIntoDrawn' : 'movedIntoCue']);
    }
  }, [selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // a cut that no longer exists (its clips were moved apart, or the clip is gone) is no longer chosen
  useEffect(() => { if (state.cutClipId && kind !== 'cut') editor.selectCut(null); }, [state.cutClipId, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // another part of the editor asks for a tab of the object (the gallery after it applied an effect)
  useEffect(() => { const r = state.inspectorTab; if (r && tabsFor(kind).includes(r.tab)) { setChosen(r.tab); if (!flat && page !== 'clip' && pages.includes('clip')) setPage('clip'); } }, [state.inspectorTab?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // The focus the ride bar's request (reveal) and the AI hub's «go to approvals» (wantApprove) ask for goes to a control that is drawn by the
  // next commit (the tab, a closed section's body): recorded here, given in the layout effect of the commit that draws it, never in a later task.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const reveal = useRef<{ target: string; tries: number; clicked: boolean } | null>(null);
  const wantApprove = useRef(false);
  useEffect(() => {
    const on = () => { wantApprove.current = true; document.getElementById('inspector-tab-review')?.click(); redraw(); };
    window.addEventListener(FOCUS_APPROVALS_EVENT, on);
    return () => window.removeEventListener(FOCUS_APPROVALS_EVENT, on);
  }, []);
  useLayoutEffect(() => {
    if (wantApprove.current) {
      wantApprove.current = false;
      const el = document.querySelector<HTMLElement>('[data-testid=approvals] [data-testid=approval-approve]');
      el?.scrollIntoView({ block: 'nearest' });
      focusNow(el);
    }
    const r = reveal.current;
    if (!r) return;
    const el = root.current?.querySelector<HTMLElement>(r.target) ?? null;
    const closed = el?.closest<HTMLElement>('.pf-section[data-open=false]') ?? null;
    if (el && closed && !r.clicked) { r.clicked = true; closed.querySelector<HTMLButtonElement>('.pf-section-toggle')?.click(); redraw(); return; } // its body is drawn by the next commit
    if (el && !el.closest('[hidden]')) { reveal.current = null; revealControl(el); return; }
    if (++r.tries < 3) redraw(); else reveal.current = null; // not drawn yet (a tab chosen by a later effect), or not there at all: look at the next commits, then stop
  });
  // the ride bar asks for a panel (editor.openPanel): the object's tab that holds it, then the focus on its first control. After
  // the selection effect above, so a request that also selected the clip lands on the new object's tab.
  useEffect(() => {
    const r = state.panelRequest;
    if (!r) return;
    const want = panelTab(r.target, kind);
    if (want && tabsFor(kind).includes(want)) setChosen(want);
    if (!flat && page !== 'clip' && pages.includes('clip')) setPage('clip');
    const target = PANEL_FOCUS[r.target];
    if (!target) return;
    // the tab chosen above is drawn by the commit these updates make: the layout effect below puts the focus on its control in that commit
    reveal.current = { target, tries: 0, clicked: false };
    redraw();
  }, [state.panelRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // a caption cue of the transcript was clicked (editor.openSpeechAt): the speech page, after the selection effect above
  useEffect(() => { if (state.speechRequest && pages.includes('speech')) setPage('speech'); }, [state.speechRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // an effect added to the selected clip: the effects tab opens on it
  const fxCount = sel ? effectsThatOpenTheTab(sel.clip) : 0; // a living picture, made in the Motion tab, does not switch the tab
  const lastFx = useRef({ key: selKey, n: fxCount });
  useEffect(() => {
    const grew = lastFx.current.key === selKey && fxCount > lastFx.current.n;
    lastFx.current = { key: selKey, n: fxCount };
    if (grew && tabsFor(kind).includes('effects')) setChosen('effects');
  }, [selKey, fxCount]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { paintRanges(root.current); });
  useEffect(() => {
    const el = root.current; if (!el) return;
    const on = (e: Event) => { const x = e.target as HTMLElement; if (x instanceof HTMLInputElement && x.type === 'range') paintRanges(el); };
    el.addEventListener('input', on);
    return () => el.removeEventListener('input', on);
  }, []);

  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = pages.indexOf(page);
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    let n = i;
    // Visual left/right; DOM order runs right-to-left in RTL.
    if (e.key === 'ArrowRight') n = rtl ? i - 1 : i + 1;
    else if (e.key === 'ArrowLeft') n = rtl ? i + 1 : i - 1;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = pages.length - 1;
    else return;
    e.preventDefault();
    n = (n + pages.length) % pages.length;
    setPage(pages[n]!);
    document.getElementById(`inspector-tab-${pages[n]}`)?.focus();
  };
  const show = (id: InspectorPage) => flat || page === id;
  const panelProps = (id: Exclude<InspectorPage, 'all'>) => ({
    role: 'tabpanel' as const,
    id: `inspector-panel-${id}`,
    'aria-labelledby': pages.length > 1 ? `inspector-tab-${id}` : undefined,
    'aria-label': pages.length > 1 ? undefined : S.inspector,
    hidden: !show(id),
    className: 'inspector-panel',
    'data-testid': `inspector-panel-${id}`,
  });
  const pageLabel = (id: InspectorPage) => (id === 'shorts' ? t('shorts.title') : id === 'all' ? S.allTools : id === 'clip' ? S.pageObject : id === 'sound' ? S.pageSound : id === 'speech' ? S.pageSpeech : t(`inspector.tab.${id}` as Key));
  const colour = state.workspace === 'color';
  const wide = useWideStage(); // at wide windows the scopes dock beside the viewer (Transport.tsx)
  const motionOnly = state.workspace === 'motion';
  const noColour = colour && pinnedTab('color', kind) === null;
  // the AI page (UX_REDESIGN §4.1, §4.11): while the rail's AI item is active the inspector column holds the Copilot
  const { rail } = useChrome();
  const copilot = rail === 'ai';
  // the caption style controls are drawn in one place (owner report 2026-12-01): the chosen caption's tab while the object page
  // is the one shown, else the «כתוביות» page
  const captionHost: 'page' | 'object' = !flat && page === 'clip' && (kind === 'caption' || kind === 'caption-auto') ? 'object' : 'page';
  return (
    <CaptionHostContext.Provider value={captionHost}>
    <SectionsContext.Provider value={{ flat, labels: { help: S.help, reset: S.reset } }}>
    <aside ref={root} className="inspector pf-ds pf-insp" aria-label={t('inspector')} data-view={flat ? 'all' : 'tabs'} data-mode={state.workspace} data-page={page} data-kind={kind} data-rail={copilot ? 'ai' : undefined}>
      <h2 className="sr-only">{t('inspector')}</h2>
      {copilot ? <Copilot /> : <>
      {state.workspace === 'custom' && (
        <fieldset className="custom-panels" data-testid="custom-panels">
          <legend>{t('workspace.custom.choose')}</legend>
          {REAL_PAGES.map((id) => (
            <label key={id} className="check">
              <input type="checkbox" checked={custom.includes(id)} disabled={custom.length === 1 && custom.includes(id)} data-testid={`custom-panel-${id}`} onChange={() => toggleCustom(id)} />
              {t(`inspector.tab.${id}` as Key)}
            </label>
          ))}
        </fieldset>
      )}
      {pages.length > 1 && (
        <div className={`inspector-tabs${pages.length > 4 ? ' is-icons' : ''}`} role="tablist" aria-label={S.pages} onKeyDown={onTabKey}>
          {pages.map((id) => (
            <button key={id} type="button" role="tab" id={`inspector-tab-${id}`} data-testid={`inspector-tab-${id}`} title={pageLabel(id)}
              aria-selected={page === id} aria-controls={id === 'all' ? REAL_PAGES.map((x) => `inspector-panel-${x}`).join(' ') : `inspector-panel-${id}`}
              tabIndex={page === id ? 0 : -1} className={`inspector-tab ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}>
              {(() => { const TabIcon = TAB_ICON_COMPONENTS[id]; return TabIcon ? <TabIcon /> : null; })()}
              <span className="inspector-tab-label">{pageLabel(id)}</span>
              {id === 'review' && waiting > 0 && (
                <span className="tab-badge" role="img" aria-label={`${waiting} ${t('inspector.tab.review.badge')}`} data-testid="inspector-review-badge">{waiting}</span>
              )}
              {id === 'review' && interruptedN > 0 && (
                <span className="tab-badge is-attention" role="img" aria-label={INTERRUPTED_STRINGS[state.lang].badge(interruptedN)} title={INTERRUPTED_STRINGS[state.lang].badge(interruptedN)} data-testid="inspector-review-interrupted">{interruptedN}</span>
              )}
            </button>
          ))}
        </div>
      )}
      <div {...panelProps('clip')}>
        <div className="insp-top">
          <ObjectHeader kind={kind} keymap={keymap} />
          {flat
            ? <button type="button" className="oh-more" data-testid="inspector-tabs-back" aria-label={S.allToolsBack} title={S.allToolsBack} onClick={() => setPage('clip')}><ListCollapse size={18} strokeWidth={1.75} aria-hidden="true" /></button>
            : <button type="button" className="oh-more" data-testid={pages.includes('all') ? undefined : 'inspector-tab-all'} aria-label={S.allTools} title={S.allTools} onClick={() => setPage('all')}><LayoutList size={18} strokeWidth={1.75} aria-hidden="true" /></button>}
        </div>
        {/* «למדו אותי פעם אחת» (wave 8 teach): «למדתי N שלבים מהקליפ הזה · החילו גם על…» under the clip header (teach/TeachChip.tsx; nothing until W1 and W3) */}
        <TeachChip />
        {/* the subject tools of a viewed format («לחצו על הדמות», «עקבו אחרי הדמות», «כמה קרוב» and the result): here rather than under the
            picture, where the transport bar has one row (round 2 V3 of the visual audit); SubjectRow draws nothing while no format is viewed */}
        {SUBJECT_UI_BUILT && <SubjectRow />}
        {flat && (
          <div className="pf-sections-bar" role="group" aria-label={SECTION_STRINGS[state.lang].group}>
            <span className="muted">{S.allToolsOn}</span>
            <button type="button" className="ghost" data-testid="sections-open-all" onClick={() => setAllSections(true)}>{SECTION_STRINGS[state.lang].openAll}</button>
            <button type="button" className="ghost" data-testid="sections-close-all" onClick={() => setAllSections(false)}>{SECTION_STRINGS[state.lang].closeAll}</button>
          </div>
        )}
        {/* «שכבות» (LayersBlock) is drawn inside the shown tab panel, so it scrolls with it instead of squeezing it (inspector.layers.layout.test.ts) */}
        {/* Look mode: the scopes of the frame on screen stand above the colour tab (at wide windows they dock beside the viewer instead: Transport.tsx) */}
        {colour && !flat && !wide && <div className="insp-scopes" data-testid="insp-scopes"><Section id="scopes" title={S.secScopes} help><Scopes /></Section></div>}
        {(colour || motionOnly) && <p className="sr-only" data-testid="clip-focus-note">{t(motionOnly ? 'workspace.motion.note' : 'workspace.color.note')}</p>}
        {noColour && sel ? <p className="muted insp-note" data-testid="color-none">{t('workspace.color.none')}</p> : null}
        <ObjectPanels key={`${kind}:${sel?.clip.id ?? (kind === 'caption-auto' ? selKey : '')}`} kind={kind} tab={tab} onTab={setChosen} keymap={keymap} firstIsClipTab={!(pages.includes('clip') && pages.length > 1)}
          tail={<LayersBlock />} />
        <ObjectFooter kind={kind} />
      </div>
      <div {...panelProps('speech')}>
        <h2>{t('transcript')}</h2>
        <TranscribeAll />
        <TranscriptPanel />
        <FillerSection />
        <h2>{t('silence')}</h2>
        <SilencePanel />
      </div>
      <div {...panelProps('captions')}>
        <h2>{t('captions')}</h2>
        <CaptionControls editor={editor} />
      </div>
      <div {...panelProps('sound')}>
        <h2>{S.pageSound}</h2>
        <SoundPanel />
      </div>
      <div {...panelProps('deliver')}>
        <h2>{t('inspector.tab.deliver')}</h2>
        <DeliverPanel />
        <PacingPanel />
        {/* «מי כמה בסרט» (wave 7 pearls): screen time by manual tag; once builder C has built it */}
        {PEARLS_UI_BUILT && <ScreenTimePanel />}
      </div>
      <div {...panelProps('shorts')}>
        <ShortsPanel />
      </div>
      <div {...panelProps('recipes')}>
        <h2>{t('inspector.tab.recipes')}</h2>
        <RecipesPanel />
      </div>
      <div {...panelProps('review')}>
      <h2>{t('proposals')}</h2>
      {state.proposals.length === 0 ? <p className="muted">{t('proposals.none')}</p> : (
        <ul className="proposals" data-testid="proposals">
          {state.proposals.map((p) => (
            <li key={p.id} data-proposal-id={p.id}>
              <span className="muted">{t('proposal.from')} <bdi>{p.actor}</bdi></span>
              <strong dir="auto">{p.label ?? p.summary}</strong>
              {/* Before/after stills rendered by the export compositor at the middle of the first clip the proposal changes. */}
              <span className="ba">
                {(['before', 'after'] as const).map((side) => (
                  <figure key={side}><img alt={t(`proposal.${side}` as Key)} loading="lazy" src={`/api/v1/projects/${state.doc?.id}/proposals/${p.id}/frame?side=${side}&scale=0.25&index=${p.previewFrame}`} /><figcaption>{t(`proposal.${side}` as Key)}</figcaption></figure>
                ))}
              </span>
              <span className="row">
                <button className="primary" onClick={() => void editor.decideProposal(p.id, 'accept')} data-testid="proposal-accept">{t('proposal.accept')}</button>
                <button className="ghost" onClick={() => void editor.decideProposal(p.id, 'reject')} data-testid="proposal-reject">{t('proposal.reject')}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {state.approvals.length > 0 && (
        <>
          <h2>{t('approvals')}</h2>
          <ul className="proposals" data-testid="approvals">
            {state.approvals.map((a) => (
              <li key={a.id} data-approval-id={a.id}>
                <span className="muted">{t('proposal.from')} <bdi>{a.requestedBy}</bdi></span>
                {a.kind === 'model-download' ? (
                  <>
                    <strong>{t('approval.modelDownload')}: <bdi dir="ltr">{a.action.capabilityId}</bdi></strong>
                    <span data-testid="approval-size">{t('approval.size')}: <bdi dir="ltr">{formatBytes(a.action.bytes ?? 0)}</bdi> · {(a.action.models ?? []).length} {t('storage.files')}</span>
                    <span className="muted" dir="ltr">{(a.action.models ?? []).map((m) => m.path).join(', ')}</span>
                  </>
                ) : <strong><bdi dir="ltr">{a.kind}</bdi></strong>}
                <span className="muted">{t('approval.expires')}: <bdi dir="ltr">{new Date(a.expiresAt).toLocaleTimeString(state.lang === 'he' ? 'he-IL' : 'en-GB')}</bdi></span>
                <span className="row">
                  <button className="primary" onClick={() => void editor.decideApproval(a.id, 'approve')} data-testid="approval-approve">{t('approval.approve')}</button>
                  <button className="ghost" onClick={() => void editor.decideApproval(a.id, 'reject')} data-testid="approval-reject">{t('proposal.reject')}</button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>{t('activity')}</h2>
      <button type="button" className="ghost" data-testid="activity-open" onClick={() => setActivityOpen(true)}>{t('activity.all')}</button>
      <VersionsButton />
      <InterruptedWork />
      {activityOpen && <ActivityDialog onClose={() => { focusNow(document.querySelector<HTMLElement>('[data-testid=activity-open]')); setActivityOpen(false); }} />}
      <label className="check"><input type="checkbox" checked={state.followAgent} onChange={(e) => editor.set({ followAgent: e.target.checked })} data-testid="follow-agent" /> {t('follow.agent')}</label>
      <ol className="activity" data-testid="activity" aria-live="polite">
        {state.activity.length === 0 && <li className="muted">{t('activity.empty')}</li>}
        {state.activity.map((e) => (
          <li key={e.revision} data-actor={e.actor}>
            <span className={`actor ${actorKind(e.actor)}`} data-actor-kind={actorKind(e.actor)}>{actorWord(t, e.actor)}</span>
            {/* Described in the interface language from the operation names; the server's detailed English summary stays available as a tooltip. */}
            <span dir="auto" title={e.summary}>{e.kind === 'undo' ? `${t('undo')}: ` : e.kind === 'redo' ? `${t('redo')}: ` : ''}{e.ops?.length ? e.ops.map((o) => dictionaries[state.lang][`op.${o}` as Key] ?? o).join(' · ') : e.summary}</span>
          </li>
        ))}
      </ol>
      <AccessPanel />
      </div>
      </>}
    </aside>
    </SectionsContext.Provider>
    </CaptionHostContext.Provider>
  );
}
