/**
 * Layer order from the timeline's lane heads (owner 2026-12-01: «מה יהיה מעל מה»): the lane order IS the layer order (laneOrder),
 * so a drawn lane (pictures, titles, captions, effects) is reordered by dragging its head up or down (a line shows where it
 * lands) or from its «…» menu: one layer up / down, to the top / bottom. Each one is ONE move_track, undoable. Sound lanes are
 * not drawn and take no part. The inspector's «שכבות» block (LayersBlock) offers the same four for the selected clip's lane.
 */
import { useState, type DragEvent } from 'react';
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Layers as LayersIcon, MoreVertical } from 'lucide-react';
import type { Track } from '@pulseframe/core';
import { Menu } from '../ds/index.ts';
import { Section } from './Section.tsx';
import { useEditor, useEditorState, type Editor } from './store.ts';
import { EFFECT_CLIP_STRINGS } from './effectClip.strings.ts';
import { laneOrder, layerMoveIndex, layerNeighbours, type LayerMove } from './interactions.math.ts';

const LANE_DRAG_TYPE = 'application/x-pulseframe-lane';
let dragging: string | null = null;
const tracksOf = (e: Editor) => { const d = e.doc; return d ? d.sequences[d.mainSequenceId]!.tracks : []; };
/** ONE move_track for `how`, decided when the write's turn comes; nothing when the lane is already there. */
export function moveLayer(e: Editor, trackId: string, how: LayerMove) {
  return e.commit(() => { const to = layerMoveIndex(tracksOf(e), trackId, how); return to === null ? null : [{ op: 'move_track', args: { trackId, toIndex: to } }]; }, 'Layer order');
}

/** Drag props for a drawn lane's head: drag it onto another drawn lane's head to take that lane's place in the layer order. */
export function useLaneDrag(track: Track) {
  const editor = useEditor();
  const [over, setOver] = useState<'before' | 'after' | null>(null);
  if (track.kind === 'audio') return { props: {}, over: null };
  const target = (e: DragEvent) => {
    if (!dragging || dragging === track.id || !e.dataTransfer.types.includes(LANE_DRAG_TYPE)) return null;
    const list = tracksOf(editor), from = list.findIndex((t) => t.id === dragging), to = list.findIndex((t) => t.id === track.id);
    if (from < 0 || to < 0 || list[from]!.kind === 'audio') return null;
    return from < to ? 'before' as const : 'after' as const; // moving up lands above this lane (shown first), moving down below it
  };
  const props = {
    draggable: true,
    'data-lane-drop': over ?? undefined,
    onDragStart: (e: DragEvent) => { if ((e.target as HTMLElement).closest('button, input')) return; dragging = track.id; e.dataTransfer.setData(LANE_DRAG_TYPE, track.id); e.dataTransfer.effectAllowed = 'move'; },
    onDragEnd: () => { dragging = null; setOver(null); },
    onDragOver: (e: DragEvent) => { const w = target(e); if (!w) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; if (w !== over) setOver(w); },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      const w = target(e), id = dragging;
      setOver(null); dragging = null;
      if (!w || !id) return;
      e.preventDefault(); e.stopPropagation();
      void editor.commit(() => {
        const list = tracksOf(editor), from = list.findIndex((t) => t.id === id), to = list.findIndex((t) => t.id === track.id);
        return from < 0 || to < 0 || from === to ? null : [{ op: 'move_track', args: { trackId: id, toIndex: to } }];
      }, 'Layer order');
    },
  };
  return { props, over };
}

const ICONS = { up: ChevronUp, down: ChevronDown, top: ArrowUpToLine, bottom: ArrowDownToLine } as const;
const MOVES: readonly LayerMove[] = ['up', 'down', 'top', 'bottom'];

/** The «…» of a drawn lane's head: the four layer moves. */
export function LaneLayerMenu({ track, code }: { track: Track; code: string }) {
  const { editor, state } = useEditorState();
  if (track.kind === 'audio' || !state.doc) return null;
  const S = EFFECT_CLIP_STRINGS[state.lang];
  const list = state.doc.sequences[state.doc.mainSequenceId]!.tracks;
  return (
    <Menu className="tl-menu" label={S.laneMenu(code)} onSelect={(how) => void moveLayer(editor, track.id, how as LayerMove)}
      items={MOVES.map((how) => { const I = ICONS[how]; return { id: how, label: S[how], icon: <I size={14} aria-hidden="true" />, disabled: layerMoveIndex(list, track.id, how) === null, testId: `lane-layer-${how}` }; })}
      trigger={(p) => <button type="button" {...p} className="track-btn" data-testid="lane-layers" aria-label={S.laneMenu(code)} title={`${S.laneMenu(code)} · ${S.dragLane}`} onPointerDown={(e) => e.stopPropagation()}><MoreVertical size={14} aria-hidden="true" /></button>} />
  );
}

/** «שכבות» in the inspector: the selected clip's lane, what is directly above and below it, and the four moves. */
export function LayersBlock() {
  const { editor, state } = useEditorState();
  const sel = editor.selected;
  if (!sel || !state.doc || sel.track.kind === 'audio' || state.selection.length !== 1) return null;
  const S = EFFECT_CLIP_STRINGS[state.lang];
  const list = state.doc.sequences[state.doc.mainSequenceId]!.tracks;
  const codes = new Map(laneOrder(list).map((l) => [l.track.id, l.code]));
  const nameOf = (t: Track | null) => (t ? `${codes.get(t.id) ?? ''} ${t.name !== codes.get(t.id) ? t.name : ''}`.trim() : S.nothing);
  const { above, below } = layerNeighbours(list, sel.track.id);
  return (
    <Section id="layers" title={S.layers} icon={<LayersIcon size={16} aria-hidden="true" />}>
      <div className="fields pf-layers" data-testid="layers-block">
        <p className="muted" data-testid="layers-around"><bdi>{S.above(nameOf(above))}</bdi> · <bdi>{S.below(nameOf(below))}</bdi></p>
        <div className="row pf-layers-row">
          {MOVES.map((how) => { const I = ICONS[how]; return (
            <button key={how} type="button" className="ghost" disabled={layerMoveIndex(list, sel.track.id, how) === null || sel.track.locked} data-testid={`layer-${how}`} onClick={() => void moveLayer(editor, sel.track.id, how)}>
              <I size={14} aria-hidden="true" /> {S[how]}
            </button>
          ); })}
        </div>
        <p className="muted pf-help">{S.layersNote}</p>
      </div>
    </Section>
  );
}
