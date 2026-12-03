/**
 * Visual browser for the selected clip's looks: effects, colour looks, transitions and text styles, each as a live thumbnail.
 * Thumbnails go through the same evaluate + drawGraph as the preview (ADR-0005), one tile at a time, only tiles in view, the cheapest
 * first, and none while a tile animates (galleryQueue.ts); drawn tiles are kept for the session, keyed by the picture they were
 * drawn over. Picking a tile is an ordinary
 * registered op through editor.commit; nothing here keeps project state.
 * Tiles that move by themselves (motions, time effects, overlays, the strobe) and transition tiles animate while hovered or
 * focused, never under prefers-reduced-motion; every animated frame passes one FlashGuard per dialog (ADR-0009 decision 2),
 * like the player. Transitions are grouped by their registry category (ADR-0012).
 * Opening: `GalleryHost` (App.tsx, mounted once) shows the gallery for the selected clip whenever the editor asks for it
 * (editor.openGallery: the rail's Effects / Transitions / Looks drawer, whose button carries `gallery-open`, and the ride bar).
 * The inspector's own button (EffectGalleryButton) keeps the Look panel's "apply to" choice; it carries `gallery-open` only
 * while the rail's button is not on screen, and `gallery-open-inspector` otherwise, so the id is never there twice.
 * Effect, look and transition tiles can be dragged onto the timeline (catalogDragType; the timeline shows the drop and commits).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import * as T from '@pulseframe/time';
import { adjustmentRefusal, applyTransaction, COLOR_LOOKS, createProject, drawnName, EFFECTS, PICKABLE_EFFECTS, findClip, MOTION_PRESETS, previousAdjacent, TEXT_PRESETS, TRANSITIONS, type Clip, type OpCall, type ProjectDocument, switchFrame, TRANSITION_CATEGORIES, velocityNeeds } from '@pulseframe/core';
import { drawGraph, evaluate, FlashGuard, type FrameImage } from '@pulseframe/engine';
import { fillIn, type Key } from '@pulseframe/i18n';
import { ensureFonts } from '../fonts.ts';
import { useEditorState, type GalleryTab } from './store.ts';
import { useChrome } from './chromeState.ts';
import { catalogDragType } from './interactions.math.ts';
import { GALLERY_STRINGS, SPREAD_STRINGS } from './gallery.strings.ts';
import { ArrowLeft, ArrowRight, Star, X } from 'lucide-react';
import { Button, Tabs } from '../ds/index.ts';
import { ToastSlot } from '../ds/index.ts';
import { CheckIcon } from '../ds/util.tsx';
import { DEFAULT_TRANSITION_FRAMES, isOn, pickCall, pickRefusal, thumbSize, transitionLength, transitionRoom } from './gallery.pick.ts';
import { singleFlight } from './oneAtATime.ts';
import { ADJUST_STRINGS } from './adjust.strings.ts';
import { TEMPLATE_TESTIDS as TID } from './templates.testids.ts';
import { rangeEffectOps, wholeEditAdjustment } from './commands.ts';
import { useRange } from './range/range.state.ts';
import { fullRange } from './range/range.logic.ts';
import './effectGallery.css';
import { focusNow } from '../ds/focus.ts';
import { nextTile, pixelKey, tileCacheKey, type QueueTile, type TileCost } from './galleryQueue.ts';

/** Where a look picked in the Look panel or the gallery goes (ADR-0016): this clip, or an adjustment layer over the whole edit. */
export type ApplyTo = 'clip' | 'edit';
/** The "apply to" radio group of the Look panel and the effects gallery: this clip / the whole edit. */
export function ApplyToGroup({ value, onChange }: { value: ApplyTo; onChange: (v: ApplyTo) => void }) {
  const { state } = useEditorState();
  const A = ADJUST_STRINGS[state.lang];
  const name = useId(), note = useId();
  return (
    <fieldset className="pf-apply-to" data-testid={TID.applyTo} aria-describedby={value === 'edit' ? note : undefined}>
      <legend>{A.applyTo}</legend>
      <label className="check"><input type="radio" name={name} value="clip" checked={value === 'clip'} data-testid={TID.applyToClip} onChange={() => onChange('clip')} /> {A.applyToClip}</label>
      <label className="check"><input type="radio" name={name} value="edit" checked={value === 'edit'} data-testid={TID.applyToEdit} onChange={() => onChange('edit')} /> {A.applyToEdit}</label>
      {value === 'edit' && <p id={note} className="muted">{A.applyToEditNote}</p>}
    </fieldset>
  );
}

type Kind = 'effect' | 'look' | 'transition' | 'text' | 'motion';
type TabId = 'effects' | 'looks' | 'transitions' | 'text' | 'motion';
const TAB_KIND: Record<TabId, Kind> = { effects: 'effect', looks: 'look', transitions: 'transition', text: 'text', motion: 'motion' };
const MOTION_GROUPS = ['in', 'out', 'loop', 'move'] as const;
const MOTION_FRAMES = 60;
const CATEGORIES = ['color', 'blur', 'light', 'stylize', 'digital', 'key', 'distort', 'motion', 'time', 'overlay'] as const;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const LONG_SIDE = 180;
const RATE = { num: 30, den: 1 };
export const f = (n: number) => T.frameTime(n, RATE);
const FRAME_AT = 12; // 0.4 s at 30 fps, so time-driven effects show something
const TRANSITION_FRAMES = 15;
/** A transition tile's scene: the outgoing clip at frames 0–60, the incoming one from 60 with the transition over 60–74. */
const TRANSITION_START = 60;
/** The loop a hovered transition tile plays: from a little before the transition to a little after it. */
const TRANSITION_LOOP = { from: 56, to: 78 } as const;
/**
 * The frame a transition tile shows at rest: the middle of the transition; for a zoom punch the switch frame (its strongest
 * moment), and for colour blocks two frames before it, where the bars are crossing (on the switch frame they cover all).
 */
function transitionStill(kernel: string | undefined): number {
  const sw = switchFrame(TRANSITION_FRAMES, null);
  // a dip or a flash is all one colour at its middle: its tile shows the frame before, where the picture is still there (no tile is black)
  return TRANSITION_START + (kernel === 'punch' ? sw : kernel === 'block' ? sw - 2 : kernel === 'dip' || kernel === 'flash' ? 4 : Math.floor(TRANSITION_FRAMES / 2));
}
/** Length of an effect tile's clip, and of its animation loop while hovered. */
const EFFECT_FRAMES = 150;
/** A time effect shows only on movement (ADR-0011): its tile's picture is made smaller and swings, through the same ops as any clip. */
const TIME_MOTION = 'motion.loop.pendulum';
/**
 * The frame an effect tile shows: the strobe one frame after its first flash (frame 0), while its light is still up (at frame 12
 * it is 0.4 s after a flash and has faded away); the stutter on frame 13, which holds the picture of frame 12.
 */
const effectFrame = (id: string) => (id === 'light.strobe' ? 1 : id === 'time.stutter' ? 13 : FRAME_AT);

