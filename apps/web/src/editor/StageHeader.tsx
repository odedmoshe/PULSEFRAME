/**
 * The viewer's tools (UX_REDESIGN §4.5, DESIGN_REVIEW WP1 "one transport bar"): what the viewer shows (the edit, or the
 * source file of the selected clip: offered only while a clip with a source is selected, the one state where it does
 * anything), the format prism, the sequence tabs and full screen, and the «⋯» menu with what the bar gave up at its width
 * (transportFit.ts), the safe-area guide and the picture while playing. The subject tools of a viewed format are in the inspector
 * (InspectorFormatSubject), where their status and result list have room. They used to be a header row above the picture; they
 * now sit at the end of the transport bar under it (Transport.tsx mounts StageTools), so the picture has that row's height.
 * StageHeader stays as the mount App.tsx places above the viewer and draws nothing.
 */
import { useEffect, useState } from 'react';
import { Check, Maximize, Minimize, MoreHorizontal, SkipBack, SkipForward, Repeat, Mic, Film, Eye, ScanFace } from 'lucide-react';
import { FORMAT_PROFILES, sequenceList, type SequenceSummary } from '@pulseframe/core';
import { variantName } from './exportSheet.logic.ts';
import { dictionaries } from '@pulseframe/i18n';
import { useEditorState } from './store.ts';
import { SourceViewer } from './SourceViewer.tsx';
import { FormatPrism } from './FormatPrism.tsx';
import { SequenceSwitcher } from './SequenceSwitcher.tsx';
import { Menu, Seg, type MenuItem } from '../ds/index.ts';
import { COMMANDS } from './commands.ts';
import { ConfirmRemoveSequence } from './SequenceSwitcher.tsx';
import { CAPTURE_UI_BUILT } from './capture/CaptureDialog.tsx';
import { voiceOverBlocked } from './capture/capture.logic.ts';
import { openCapture } from './capture/capture.open.ts';
import type { TransportGroup } from './transportFit.ts';
import { STAGE_STRINGS } from './stage.strings.ts';
import { CHROME_STRINGS } from './chrome.strings.ts';
import './stage.css';
import { focusNow } from '../ds/focus.ts';
import { SUBJECT_UI_BUILT } from './subject/subject.contract.ts';
import { BEHIND_ON } from './InspectorObject.tsx';
import { getChrome, setRail } from './chromeState.ts';
import { INK_UI_BUILT, InkModeButton } from './ink/InkMode.tsx';

export function StageHeader() { return null; }