interface Item { key: string; kind: Kind; id: string; he: string; en: string; gpu: boolean; cost: TileCost; category?: string; kernel?: string; mkind?: (typeof MOTION_GROUPS)[number]; mframes?: number }
/** Tiles whose picture moves by itself, so they animate while hovered or focused; and every transition. */
const animates = (it: Item) => it.kind === 'motion' || it.kind === 'transition' || (it.kind === 'effect' && (it.category === 'time' || it.category === 'overlay' || it.id === 'light.strobe'));
const ITEMS: Item[] = [
  // a living picture is made from the Motion tab, after the owner draws its depth (core PICKABLE_EFFECTS, opOnlyEffect)
  ...PICKABLE_EFFECTS.map((e) => ({ key: `effect:${e.id}`, kind: 'effect' as const, id: e.id, he: e.name.he, en: e.name.en, gpu: e.cost === 'gpu', cost: e.cost, category: e.category })),
  ...COLOR_LOOKS.map((l) => ({ key: `look:${l.id}`, kind: 'look' as const, id: l.id, he: l.name.he, en: l.name.en, gpu: true, cost: 'gpu' as const })),
  ...TRANSITIONS.map((x) => ({ key: `transition:${x.id}`, kind: 'transition' as const, id: x.id, he: x.name.he, en: x.name.en, gpu: x.gpu, cost: (x.gpu ? 'gpu' : 'layer') as TileCost, category: x.category, kernel: x.kernel })),
  ...TEXT_PRESETS.map((p) => ({ key: `text:${p.id}`, kind: 'text' as const, id: p.id, he: p.name.he, en: p.name.en, gpu: false, cost: 'layer' as const })),
  ...MOTION_PRESETS.map((m) => ({ key: `motion:${m.id}`, kind: 'motion' as const, id: m.id, he: m.name.he, en: m.name.en, gpu: false, cost: 'filter' as const, mkind: m.kind as (typeof MOTION_GROUPS)[number], mframes: m.defaultFrames })),
];

// ---- thumbnail documents (same approach as the Look Lab: a small in-memory project through the real ops) ----
let seq = 0;
export const step = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => {
  const r = applyTransaction(doc, ops, { idSeed: `gal${seq++}_`, actor: 'gallery', allowInternal });
  return { doc: r.doc, out: r.results.map((x) => x.output ?? {}) as Record<string, any>[] };
};
export interface Scene { w: number; h: number; base: ProjectDocument; a: string; b: string; v1: string }
export function makeScene(w: number, h: number): Scene {
  const asset = (name: string, c: string) => ({
    kind: 'image' as const, name, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.rt(5, 1),
    image: { width: w, height: h, codec: 'png', hasAlpha: false },
    provenance: { origin: 'fixture' as const, importedAt: '2026-01-01T00:00:00Z', importedBy: 'gallery' },
  });
  const s = step(createProject({ id: 'prj_gallery', name: 'Gallery', width: w, height: h, frameRate: RATE }), [
    { op: 'import_asset', args: { asset: asset('gallery-a', 'a') } },
    { op: 'import_asset', args: { asset: asset('gallery-b', 'b') } },
  ], true);
  const v1 = s.doc.sequences[s.doc.mainSequenceId]!.tracks.find((t) => t.kind === 'video')!.id;
  return { w, h, base: s.doc, a: s.out[0]!.assetId as string, b: s.out[1]!.assetId as string, v1 };
}
export const addPicture = (s: Scene, assetId: string, start: number, dur: number): OpCall => ({ op: 'add_clip', args: { assetId, trackId: s.v1, start: f(start), duration: f(dur), withLinkedAudio: false } });
/** A frame where the motion is visible: a third into an entrance, two thirds into an exit, a quarter period of a loop, the end of a move. */
function motionStaticFrame(it: Item): number {
  const n = it.mframes || 0;
  if (it.mkind === 'in') return Math.max(1, Math.floor(n / 3));
  if (it.mkind === 'out') return Math.min(MOTION_FRAMES - 1, MOTION_FRAMES - n + Math.floor((2 * n) / 3));
  if (it.mkind === 'loop') return Math.max(1, Math.floor(n / 4));
  return MOTION_FRAMES - 1;
}
function buildDoc(s: Scene, it: Item, isText = false): { doc: ProjectDocument; frame: number } {
  if (it.kind === 'motion') {
    const frame = motionStaticFrame(it);
    if (isText) {
      const doc = { ...s.base, settings: { ...s.base.settings, background: '#2b2b2b' } };
      const a = step(doc, [{ op: 'add_text', args: { text: GALLERY_STRINGS.he.sample, start: f(0), duration: f(MOTION_FRAMES) } }]);
      return { doc: step(a.doc, [{ op: 'apply_motion_preset', args: { clipId: a.out[0]!.clipId as string, presetId: it.id } }]).doc, frame };
    }
    const a = step(s.base, [addPicture(s, s.a, 0, MOTION_FRAMES)]);
    return { doc: step(a.doc, [{ op: 'apply_motion_preset', args: { clipId: a.out[0]!.clipId as string, presetId: it.id } }]).doc, frame };
  }
  if (it.kind === 'transition') {
    const a = step(s.base, [addPicture(s, s.a, 0, TRANSITION_START), addPicture(s, s.b, TRANSITION_START, 60)]);
    const clipId = a.out[1]!.clipId as string;
    return { doc: step(a.doc, [{ op: 'set_transition', args: { clipId, type: it.id, frames: TRANSITION_FRAMES } }]).doc, frame: transitionStill(it.kernel) };
  }
  if (it.kind === 'text') {
    const doc = { ...s.base, settings: { ...s.base.settings, background: '#2b2b2b' } };
    const a = step(doc, [{ op: 'add_text', args: { text: GALLERY_STRINGS.he.sample, start: f(0), duration: f(150) } }]);
    return { doc: step(a.doc, [{ op: 'apply_text_preset', args: { clipId: a.out[0]!.clipId as string, presetId: it.id } }]).doc, frame: FRAME_AT };
  }
  const a = step(s.base, [addPicture(s, s.a, 0, EFFECT_FRAMES)]);
  const clipId = a.out[0]!.clipId as string;
  if (it.kind === 'look') return { doc: step(a.doc, [{ op: 'apply_look', args: { clipId, lookId: it.id } }]).doc, frame: FRAME_AT };
  const moving: OpCall[] = it.category === 'time' ? [{ op: 'set_clip_transform', args: { clipId, transform: { scale: 0.6 } } }, { op: 'apply_motion_preset', args: { clipId, presetId: TIME_MOTION } }] : [];
  return { doc: step(a.doc, [...moving, { op: 'add_effect', args: { clipId, type: it.id } }]).doc, frame: effectFrame(it.id) };
}


// ---- favourites, recents and a tile cache: per-viewer conveniences, never project state ----
const FAV_KEY = 'pf.gallery.fav.v1', RECENT_KEY = 'pf.gallery.recent.v1';
const readList = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const writeList = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable: the lists last for this session */ } };
/**
 * A drawn tile, kept for the session so that opening the gallery again on the same picture does not draw it again. The key is the
 * picture it was drawn over itself (a fingerprint of the snapshot's pixels and size, galleryQueue.pixelKey), so any change to that
 * picture (an edit, another frame or format, media that had not loaded yet) misses. Oldest are dropped past the cap.
 */
const TILE_CACHE_CAP = 360;
const tileCache = new Map<string, ImageBitmap>();
function cachePut(key: string, bm: ImageBitmap) {
  const old = tileCache.get(key);
  if (old) { old.close(); tileCache.delete(key); }
  tileCache.set(key, bm);
  while (tileCache.size > TILE_CACHE_CAP) { const k = tileCache.keys().next().value as string; tileCache.get(k)?.close(); tileCache.delete(k); }
}
const clockOf = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(0).padStart(2, '0')}`;
const stripExt = (n: string) => n.replace(/\.[A-Za-z0-9]{2,4}$/, '');

/** The rail categories whose drawer shows the gallery's own opener (Library.tsx CatalogueDrawer, data-testid gallery-open). */
export const GALLERY_RAIL = ['effects', 'transitions', 'looks'] as const;
export function EffectGalleryButton({ clip, trackKind, applyTo = 'clip', onApplyTo }: { clip: Clip; trackKind: string; applyTo?: ApplyTo; onApplyTo?: (v: ApplyTo) => void }) {
  const { state } = useEditorState();
  const { rail } = useChrome();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const G = GALLERY_STRINGS[state.lang];
  // the rail's drawer owns gallery-open while it shows its button; this one is then its alias under another id
  const testId = (GALLERY_RAIL as readonly string[]).includes(rail) ? 'gallery-open-inspector' : 'gallery-open';
  return (
    <>
      <button ref={btn} type="button" data-testid={testId} aria-haspopup="dialog" onClick={() => setOpen(true)}>{G.open}</button>
      {open && <EffectGallery clip={clip} trackKind={trackKind} applyTo={applyTo} onApplyTo={onApplyTo} onClose={() => { focusNow(btn.current); setOpen(false); }} />}
    </>
  );
}

/**
 * The gallery the editor asked for (editor.openGallery), for the selected clip, on the tab asked for. Closing it returns the
 * focus to what had it when it opened (the rail's button, the ride bar's action). Mounted once, in App.tsx.
 */
export function GalleryHost() {
  const { editor, state } = useEditorState();
  const g = state.gallery;
  const sel = editor.selected;
  // what had the focus when the request came, read while rendering it (the gallery's own effects move the focus into it)
  const opener = useRef<HTMLElement | null>(null);
  const seen = useRef<number | null>(null);
  if (g && seen.current !== g.n) { seen.current = g.n; opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null; }
  // nothing selected any more (the clip was deleted elsewhere): the request lapses
  useEffect(() => { if (g && !sel) editor.closeGallery(); }, [g, sel, editor]);
  if (!g || !sel) return null;
  const close = () => { focusNow(opener.current); editor.closeGallery(); };
  return <EffectGallery key={`${g.n}:${sel.clip.id}`} clip={sel.clip} trackKind={sel.track.kind} applyTo="clip" initialTab={g.tab} onClose={close} />;
}

function EffectGallery({ clip, trackKind, onClose, applyTo: initialApplyTo, onApplyTo, initialTab = null }: { clip: Clip; trackKind: string; onClose: () => void; applyTo: ApplyTo; onApplyTo?: (v: ApplyTo) => void; initialTab?: GalleryTab | null }) {
  const { editor, state, t } = useEditorState();
  const lang = state.lang;
  const G = GALLERY_STRINGS[lang];
  const A = ADJUST_STRINGS[lang];
  const gpuOk = !!state.gpu?.available;
  const isText = clip.type === 'text';
  const media = clip.type === 'media' && trackKind === 'video';
  // a drawn overlay (wave 8) takes effects, looks and motions like a picture, previewed on the frozen frame; no text styles, no transitions
  const drawn = clip.type === 'drawn';
  // An adjustment clip (ADR-0016) takes effects and looks only; for a picture or a title, effects and looks may go on an
  // adjustment layer over the whole edit instead ("apply to").
  const adjustment = clip.type === 'adjustment';
  const [applyTo, setApplyToState] = useState<ApplyTo>(adjustment ? 'clip' : initialApplyTo);
  const setApplyTo = (v: ApplyTo) => { setApplyToState(v); onApplyTo?.(v); };
  // "on a stretch of time" (owner report 2026-12-01, row 6): the marked range (I / O), else a length from the playhead
  const marks = useRange(editor.doc?.id);
  const [rangeOn, setRangeOn] = useState(false);
  const [rangeSecs, setRangeSecs] = useState('3');
  const rate = editor.rate, rateFps = rate.num / rate.den;
  const span = fullRange(marks) ? { start: marks.in, frames: marks.out - marks.in } : { start: editor.frame, frames: Math.round((Number(rangeSecs) || 0) * rateFps) };
  const secsText = (frames: number) => (frames / rateFps).toFixed(1);
  const tabs = useMemo<TabId[]>(() => [...(isText || media || drawn || adjustment ? (['effects', 'looks'] as TabId[]) : []), ...(media ? (['transitions'] as TabId[]) : []), ...(isText ? (['text'] as TabId[]) : []), ...(isText || media || drawn ? (['motion'] as TabId[]) : [])], [isText, media, drawn, adjustment]);
  const [tab, setTab] = useState<TabId>(() => (initialTab && tabs.includes(initialTab) ? initialTab : tabs[0] ?? 'effects'));
  const [query, setQuery] = useState('');
  const [snap, setSnap] = useState<{ bitmap: ImageBitmap; dim: ImageBitmap; w: number; h: number; key: string } | null | undefined>(undefined);
  const [rendered, setRendered] = useState<ReadonlySet<string>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const canvases = useRef(new Map<string, HTMLCanvasElement>());
  const done = useRef(new Set<string>());
  const running = useRef<Promise<void>>(Promise.resolve());
  const [hot, setHot] = useState<string | null>(null);
  // The still-tile queue (galleryQueue.ts) reads the animating tile and what is in view from these, and sleeps until one changes.
  // Only a tile that really animates counts (under reduced motion a hovered tile is still, and the queue goes on).
  const hotRef = useRef<string | null>(null);
  const wake = useRef<(() => void) | null>(null);
  const wakeQueue = () => { const w = wake.current; wake.current = null; w?.(); };
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Canvases (full list and the copies above it) inside the scroller's view, with about a row beyond it; tile key per canvas. */
  const inView = useRef(new Set<HTMLCanvasElement>());
  const keyOf = useRef(new WeakMap<HTMLCanvasElement, string>());
  const [observer, setObserver] = useState<IntersectionObserver | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function' || !bodyRef.current) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) { const c = e.target as HTMLCanvasElement; if (e.isIntersecting) inView.current.add(c); else inView.current.delete(c); }
      wakeQueue();
    }, { root: bodyRef.current, rootMargin: '160px 0px' });
    for (const c of [...canvases.current.values(), ...[...mirrors.current.values()].flatMap((m) => [...m])]) io.observe(c);
    setObserver(io);
    return () => { io.disconnect(); inView.current.clear(); };
  }, []);
  /** The tiles in view now; without IntersectionObserver every tile counts as in view (the list is drawn in cost order). */
  const visibleKeys = (): ReadonlySet<string> => {
    if (!observer) return new Set(canvases.current.keys());
    const out = new Set<string>();
    for (const c of inView.current) { const k = c.isConnected ? keyOf.current.get(c) : undefined; if (k) out.add(k); else if (!c.isConnected) inView.current.delete(c); }
    return out;
  };
  const SP = SPREAD_STRINGS[lang];
  const [favs, setFavs] = useState<ReadonlySet<string>>(() => new Set(readList(FAV_KEY)));
  const [recents, setRecents] = useState<string[]>(() => readList(RECENT_KEY));
  const [cat, setCat] = useState<string>('all');
  const [picked, setPicked] = useState<string | null>(null);
  /** A tile is also drawn in the sections above the full list ("fits this cut", "used recently"): those canvases are copies of the main one. */
  const mirrors = useRef(new Map<string, Set<HTMLCanvasElement>>());
  const mirror = (key: string) => {
    const src = canvases.current.get(key);
    if (!src) return;
    for (const c of mirrors.current.get(key) ?? []) { const g = c.getContext('2d'); if (g && c.width && c.height) { g.clearRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); } }
  };
  const toggleFav = (key: string) => setFavs((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); writeList(FAV_KEY, [...n]); return n; });
  // One guard for every animated tile of this dialog: a strobe's light may rise on screen at most once in a third of a second
  // of real time, whichever tile shows it and however the pointer moves between tiles (ADR-0009 decision 2).
  const [guard] = useState(() => new FlashGuard());
  const showHeld = () => dialogRef.current?.setAttribute('data-flashes-held', String(guard.leftOut));
  const motionDocs = useRef(new Map<string, { doc: ProjectDocument; frame: number }>());
  const motionDoc = (it: Item) => {
    let d = motionDocs.current.get(it.key);
    if (!d) { d = buildDoc(motionScene, it, isText); motionDocs.current.set(it.key, d); }
    return d;
  };
  // The snapshot below is taken from the preview, which shows the VIEWED format: the tiles take that format's shape, not the master's.
  const settings = editor.viewDoc?.settings;
  const [tw, th] = thumbSize(settings?.width ?? 16, settings?.height ?? 9, LONG_SIDE);
  // One pick at a time, and what became of the last one, said inside the dialog (the editor's error bar is behind the backdrop).
  const [flight] = useState(singleFlight);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'error' | 'info'; text: string; reason?: string } | null>(null);

  const motionScene = useMemo(() => makeScene(tw, th), [tw, th]);
  useEffect(() => { searchRef.current?.focus(); }, []);

  // One snapshot of the frame on screen, taken when the dialog opens.
  useEffect(() => {
    let dead = false;
    let made: ImageBitmap[] = [];
    (async () => {
      const preview = document.querySelector<HTMLCanvasElement>('canvas[data-testid=preview]');
      if (!preview || preview.width === 0 || preview.height === 0) { if (!dead) setSnap(null); return; }
      try {
        const bitmap = await createImageBitmap(preview, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'medium' });
        const c = new OffscreenCanvas(tw, th);
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(bitmap, 0, 0);
        const picture = pixelKey(g.getImageData(0, 0, tw, th).data, tw, th);
        g.clearRect(0, 0, tw, th);
        g.filter = 'grayscale(1) brightness(0.45)';
        g.drawImage(bitmap, 0, 0);
        const dim = await createImageBitmap(c);
        made = [bitmap, dim];
        if (dead) { made.forEach((b) => b.close()); return; }
        setSnap({ bitmap, dim, w: tw, h: th, key: picture });
      } catch { if (!dead) setSnap(null); }
    })();
    return () => { dead = true; made.forEach((b) => b.close()); };
  }, [tw, th]);

  useEffect(() => setCat('all'), [tab]);
  const tabItems = useMemo(() => ITEMS.filter((i) => i.kind === TAB_KIND[tab]), [tab]);
  const q = query.trim().toLowerCase();
  const catMatch = (i: Item) => cat === 'all' || (cat === 'fav' ? favs.has(i.key) : (i.kind === 'motion' ? i.mkind : i.category) === cat);
  const matches = (i: Item) => catMatch(i) && (!q || i.he.toLowerCase().includes(q) || i.en.toLowerCase().includes(q));
  const visibleKey = tabItems.filter(matches).map((i) => i.key).join('|');

  // Never black: until a tile is drawn it shows the frozen frame (dimmed, from the same snapshot) or the surface colour.
  // Each canvas gets its poster once per snapshot, and only while its panel shows: repainting every canvas of every tab after
  // each drawn tile cost a few hundred canvas draws per tile (audit 2026-12-02, part of the 40-60 s for the effect tiles).
  const postered = useRef(new WeakMap<HTMLCanvasElement, unknown>());
  const flushTimer = useRef(0);
  const flushRendered = useRef<() => void>(() => undefined);
  useEffect(() => () => clearTimeout(flushTimer.current), []);
  useEffect(() => {
    for (const [key, c] of canvases.current) {
      if (done.current.has(key) || postered.current.get(c) === (snap ?? null) || c.closest('[hidden]')) continue;
      const g = c.getContext('2d');
      if (!g) continue;
      g.clearRect(0, 0, c.width, c.height);
      if (snap) g.drawImage(snap.dim, 0, 0, c.width, c.height);
      postered.current.set(c, snap ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, tab, query, cat, rendered.size]);

  // Draw the visible tab's tiles one at a time (galleryQueue.nextTile): only those in view, the cheapest first, none while a tile
  // animates; the queue sleeps until the view or the hot tile changes, and stops when the tab, the filter or the dialog changes.
  // Each tile is drawn off screen and put on its canvas in one step, never while that tile is hot: a still drawn without the
  // flash guard must not land on a tile the guard is animating.
  useEffect(() => {
    if (!tabs.includes(tab)) return;
    const needsSnap = tab !== 'text' && !(tab === 'motion' && isText);
    if (needsSnap && !snap) return;
    let cancelled = false;
    const prev = running.current;
    running.current = (async () => {
      await prev;
      if (cancelled) return;
      await ensureFonts();
      const scene = makeScene(tw, th);
      const bitmaps = new Map<string, ImageBitmap>();
      if (snap) { bitmaps.set(scene.a, tab === 'transitions' ? snap.dim : snap.bitmap); bitmaps.set(scene.b, snap.bitmap); }
      const repaint = (c: HTMLCanvasElement) => { if (hotRef.current !== null && canvases.current.get(hotRef.current) === c) return; const g = c.getContext('2d'); if (!g) return; g.clearRect(0, 0, c.width, c.height); if (snap) g.drawImage(snap.dim, 0, 0, c.width, c.height); };
      const list = tabItems.filter(matches);
      const byKey = new Map(list.map((it) => [it.key, it]));
      const queue: QueueTile[] = list.map((it) => ({ key: it.key, cost: it.cost }));
      // a GPU tile without a GPU is never drawn; a tile that failed keeps its poster and is not retried in this pass
      const skip = new Set(list.filter((it) => it.gpu && !gpuOk).map((it) => it.key));
      const back = document.createElement('canvas');
      back.width = tw; back.height = th;
      const bctx = back.getContext('2d')!;
      // which tiles are drawn is told to React at most every 100 ms, not after each tile (each telling renders every tile again)
      flushRendered.current = () => { if (flushTimer.current) return; flushTimer.current = window.setTimeout(() => { flushTimer.current = 0; setRendered(new Set(done.current)); }, 100); };
      const put = (key: string, from: CanvasImageSource) => {
        const canvas = canvases.current.get(key);
        if (!canvas || hotRef.current === key) return; // the hot tile's animation owns its canvas; it puts the still back on leave
        const g = canvas.getContext('2d')!;
        g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(from, 0, 0, canvas.width, canvas.height);
        mirror(key);
      };
      for (;;) {
        if (cancelled) return;
        const key = nextTile(queue, { visible: visibleKeys(), done: done.current, skip, hot: hotRef.current });
        if (!key) { await new Promise<void>((r) => { wake.current = r; }); continue; }
        const it = byKey.get(key)!;
        if (!canvases.current.get(key)) { skip.add(key); continue; }
        const ck = tileCacheKey(snap?.key ?? 'text', isText, it.key);
        const hit = tileCache.get(ck);
        if (hit) {
          put(key, hit);
          done.current.add(key); flushRendered.current();
          continue;
        }
        try {
          const { doc, frame } = buildDoc(scene, it, isText);
          const provider = async (l: { assetId: string }): Promise<FrameImage | null> => {
            const bm = bitmaps.get(l.assetId);
            return bm ? { draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bm, dx, dy, dw, dh) } : null;
          };
          bctx.clearRect(0, 0, tw, th);
          const r = await drawGraph(bctx, evaluate(doc, f(frame)), provider);
          if (cancelled) return;
          // a tile that could not be drawn keeps its poster (the dimmed frame): a half-drawn canvas would show black
          if (r.missing.length || r.unavailableEffects.length) { skip.add(key); const c = canvases.current.get(key); if (c) repaint(c); continue; }
          put(key, back);
          done.current.add(key);
          void createImageBitmap(back).then((bm) => cachePut(ck, bm)).catch(() => undefined);
          flushRendered.current();
        } catch { skip.add(key); const c = canvases.current.get(key); if (c) repaint(c); /* this tile keeps its poster and stays unmarked */ }
        await new Promise((r) => setTimeout(r));
      }
    })();
    return () => { cancelled = true; wakeQueue(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, visibleKey, snap, gpuOk, tw, th]);

  // Animate only the hot tile (a motion, a time effect, an overlay or the strobe): one drawGraph at a time, about 30 fps, stopped
  // on leave / blur / tab change / close. Every frame it draws, and the still frame it puts back, passes the dialog's flash guard
  // the way the player's frames do (FlashGuard.paint: decided before the draw, timed from the copy to the tile).
  useEffect(() => { setHot(null); }, [tab]);
  useEffect(() => {
    if (!hot) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const it = ITEMS.find((i) => i.key === hot);
    const canvas = canvases.current.get(hot);
    if (!it || !animates(it) || it.kind !== TAB_KIND[tab] || !canvas || ((it.kind !== 'motion' || !isText) && !snap) || (it.gpu && !gpuOk)) return;
    const { doc, frame } = motionDoc(it);
    // a transition plays frames 56..78 around its window; everything else loops from frame 0
    const [first, loop] = it.kind === 'transition' ? [TRANSITION_LOOP.from, TRANSITION_LOOP.to - TRANSITION_LOOP.from + 1] : [0, it.kind === 'motion' ? MOTION_FRAMES : EFFECT_FRAMES];
    // the outgoing side of a transition tile is the dimmed snapshot, as in its still (the incoming one is the snapshot itself)
    const provider = async (l: { assetId: string }): Promise<FrameImage | null> => {
      const bm = snap ? (it.kind === 'transition' && l.assetId === motionScene.a ? snap.dim : snap.bitmap) : null;
      return bm ? { draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bm, dx, dy, dw, dh) } : null;
    };
    const ctx = canvas.getContext('2d')!;
    // Each frame is drawn off screen and put on the tile in one step: drawGraph fills the background, then waits for the GPU
    // effects, and a tile drawn in place showed that bare background between frames, a dark-bright flicker at the drawing rate
    // that the flash guard cannot see (creative-tools-proof, strobe hover: rises 0.2 s apart with nothing held).
    const back = document.createElement('canvas');
    back.width = canvas.width; back.height = canvas.height;
    const bctx = back.getContext('2d')!;
    // The guard decides before the draw and times a rise from the copy to the tile, with the light really drawn (FlashGuard.paint).
    const draw = (n: number) => guard.paint(evaluate(doc, f(n)), {
      now: () => performance.now() / 1000,
      draw: (g) => drawGraph(bctx, g, provider),
      copy: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(back, 0, 0); },
      sleep: (s) => new Promise<void>((r) => setTimeout(r, Math.ceil(s * 1000))),
      nextFrame: (run) => { requestAnimationFrame(run); },
    }).finally(() => { showHeld(); mirror(it.key); });
    // This tile shows its still, drawn without the guard: what it shows is not the guard's last frame, so its next light counts as a rise.
    guard.screenUnknown();
    hotRef.current = it.key;
    let stop = false;
    let busy: Promise<unknown> = Promise.resolve();
    let startAt = 0, last = -1, raf = 0;
    const tick = (now: number) => {
      if (stop) return;
      raf = requestAnimationFrame(tick);
      if (!startAt) startAt = now;
      const n = first + (Math.floor(((now - startAt) * 30) / 1000) % loop);
      if (n === last || inflight) return;
      last = n;
      inflight = true;
      busy = draw(n).catch(() => undefined).finally(() => { inflight = false; });
    };
    let inflight = false;
    // at once: still tiles wait for this one (galleryQueue.nextTile), never the other way round
    raf = requestAnimationFrame(tick);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      void busy.then(() => { if (canvases.current.get(it.key) === canvas) return draw(frame); }).catch(() => undefined)
        .finally(() => { if (hotRef.current === it.key) hotRef.current = null; wakeQueue(); });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hot, tab, snap, gpuOk]);

  /** The tile just applied goes to the front of "used recently" (per viewer, six kept). */
  const remember = (it: Item) => {
    setRecents((cur) => { const n = [it.key, ...cur.filter((k) => k !== it.key)].slice(0, 6); writeList(RECENT_KEY, n); return n; });
    if (it.kind === 'transition') setPicked(it.id);
  };
  /** Every cut after the first clip of this clip's track that has room for a transition: the clips a transition may go on. */
  const cuts = (): { id: string; room: NonNullable<ReturnType<typeof transitionRoom>>; own: number }[] => {
    const d = editor.doc;
    if (!d) return [];
    const f = findClip(d, clip.id);
    if (!f) return [];
    // a cut without spare video is included too (X2): the editor's set_transition makes room for it in the same commit
    return f.track.clips.flatMap((c) => { const room = c.type === 'media' ? transitionRoom(d, c.id) : null; return room && (room.maxFrames >= 1 || ((room.limit === 'previous' || room.limit === 'start') && previousAdjacent(f.track, c))) ? [{ id: c.id, room, own: T.frameIndexAt(c.duration, d.settings.frameRate) }] : []; });
  };
  const applyAll = async (type: string, shuffle: boolean) => {
    if (flight.busy || !editor.doc) return;
    const list = cuts();
    if (!list.length) return;
    const pool = ITEMS.filter((i) => i.kind === 'transition' && (!i.gpu || gpuOk));
    const calls: OpCall[] = list.map((c) => {
      const id = shuffle ? pool[Math.floor(Math.random() * pool.length)]!.id : type;
      const wanted = DEFAULT_TRANSITION_FRAMES;
      return { op: 'set_transition', args: { clipId: c.id, type: id, frames: transitionLength(c.room, wanted) || c.room.maxFrames || Math.min(wanted, c.own) } };
    });
    setBusyKey('all');
    try {
      const done = await flight.run(() => editor.commit(calls, shuffle ? 'Gallery: shuffle transitions' : `Gallery: ${type} on all cuts`));
      if (done.dropped) return;
      if (done.value) {
        const skipped = (editor.doc ? (findClip(editor.doc, clip.id)?.track.clips.filter((c) => c.type === 'media').length ?? 0) - 1 : 0) - list.length;
        const nm = ITEMS.find((i) => i.kind === 'transition' && i.id === type);
        setStatus({ kind: 'info', text: (shuffle ? SP.shuffled(list.length) : SP.appliedAll(nm ? (lang === 'he' ? nm.he : nm.en) : type, list.length)) + (skipped > 0 ? SP.skippedNoRoom(skipped) : '') });
      } else {
        const why = pickRefusal(editor.getState());
        setStatus({ kind: 'error', text: G.refused(shuffle ? SP.shuffle : type), reason: why.reason ?? (why.conflict ? G.conflict : G.noReason) });
      }
    } finally { setBusyKey(null); }
  };

  const commit = async (it: Item) => {
    if (flight.busy) return; // a pick is on its way: this activation (the second half of a double-click) is not a second edit
    const name = lang === 'he' ? it.he : it.en;
    const live = (editor.doc && findClip(editor.doc, clip.id)?.clip) || clip; // the clip as it is now, not as it was when the tile was drawn
    // A transition is asked for at a length the op accepts: the clip's current length (or the default), cut to what the clips
    // allow (gallery.pick.ts transitionRoom). When nothing fits, nothing is sent and the status says what to do.
    // The transition's options are kept on the new type (set_transition, ADR-0012), so the room counts a velocity ramp's needs.
    let frames: number | undefined;
    let short: { frames: number; limit: 'clip' | 'previous' | 'start' | 'max'; velocity?: 2 | 3 | 4 } | null = null;
    if (it.kind === 'transition' && editor.doc) {
      const room = transitionRoom(editor.doc, live.id);
      if (room) {
        const wanted = live.type === 'media' && live.transition ? live.transition.frames : DEFAULT_TRANSITION_FRAMES;
        frames = transitionLength(room, wanted);
        // only the kept beat lock's minimum (3 frames) stands in the way: the op is asked, and its refusal says why
        if (frames < 1 && room.maxFrames >= 1) frames = room.maxFrames;
        // no spare video at the cut (D7): the default length is asked for and the editor's set_transition makes room for it
        else if (frames < 1 && (room.limit === 'previous' || room.limit === 'start')) frames = Math.min(wanted, live.type === 'media' ? Math.max(1, Math.floor(T.frameIndexAt(live.duration, editor.doc.settings.frameRate) / 2)) : wanted);
        else if (frames < 1) { setStatus({ kind: 'error', text: G.refused(name), reason: G.noRoom }); return; }
        if (frames < wanted) short = { frames, limit: room.limit, ...(room.velocity ? { velocity: room.velocity } : {}) };
      }
    }
    if (rangeOn && !adjustment && (it.kind === 'effect' || it.kind === 'look') && editor.doc) {
      const plan = rangeEffectOps(editor.doc, clip.id, it.kind === 'effect' ? { kind: 'effect', type: it.id } : { kind: 'look', lookId: it.id }, span.start, span.frames);
      if ('why' in plan) { setStatus({ kind: 'error', text: G.refused(name), reason: plan.why === 'empty' ? A.rangeEmpty : plan.why === 'outside' ? A.rangeOutside : plan.why === 'noclip' ? A.rangeNoClip : G.noReason }); return; }
      setBusyKey(it.key);
      try {
        const done = await flight.run(() => editor.commit(plan.ops, `Gallery: ${it.id} (range)`));
        if (done.dropped) return;
        if (done.value) {
          remember(it);
          const a = secsText(span.start), b = secsText(span.start + span.frames);
          setStatus({ kind: 'info', text: (plan.how === 'adjustment' ? A.rangeAdjusted : A.rangeSplit).replace('{name}', name).replace('{a}', a).replace('{b}', b) });
          return;
        }
        const why = pickRefusal(editor.getState());
        setStatus({ kind: 'error', text: G.refused(name), reason: why.reason ?? (why.conflict ? G.conflict : G.noReason) });
      } finally { setBusyKey(null); }
      return;
    }
    const toEdit = wholeEdit && (it.kind === 'effect' || it.kind === 'look');
    const onEdit = toEdit && editor.doc ? wholeEditAdjustment(editor.doc)?.clip : undefined;
    // the whole edit: on its adjustment layer (made by the same transaction when there is none yet), never twice the same effect
    const call = toEdit ? (onEdit && it.kind === 'effect' && isOn(onEdit, it) ? null : 'edit') : pickCall(live, it, frames);
    if (!call) { setStatus({ kind: 'info', text: G.alreadyOn(name) }); return; }
    setBusyKey(it.key);
    try {
      const done = await flight.run(() => (call === 'edit'
        ? editor.applyToWholeEdit(it.kind === 'effect' ? { kind: 'effect', type: it.id } : { kind: 'look', lookId: it.id }, `Gallery: ${it.id} (whole edit)`)
        : editor.commit([call], `Gallery: ${it.id}`)));
      if (done.dropped) return;
      if (done.value) {
        remember(it);
        if (!short) setStatus({ kind: 'info', text: G.applied(name) });
        else if (!short.velocity) setStatus({ kind: 'info', text: G.appliedShort(name, short.frames, short.limit === 'previous') });
        else {
          // shortened so that the kept velocity ramp has the source it reads on both sides
          const need = velocityNeeds(short.frames, short.velocity);
          setStatus({ kind: 'info', text: short.limit === 'previous' ? G.appliedShort(name, short.frames, true) : G.applied(name), reason: `${t('look.transition.frames')}: ${short.frames} · ${t('look.transition.velocity')} ×${short.velocity}: ${fillIn(t('look.transition.velocity.need'), { out: need.outFrames, head: need.headFrames })}` });
        }
        return;
      }
      const why = pickRefusal(editor.getState());
      setStatus({ kind: 'error', text: G.refused(name), reason: why.reason ?? (why.conflict ? G.conflict : G.noReason) });
    } finally { setBusyKey(null); }
  };

  // "apply to the whole edit" holds for effects and looks; the tiles are pressed by what the whole-edit layer carries
  const wholeEdit = !adjustment && applyTo === 'edit' && (tab === 'effects' || tab === 'looks');
  const pressedOn: Clip | null = wholeEdit ? (editor.doc ? wholeEditAdjustment(editor.doc)?.clip ?? null : null) : clip;

  // the clips as they are now: is there room for any transition at the start of this clip?
  const room = media && editor.doc ? transitionRoom(editor.doc, clip.id) : null;
  const noTransitionRoom = !!room && room.maxFrames < 1 && room.limit === 'previous';

  const focusables = () => [...(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((n) => n.offsetParent !== null);
  // Escape and Tab must work wherever focus is: a click on a disabled tile or outside any control can leave focus on the page
  // body, where the dialog's own key handler below never hears the key.
  useEffect(() => {
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      const dlg = dialogRef.current;
      if (!dlg) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (e.key === 'Tab' && !dlg.contains(document.activeElement)) {
        const nodes = focusables();
        if (!nodes.length) return;
        e.preventDefault(); e.stopPropagation();
        (e.shiftKey ? nodes[nodes.length - 1]! : nodes[0]!).focus();
      }
    };
    document.addEventListener('keydown', onDocKey, true);
    return () => document.removeEventListener('keydown', onDocKey, true);
  }, [onClose]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation(); // keys typed here are not editor shortcuts
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key === 'Tab') {
      const nodes = focusables();
      if (!nodes.length) return;
      // the dialog itself takes focus when a heading, a note or the gap between tiles is clicked: Shift+Tab from there wraps too
      const first = nodes[0]!, last = nodes[nodes.length - 1]!, at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialogRef.current || !dialogRef.current?.contains(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !dialogRef.current?.contains(at))) { e.preventDefault(); first.focus(); }
    }
  };
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = tabs.indexOf(tab);
    const step_ = e.key === 'ArrowRight' ? (lang === 'he' ? -1 : 1) : e.key === 'ArrowLeft' ? (lang === 'he' ? 1 : -1) : 0;
    if (!step_) return;
    e.preventDefault();
    const next = tabs[(i + step_ + tabs.length) % tabs.length]!;
    setTab(next);
    document.getElementById(`pf-gal-tab-${next}`)?.focus();
  };

  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wanted = clip.type === 'media' && clip.transition ? clip.transition.frames : DEFAULT_TRANSITION_FRAMES;
  const fps = editor.rate.num / editor.rate.den;
  /**
   * What this cut allows. The room depends on the two clips and the current length only, not on which transition is picked, so it is
   * said ONCE for the cut (never per tile, and never as a selection of "fitting" tiles: every tile would read the same).
   */
  const cutFit = ((): { kind: 'shortens'; secs: string } | null => {
    if (!room || room.maxFrames < 1) return null;
    const n = transitionLength(room, wanted);
    return n > 0 && n < wanted ? { kind: 'shortens', secs: ((wanted - n) / fps).toFixed(1) } : null;
  })();

  const tileOf = (it: Item, section?: 'recent') => {
    // an adjustment (this clip, or the layer over the whole edit) refuses time effects, the chroma key and the shadow
    const refused = it.kind === 'effect' && (adjustment || wholeEdit) && !!adjustmentRefusal(it.id);
    const unavailable = (it.gpu && !gpuOk) || refused;
    const name = lang === 'he' ? it.he : it.en;
    const main = !section;
    const pressed = pressedOn ? isOn(pressedOn, it) : false;
    const fav = favs.has(it.key);
    const isRendered = rendered.has(it.key);
    return (
      <div key={`${section ?? 'all'}:${it.key}`} className={`pf-gal-cell${pressed ? ' is-applied' : ''}${unavailable ? ' is-off' : ''}`} hidden={!matches(it)}>
        <button type="button" className="pf-gal-tile" data-testid="gallery-tile" {...(main ? {} : { 'data-testid': 'gallery-pick' })} data-kind={it.kind} data-id={it.id} data-value={it.id}
          data-rendered={main && isRendered ? '1' : undefined} data-unavailable={unavailable ? '1' : undefined}
          disabled={unavailable} aria-pressed={pressed} aria-busy={busyKey === it.key || undefined} hidden={!matches(it)} onClick={() => void commit(it)}
          draggable={!unavailable && (it.kind === 'effect' || it.kind === 'look' || it.kind === 'transition')}
          onDragStart={(e) => {
            if (it.kind !== 'effect' && it.kind !== 'look' && it.kind !== 'transition') return;
            e.dataTransfer.setData(catalogDragType({ kind: it.kind, id: it.id, name }), it.id);
            e.dataTransfer.effectAllowed = 'copy';
            // the timeline behind the spread takes the drop: the backdrop lets the drag through until it ends
            const back = dialogRef.current?.parentElement;
            if (back) back.style.pointerEvents = 'none';
          }}
          onDragEnd={() => { const back = dialogRef.current?.parentElement; if (back) back.style.pointerEvents = ''; }}
          onPointerEnter={animates(it) ? () => setHot(it.key) : undefined} onPointerLeave={animates(it) ? () => setHot((h) => (h === it.key ? null : h)) : undefined}
          onFocus={animates(it) ? () => setHot(it.key) : undefined} onBlur={animates(it) ? () => setHot((h) => (h === it.key ? null : h)) : undefined}>
          <span className="pf-gal-img" aria-hidden="true">
            <canvas width={tw} height={th} style={{ ['--pf-gal-aspect' as string]: `${tw} / ${th}` }}
              ref={(c) => {
                if (!c) { if (main) canvases.current.delete(it.key); return; }
                keyOf.current.set(c, it.key);
                observer?.observe(c);
                if (main) { canvases.current.set(it.key, c); return; }
                let set = mirrors.current.get(it.key);
                if (!set) mirrors.current.set(it.key, (set = new Set()));
                for (const x of [...set]) if (!x.isConnected && x !== c) set.delete(x);
                set.add(c);
                if (done.current.has(it.key)) queueMicrotask(() => mirror(it.key));
                else if (snap) { const g = c.getContext('2d'); g?.drawImage(snap.dim, 0, 0, c.width, c.height); }
              }} />
            {!isRendered && !unavailable && <i className="pf-gal-shimmer" />}
            {hot === it.key && !reduced && <span className="pf-gal-unsaved">{SP.notSaved}</span>}
            {pressed && <span className="pf-gal-check"><CheckIcon size={14} strokeWidth={2.5} /></span>}
            {unavailable && <span className="pf-gal-off"><span>{refused ? A.notOnAdjustment : SP.needsGpuTile}</span><small>{refused ? '' : SP.gpuWhy}</small></span>}
          </span>
          <span className="pf-gal-name"><bdi>{name}</bdi></span>
          {pressed && <span className="pf-sr">{SP.checkMark}</span>}
        </button>
        {!unavailable && <button type="button" className={`pf-gal-star${fav ? ' is-on' : ''}`} aria-pressed={fav} aria-label={`${fav ? SP.unfavourite : SP.favourite}: ${name}`} onClick={() => toggleFav(it.key)}><Star size={14} strokeWidth={1.75} fill={fav ? 'currentColor' : 'none'} aria-hidden="true" /></button>}
      </div>
    );
  };

  const catOf = (i: Item) => (i.kind === 'motion' ? i.mkind : i.category);
  const catName = (c: string): string => (tab === 'motion' ? G.motionGroups[c as (typeof MOTION_GROUPS)[number]] : tab === 'transitions' ? t(`look.trcat.${c}` as Key) : t(`look.cat.${c}` as Key));
  const cats: readonly string[] = tab === 'effects' ? CATEGORIES : tab === 'transitions' ? TRANSITION_CATEGORIES : tab === 'motion' ? MOTION_GROUPS : [];
  const tabAll = ITEMS.filter((i) => i.kind === TAB_KIND[tab]);
  const catCount = (c: string) => tabAll.filter((i) => catOf(i) === c).length;
  const filtered = cat !== 'all' || q !== '';
  const recentItems = filtered ? [] : recents.map((k) => tabAll.find((i) => i.key === k)).filter((i): i is Item => !!i && (!i.gpu || gpuOk));

  const panel = (id: TabId) => {
    const items = ITEMS.filter((i) => i.kind === TAB_KIND[id]);
    const shown = id === tab ? items.filter(matches).length : 0;
    const active = id === tab;
    return (
      <div key={id} id={`pf-gal-panel-${id}`} role="tabpanel" aria-labelledby={`pf-gal-panel-tab-${id}`} hidden={!active} data-testid={`gallery-panel-${id}`}>
        {id === 'transitions' && noTransitionRoom && <p className="pf-gal-note pf-gal-room" role="note" data-testid="gallery-transition-room">{G.noHandle}</p>}
        {id === 'transitions' && cutFit && <p className="pf-gal-note pf-gal-fitnote" role="note" data-testid="gallery-cut-fit">{SP.cutShortens(cutFit.secs)}</p>}
        {active && recentItems.length > 0 && (
          <section aria-labelledby="pf-gal-rec-h" className="pf-gal-sec">
            <h3 className="pf-gal-heading" id="pf-gal-rec-h">{SP.recent}</h3>
            <div className="pf-gal-grid">{recentItems.map((i) => tileOf(i, 'recent'))}</div>
          </section>
        )}
        {active && recentItems.length > 0 && <h3 className="pf-gal-heading pf-gal-all">{SP.all(SP.allWord[id], items.length)}</h3>}
        {id === 'effects' || id === 'transitions' || id === 'motion'
          ? (id === 'effects' ? CATEGORIES : id === 'transitions' ? TRANSITION_CATEGORIES : MOTION_GROUPS).map((c) => {
            const group = items.filter((i) => (id === 'motion' ? i.mkind : i.category) === c);
            if (!group.some(matches)) return null;
            const label = id === 'motion' ? G.motionGroups[c as (typeof MOTION_GROUPS)[number]] : id === 'transitions' ? t(`look.trcat.${c}` as Key) : t(`look.cat.${c}` as Key);
            return (
              <section key={c} aria-labelledby={`pf-gal-${id}-${c}`} data-testid={id === 'transitions' ? `gallery-transition-group-${c}` : undefined}>
                <h3 className="pf-gal-heading" id={`pf-gal-${id}-${c}`} data-testid={id === 'motion' ? `gallery-motion-group-${c}` : undefined}>{label}</h3>
                <div className="pf-gal-grid">{group.map((i) => tileOf(i))}</div>
              </section>
            );
          })
          : <div className="pf-gal-grid">{items.map((i) => tileOf(i))}</div>}
        {active && shown === 0 && <div className="pf-gal-empty" role="status">{cat === 'fav' ? SP.favEmpty : G.empty}</div>}
      </div>
    );
  };

  // the cut the transition tiles are drawn on: "A ← B 0:08"
  const prevClip = (() => { const d = editor.doc; const f = d ? findClip(d, clip.id) : undefined; if (!d || !f || clip.type !== 'media') return null; const i = f.track.clips.findIndex((c) => c.id === clip.id); const p = i > 0 ? f.track.clips[i - 1] : null; return p && p.type === 'media' ? p : null; })();
  const nameOfClip = (c: Clip) => (c.type === 'media' ? stripExt(editor.doc?.assets[c.assetId]?.name ?? c.id) : c.type === 'text' ? c.text.slice(0, 24) : c.type === 'drawn' ? drawnName(c.drawn)[lang] : c.id);
  /** "previewed on the cut: A -> B 0:05": the arrow follows the reading direction (previous clip first), so it points at the clip that comes next */
  const Next = lang === 'he' ? ArrowLeft : ArrowRight;
  const chipBody = tab === 'transitions' && prevClip
    ? <>{SP.cutLead} <bdi>{nameOfClip(prevClip)}</bdi> <Next size={12} strokeWidth={2} aria-hidden="true" className="pf-gal-chip-arrow" /> <bdi>{nameOfClip(clip)}</bdi> <bdi className="num">{clockOf(T.toSeconds(clip.start))}</bdi></>
    : <bdi>{SP.clipChip(nameOfClip(clip))}</bdi>;
  const total = tabAll.length;
  const cutList = tab === 'transitions' ? cuts() : [];
  const pickedId = picked ?? (clip.type === 'media' ? clip.transition?.type ?? null : null);
  const applyReason = cutList.length === 0 ? SP.applyAllNone : !pickedId ? SP.applyAllNeedsPick : undefined;

  return createPortal(
    <div className="pf-ds pf-gal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="pf-gal-dialog pf-gal-spread" role="dialog" aria-modal="true" aria-labelledby="pf-gal-title" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang} data-testid="effect-gallery" data-flashes-held={guard.leftOut} tabIndex={-1} onKeyDown={onKey}>
        <div className="pf-gal-head">
          <h2 className="pf-gal-title" id="pf-gal-title">{G[tab]} <span className="num pf-gal-total">{total}</span></h2>
          <span className="pf-gal-chip" data-testid="gallery-cut-chip">{chipBody}</span>
          <input ref={searchRef} className="pf-gal-search" type="search" data-testid="gallery-search" aria-label={G.search} placeholder={G.searchPlaceholder} autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className="pf-gal-close" data-testid="gallery-close" aria-label={G.close} title={G.close} onClick={onClose}><X size={18} strokeWidth={1.75} aria-hidden="true" /></button>
        </div>
        <Tabs label={G.tabs} value={tab} onChange={(id) => setTab(id as TabId)} panelPrefix="pf-gal-panel" tabs={tabs.map((id) => ({ id, label: G[id], testId: `gallery-tab-${id}` }))} />
        {(cats.length > 0 || true) && (
          <div className="pf-gal-filters" role="group" aria-label={G.tabs}>
            <button type="button" className="pf-gal-fchip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>{SP.filterAll} <span className="num">{total}</span></button>
            <button type="button" className="pf-gal-fchip" aria-pressed={cat === 'fav'} onClick={() => setCat('fav')}>{SP.filterFav} <span className="num">{tabAll.filter((i) => favs.has(i.key)).length}</span></button>
            {cats.map((c) => <button key={c} type="button" className="pf-gal-fchip" aria-pressed={cat === c} onClick={() => setCat(c)}>{catName(c)} <span className="num">{catCount(c)}</span></button>)}
          </div>
        )}
        <div className="pf-gal-body" ref={bodyRef}>
          {!adjustment && (tab === 'effects' || tab === 'looks') && <ApplyToGroup value={applyTo} onChange={setApplyTo} />}
          {!adjustment && (tab === 'effects' || tab === 'looks') && (
            <fieldset className="pf-apply-to" data-testid="gallery-range">
              <legend>{A.rangeLegend}</legend>
              <label className="check">
                <input type="checkbox" checked={rangeOn} data-testid="gallery-range-on" onChange={(e) => setRangeOn(e.target.checked)} />
                {' '}{fullRange(marks) ? A.rangeMarked.replace('{a}', secsText(marks.in)).replace('{b}', secsText(marks.out)) : A.rangeFor}
              </label>
              {!fullRange(marks) && (
                <label className="check">
                  <input type="number" min="0.1" step="0.1" value={rangeSecs} data-testid="gallery-range-secs" aria-label={A.rangeSecsLabel} disabled={!rangeOn} style={{ width: '5em' }} onChange={(e) => setRangeSecs(e.target.value)} />
                  {' '}{A.rangeSecs}
                </label>
              )}
              {rangeOn && <p className="muted">{A.rangeNote}</p>}
            </fieldset>
          )}
          <p className="pf-gal-note" role="status">{tab !== 'text' && snap === null ? G.noFrame : G.thumbNote}</p>
          {tab === 'motion' && <p className="pf-gal-note pf-gal-note-small" data-testid="gallery-motion-note">{G.motionNote}</p>}
          {tabs.map(panel)}
        </div>
        {/* always present, outside the scrolling list, so what became of a pick is on screen wherever the list is scrolled to */}
        <p className="pf-gal-status" role="status" data-testid="gallery-status" data-kind={status?.kind}>
          {status && <>{status.text}{status.reason && <> <bdi dir="auto" data-testid="gallery-status-reason">{status.reason}</bdi></>}</>}
        </p>
        <div className="pf-gal-foot">
          <span className="pf-gal-hint">{SP.hint}</span>
          {tab === 'transitions' && (
            <>
              <Button variant="ghost" size="md" disabledReason={cutList.length === 0 ? SP.shuffleWhy : undefined} onClick={() => void applyAll('', true)} data-testid="gallery-shuffle">{SP.shuffle}</Button>
              <Button variant="primary" size="md" disabledReason={applyReason} onClick={() => pickedId && void applyAll(pickedId, false)} data-testid="gallery-apply-all">{SP.applyAll(cutList.length)}</Button>
            </>
          )}
        </div>
        {/* the toast region while this modal is open: a toast under the page behind could be neither reached nor heard (ds/toastHost.ts) */}
        <ToastSlot />
      </div>
    </div>,
    document.body,
  );
}