export function StageTools({ hidden = new Set<TransportGroup>() }: { hidden?: ReadonlySet<TransportGroup> }) {
  const { editor, state } = useEditorState();
  const S = STAGE_STRINGS[state.lang];
  const C = CHROME_STRINGS[state.lang];
  const [source, setSource] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [removing, setRemoving] = useState<SequenceSummary | null>(null);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const doc = state.doc;
  const sel = editor.selected;
  const assetId = sel && state.selection.length === 1 && sel.clip.type === 'media' && doc?.assets[sel.clip.assetId] ? sel.clip.assetId : null;
  const viewed = state.viewVariantId ? doc?.variants?.[state.viewVariantId] ?? null : null;
  const toggleFull = () => {
    const el = document.querySelector<HTMLElement>('.app > .stage');
    if (document.fullscreenElement) void document.exitFullscreen(); else void el?.requestFullscreen?.().catch(() => { /* the browser refused: the stage stays as it is */ });
  };
  if (!doc) return null;
  const on = (g: TransportGroup) => !hidden.has(g);
  const D = dictionaries[state.lang];
  const run = (id: string) => { const c = COMMANDS.find((x) => x.id === id); if (c && (!c.enabled || c.enabled(editor))) void c.run(editor); };
  const seqs = state.rawDoc ? sequenceList(state.rawDoc) : [];
  const activeSeq = seqs.find((x) => x.id === state.activeSequenceId);
  const voBlocked = voiceOverBlocked(!!doc, editor.duration);
  const one = sel && state.selection.length === 1 ? sel.clip : null;
  const subjectHere = (SUBJECT_UI_BUILT && !!viewed) || (BEHIND_ON && !!one && (one.type === 'text' || one.type === 'drawn' || (one.type === 'media' && !!doc.assets[one.assetId]?.video)));
  const tick = (yes: boolean) => (yes ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <span aria-hidden="true" />);
  // the «⋯» menu: what the bar gave up at this width (transportFit.ts), then what lives only here (the picture while playing, also in
  // Settings; the safe-area guide of the viewed format). Activating an item closes the menu and puts the focus back on «⋯» (ds/Menu).
  const items: MenuItem[] = [
    ...(on('jumps') ? [] : [{ id: 'start', label: S.toStart, icon: <SkipBack size={16} strokeWidth={1.75} aria-hidden="true" />, keys: ['Home'], testId: 'transport-more-start' }, { id: 'end', label: S.toEnd, icon: <SkipForward size={16} strokeWidth={1.75} aria-hidden="true" />, keys: ['End'], testId: 'transport-more-end' }]),
    ...(on('loop') ? [] : [{ id: 'loop', label: `${D['cmd.loop']}${editor.player?.loop ? ` · ${S.on}` : ''}`, icon: <Repeat size={16} strokeWidth={1.75} aria-hidden="true" />, testId: 'transport-more-loop' }]),
    ...(CAPTURE_UI_BUILT && !on('voiceover') ? [{ id: 'voiceover', label: voBlocked ? `${D['capture.voiceOver']}: ${D[voBlocked]}` : D['capture.voiceOver'], disabled: !!voBlocked, icon: <Mic size={16} strokeWidth={1.75} aria-hidden="true" />, testId: 'transport-more-voiceover' }] : []),
    ...(!on('view') && (assetId || source) ? [{ id: source ? 'view-program' : 'view-source', label: `${S.view}: ${source ? S.program : S.source}`, icon: <Eye size={16} strokeWidth={1.75} aria-hidden="true" />, testId: 'transport-more-view' }] : []),
    ...(!on('sequences') && seqs.length >= 2 ? [
      ...seqs.map((x) => ({ id: `seq:${x.id}`, label: x.main ? D['sequence.main'] : x.name, icon: x.id === state.activeSequenceId ? tick(true) : <Film size={16} strokeWidth={1.75} aria-hidden="true" />, testId: `transport-more-seq-${x.main ? 'main' : x.id}` })),
      ...(activeSeq && !activeSeq.main ? [{ id: 'seq-delete', label: `${D['sequence.delete']}: ${activeSeq.name}`, danger: true, testId: 'transport-more-seq-delete' }] : []),
    ] : []),
    ...(on('prism') ? [] : [
      { id: 'fmt:', label: `${S.formats}: ${S.master}`, icon: tick(!state.viewVariantId), testId: 'transport-more-format-master' },
      ...Object.values(doc.variants ?? {}).map((v) => ({ id: `fmt:${v.id}`, label: `${S.formats}: ${variantName(v)[state.lang]}`, icon: tick(state.viewVariantId === v.id), testId: `transport-more-format-${v.id}` })),
      ...FORMAT_PROFILES.filter((p) => !Object.values(doc.variants ?? {}).some((v) => v.profileId === p.id)).map((p) => ({ id: `add:${p.id}`, label: `${S.addFormat}: ${p.name[state.lang]}`, testId: `transport-more-add-${p.id}` })),
    ]),
    ...(on('fullscreen') ? [] : [{ id: 'fullscreen', label: full ? S.exitFullscreen : S.fullscreen, icon: full ? <Minimize size={16} strokeWidth={1.75} aria-hidden="true" /> : <Maximize size={16} strokeWidth={1.75} aria-hidden="true" />, testId: 'transport-more-fullscreen' }]),
    ...(viewed?.safeArea ? [{ id: 'safe-area', label: `${S.safeArea}${state.safeAreaOn ? ` · ${S.on}` : ''}`, icon: tick(state.safeAreaOn), testId: 'safe-area-toggle' }] : []),
    // «עקבו אחרי הדמות» / «מאחורי הדמות» live in the inspector (round 2 V3): reachable from the stage too, also while the inspector
    // shows the assistant or another page (visual r2 #6, 2026-12-03); only where one of them applies now
    ...(subjectHere ? [{ id: 'subject', label: S.subjectTools, icon: <ScanFace size={16} strokeWidth={1.75} aria-hidden="true" />, testId: 'transport-more-subject' }] : []),
    { id: 'sharp:smooth', label: `${C.playSharpness}: ${C.playSmooth}`, icon: tick(state.playSharpness !== 'sharper'), testId: 'stage-play-sharpness' },
    { id: 'sharp:sharper', label: `${C.playSharpness}: ${C.playSharper}`, icon: tick(state.playSharpness === 'sharper'), testId: 'stage-play-sharpness-sharper' },
  ];
  const choose = (id: string) => {
    if (id === 'start') run('transport.start'); else if (id === 'end') run('transport.end'); else if (id === 'loop') run('transport.loop');
    else if (id === 'voiceover') { if (!voiceOverBlocked(!!editor.getState().doc, editor.duration)) openCapture('voice-over'); }
    else if (id === 'view-source') setSource(assetId); else if (id === 'view-program') setSource(null);
    else if (id.startsWith('seq:')) { const sid = id.slice(4); editor.setActiveSequence(sid); }
    else if (id === 'seq-delete') setRemoving(activeSeq ?? null);
    else if (id.startsWith('fmt:')) editor.setViewVariant(id.slice(4) || null);
    else if (id.startsWith('add:')) { const pr = FORMAT_PROFILES.find((x) => x.id === id.slice(4)); if (pr) void editor.commit([{ op: 'add_variant', args: { profileId: pr.id, name: pr.name[state.lang] } }], 'Add format').then((r) => { const v = r?.results[0]?.output?.variantId; if (typeof v === 'string') editor.setViewVariant(v); }); }
    else if (id === 'fullscreen') toggleFull();
    else if (id === 'safe-area') editor.setSafeArea(!state.safeAreaOn);
    else if (id === 'subject') { if (getChrome().rail === 'ai') setRail('media'); editor.openPanel('subject', null); }
    else if (id === 'sharp:smooth' || id === 'sharp:sharper') editor.setPlaySharpness(id === 'sharp:sharper' ? 'sharper' : 'smooth');
  };
  return (
    <div className="stage-head" role="group" aria-label={S.stageTools} data-testid="stage-head">
      {on('view') && (assetId || source) && (
        <Seg label={S.view} size="sm" value={source ? 'source' : 'program'} className="stage-view"
          options={[{ value: 'program', label: S.program, testId: 'stage-view-program' }, { value: 'source', label: S.source, disabled: !assetId, ariaLabel: assetId ? undefined : `${S.source}: ${S.sourceNone}`, testId: 'stage-view-source' }]}
          onChange={(v) => setSource(v === 'source' ? assetId : null)} />
      )}
      {on('prism') && <FormatPrism />}
      {on('sequences') && <SequenceSwitcher />}
      {INK_UI_BUILT && <InkModeButton />}
      {on('fullscreen') && (
        <button type="button" className="stage-btn" aria-label={full ? S.exitFullscreen : S.fullscreen} title={full ? S.exitFullscreen : S.fullscreen} aria-pressed={full} data-testid="stage-fullscreen" onClick={toggleFull}>
          {full ? <Minimize size={16} strokeWidth={1.75} aria-hidden="true" /> : <Maximize size={16} strokeWidth={1.75} aria-hidden="true" />}
        </button>
      )}
      <Menu label={S.more} items={items} onSelect={choose} className="tp-more-menu"
        trigger={(p) => <button type="button" className="stage-btn tp-more" aria-label={S.more} title={S.more} data-testid="transport-more" {...p}><MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" /></button>} />
      <ConfirmRemoveSequence sequence={removing} onClose={() => setRemoving(null)} /* the dialog gives the focus back to «⋯», which opened it */ />
      {source && doc.assets[source] && <SourceViewer assetId={source} onClose={() => { focusNow(document.querySelector<HTMLElement>('[data-testid=stage-view-program]')); setSource(null); }} />}
    </div>
  );
}
