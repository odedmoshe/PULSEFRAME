/**
 * «מה יש בקליפ» — the pure functions (wave 8 `understand`; contract in understandContract.ts). Signatures and doc comments are the lead's
 * pre-pass contract; BUILDER W1 wrote the bodies (plan §3.3 as corrected by understand-verify.md C2, C5, C9, C10, C12). Integer and
 * string operations only (like footageSearch.ts); same output in Node and Chromium (a parity test for understandSpans and searchNotes,
 * never for producerId: C13).
 *
 * RULES OF THE BODIES
 * - Frames are the decode index of the video stream. Cut times become frames with sourceFrameOfTime; frames leave as times ONLY through
 *   sourceTimeOfFrame (C2). Notes that belong to a time-preserving source (notesFor through timeLineage) are timed on that source's
 *   clock, then moved onto the asked asset's clock by subtracting the lineage offset; what falls outside the asked file is not answered.
 * - The search section reuses searchFootage's query parser and word forms (footageQueryForms, heSkeleton) and its AND rule; a year token
 *   matches the capture date OR a whole on-screen word (decision 6, C9). A HEURISTIC over a model's text, labelled as one; no score.
 * - Pages (C10) end at a row count or at a byte budget, whichever comes first; their cursors bind the asset and the digest they were
 *   made from, so a cursor of other notes is refused (UnderstandRefusal 'badCursor' → 400 invalid_cursor on the server).
 * - Nothing here reads a credential: notes are the same for every reader (decision 6, C8).
 */
import * as T from '@pulseframe/time';
import type { Moment, MomentSource } from './footageSearchContract.ts';
import { FOOTAGE_LIMITS } from './footageSearchContract.ts';
import { AGENT_LIMITS } from './agentContract.ts';
import { parseFootageQuery, type ParsedFootageQuery } from './footageSearch.ts';
import { heSkeleton, searchKey } from './librarySearch.ts';
import { hebrewDayReadings, parseWall, shownCapture } from './capture.ts';
import { compareWall, eventDisplayName, eventForCapture } from './events.ts';
import { hebrewFromRd, holidaysOn, type HebrewMonth } from './hebrewCalendar.ts';
import { sceneCutsFor, timeLineage, transcriptFor } from './lineage.ts';
import type { Asset, ProjectDocument, Transcript } from './schema.ts';
import { sha256Hex } from './sha256.ts';
import { sourceFrameOfTime, sourceTimeOfFrame } from './speed.ts';
import {
  NOTES_NOTE, UNDERSTAND_LIMITS, type AssetUnderstandState, type FootageNotesData, type NoteRow, type NotesPage, type NotesPointer, type NotesQuery, type ShotRow, type ShotsPage,
  type ShotsQuery, type SpanPlan, type UnderstandApiKey,
} from './understandContract.ts';

/**
 * A refusal of a page function that the server answers from UNDERSTAND_API (understandError(key)): a cursor that does not belong to
 * the answer ('badCursor'), an asset that is not in the document ('assetNotFound'), a file without a picture ('noPicture').
 */
export class UnderstandRefusal extends Error {
  constructor(readonly key: Extract<UnderstandApiKey, 'badCursor' | 'assetNotFound' | 'noPicture'>) { super(`understand refusal: ${key}`); this.name = 'UnderstandRefusal'; }
}

// ---------------------------------------------------------------- small exact helpers
const own = <V>(rec: Record<string, V> | undefined, id: string): V | undefined => (rec && Object.hasOwn(rec, id) ? rec[id] : undefined);
function cpCmp(a: string, b: string): number {
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i)!, y = b.codePointAt(j)!;
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1; j += y > 0xffff ? 2 : 1;
  }
  return i < a.length ? 1 : j < b.length ? -1 : 0;
}
const norm = (t: T.RationalTime): T.RationalTime => { const n = T.normalize(t); return { value: n.value, timescale: n.timescale }; };
const isInt = (x: unknown, min: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min;
const checkRate = (rate: { num: number; den: number }) => { if (!isInt(rate.num, 1) || !isInt(rate.den, 1)) throw new RangeError('a frame rate is two positive whole numbers'); };
/** ceil(a / b) for whole a ≥ 0, b > 0, exact (BigInt so a large rate never rounds). */
const ceilDiv = (a: number, b: number): number => Number((BigInt(a) + BigInt(b) - 1n) / BigInt(b));
/** Whole frames of `seconds` at `rate`, rounded up (ceil(seconds · num / den)). */
const framesOf = (seconds: number, rate: { num: number; den: number }) => ceilDiv(seconds * rate.num, rate.den);
/** UTF-8 bytes of a string (no TextEncoder needed; equal in Node and Chromium). */
function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}
/** A string cut to at most `max` UTF-16 units without splitting a character (the zod .max of the wire shapes counts those). */
function cut(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  let out = '';
  for (const ch of t) { if (out.length + ch.length > max) break; out += ch; }
  return out;
}
/** Videos with a picture stream and photos: the files shots and notes are made for. */
export const isPictureAsset = (a: Asset): boolean => a.kind === 'image' || (a.kind === 'video' && !!a.video);
const assetOf = (doc: ProjectDocument, id: string): Asset | undefined => own(doc.assets, id);
/** Frames of a video stream: the probed count, else the frame shown at the file's end (an unknown count). */
function frameCountOf(asset: Asset): number {
  const v = asset.video!;
  if (v.frameCount !== null && v.frameCount > 0) return v.frameCount;
  return Math.max(1, sourceFrameOfTime(asset, asset.duration));
}

// ---------------------------------------------------------------- spans (C5)
/**
 * Spans of a file (C5): shots are [0,c1),[c1,c2),…,[ck,frameCount) on CUT FRAMES (sourceFrameOfTime of the stored cut times, C2);
 * consecutive shots shorter than minSpanSeconds·rate frames are joined into one span that keeps the first and last shot index;
 * a (joined) shot of L frames with D = ceil(density·rate) is cut into n = ceil(L/D) spans of near-equal integer length (the first
 * L mod n one frame longer); `framesPerSpan` keys evenly inside each span (1 = the middle: start + floor((end−start)/2)), ascending,
 * distinct. A photo (rate null) is one span [0,1), key 0. Capped at maxSpansPerFile: density doubles until it fits; `truncated` only
 * if 30 s still does not fit.
 *
 * Details of this build: cut frames are sorted, repeated ones counted once, and those at 0 or at/after frameCount ignored (they cut
 * nothing). Key j of k is start + floor(len·(j+1)/(k+1)) — the middle for k = 1; distinct whenever len ≥ k, a shorter span keeps the
 * distinct ones. A span cut out of a joined run names the first and last shot it actually covers. The doubling stops at the largest
 * density of UNDERSTAND_LIMITS (30 s); past it the first maxSpansPerFile spans are kept and `truncated` is true.
 */
export function understandSpans(cutFrames: readonly number[], frameCount: number, rate: { num: number; den: number } | null, opts: { densitySeconds: number; minSpanSeconds: number; framesPerSpan: number }): { spans: SpanPlan[]; truncated: boolean } {
  if (!isInt(opts.densitySeconds, 1)) throw new RangeError('densitySeconds is a whole number of at least 1');
  if (!isInt(opts.minSpanSeconds, 0)) throw new RangeError('minSpanSeconds is a whole number of at least 0');
  if (!isInt(opts.framesPerSpan, UNDERSTAND_LIMITS.framesPerSpan.min) || opts.framesPerSpan > UNDERSTAND_LIMITS.framesPerSpan.max) throw new RangeError(`framesPerSpan is a whole number from ${UNDERSTAND_LIMITS.framesPerSpan.min} to ${UNDERSTAND_LIMITS.framesPerSpan.max}`);
  if (rate === null) return { spans: [{ i: 0, shots: [0, 0], start: 0, end: 1, keys: [0] }], truncated: false };
  checkRate(rate);
  if (!isInt(frameCount, 1)) throw new RangeError('frameCount is a whole number of at least 1');
  for (const c of cutFrames) if (!isInt(c, 0)) throw new RangeError('a cut frame is a whole number of at least 0');
  const inner = [...new Set(cutFrames)].filter((c) => c > 0 && c < frameCount).sort((a, b) => a - b);
  const bounds = [0, ...inner, frameCount];
  // groups of shots: a shot of at least minSpan frames alone, a run of shorter consecutive shots together
  const minFrames = framesOf(opts.minSpanSeconds, rate);
  const groups: { first: number; last: number; start: number; end: number }[] = [];
  let run: { first: number; last: number; start: number; end: number } | null = null;
  for (let s = 0; s < bounds.length - 1; s++) {
    const start = bounds[s]!, end = bounds[s + 1]!;
    if (end - start < minFrames) {
      if (run) { run.last = s; run.end = end; } else run = { first: s, last: s, start, end };
      continue;
    }
    if (run) { groups.push(run); run = null; }
    groups.push({ first: s, last: s, start, end });
  }
  if (run) groups.push(run);
  /** the shot that holds frame f (bounds ascending; binary search) */
  const shotAt = (f: number): number => {
    let lo = 0, hi = bounds.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bounds[mid]! <= f) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const k = opts.framesPerSpan;
  const plan = (density: number, cap: number): SpanPlan[] | null => {
    const D = Math.max(1, framesOf(density, rate));
    const out: SpanPlan[] = [];
    for (const g of groups) {
      const L = g.end - g.start, n = ceilDiv(L, D), base = Math.floor(L / n), extra = L % n;
      let at = g.start;
      for (let p = 0; p < n; p++) {
        const len = base + (p < extra ? 1 : 0), start = at, end = at + len;
        at = end;
        if (out.length >= cap) return null;
        const keys: number[] = [];
        for (let j = 0; j < k; j++) {
          const key = start + Number((BigInt(len) * BigInt(j + 1)) / BigInt(k + 1));
          if (keys[keys.length - 1] !== key) keys.push(key);
        }
        const shots: [number, number] = g.first === g.last ? [g.first, g.first] : [shotAt(start), shotAt(end - 1)];
        out.push({ i: out.length, shots, start, end, keys });
      }
    }
    return out;
  };
  const maxDensity = UNDERSTAND_LIMITS.densitySeconds[UNDERSTAND_LIMITS.densitySeconds.length - 1];
  for (let density = opts.densitySeconds; ; density = Math.min(density * 2, maxDensity)) {
    const spans = plan(density, UNDERSTAND_LIMITS.maxSpansPerFile);
    if (spans) return { spans, truncated: false };
    if (density >= maxDensity) return { spans: plan(density, Number.MAX_SAFE_INTEGER)!.slice(0, UNDERSTAND_LIMITS.maxSpansPerFile), truncated: true };
  }
}

/** 'sha256:' + sha256 of the cut frames joined by ',' (ascending). Pure; the hash is computed with sha256.ts sha256Hex. */
export function cutsDigest(cutFrames: readonly number[]): string {
  for (const c of cutFrames) if (!isInt(c, 0)) throw new RangeError('a cut frame is a whole number of at least 0');
  return `sha256:${sha256Hex([...cutFrames].sort((a, b) => a - b).join(','))}`;
}

/**
 * The scene cuts of a video as FRAMES of its own stream (C2): its own scenes record, or the nearest time-preserving source's moved onto
 * its clock by the lineage offset (sceneCutsFor), each through sourceFrameOfTime; ascending, each once, only cuts inside the file
 * (0 < frame < frameCount). null when the file has no measured or hand-made cuts (or no picture stream). The ONE derivation of the
 * frames that understandSpans and cutsDigest take, for the job (W2) and the states here alike.
 */
export function cutFramesOf(doc: ProjectDocument, assetId: string): number[] | null {
  const asset = assetOf(doc, assetId);
  if (!asset || asset.kind !== 'video' || !asset.video) return null;
  const found = sceneCutsFor(doc, assetId);
  if (!found) return null;
  const count = frameCountOf(asset);
  const frames = new Set<number>();
  for (const t of found.cuts) {
    const own = T.sub(t, found.offset);
    if (T.isNegative(own)) continue;
    const f = sourceFrameOfTime(asset, own);
    if (f > 0 && f < count) frames.add(f);
  }
  return [...frames].sort((a, b) => a - b);
}

/** The notes pointer that applies to an asset: its own, or the nearest time-preserving source's (timeLineage, as sceneCutsFor), with the lineage offset. */
export function notesFor(doc: ProjectDocument, assetId: string): { pointer: NotesPointer; assetId: string; offset: T.RationalTime } | null {
  if (!assetOf(doc, assetId)) return null;
  const lin = timeLineage(doc, assetId);
  let offset: T.RationalTime = T.ZERO;
  for (let i = 0; i < lin.chain.length; i++) {
    const id = lin.chain[i]!;
    if (i > 0) offset = T.add(offset, doc.assets[lin.chain[i - 1]!]!.provenance.derived!.sourceRangeStart!);
    const pointer = own(doc.analyses, id)?.notes;
    if (pointer) return { pointer, assetId: id, offset };
  }
  return null;
}

// ---------------------------------------------------------------- times of a span on the asked asset's clock
interface SpanClock {
  /** the asked asset */
  asset: Asset;
  /** the asset the notes belong to (the asked one or a time-preserving source) and the offset of its clock */
  source: Asset; offset: T.RationalTime;
}
function clockOf(doc: ProjectDocument, assetId: string): SpanClock | null {
  const asset = assetOf(doc, assetId);
  if (!asset) return null;
  const n = notesFor(doc, assetId);
  const source = n ? assetOf(doc, n.assetId)! : asset;
  return { asset, source, offset: n ? n.offset : T.ZERO };
}
/**
 * A span's start and end on the asked asset's clock (sourceTimeOfFrame on the notes' own file, minus the lineage offset), cut to the
 * asked file; null times for a photo (or notes without a rate); undefined when the span lies wholly outside the asked file.
 */
function spanTimes(c: SpanClock, rate: FootageNotesData['rate'], span: { start: number; end: number }): { start: T.RationalTime | null; end: T.RationalTime | null } | undefined {
  if (rate === null || !c.source.video || !c.asset.video) return { start: null, end: null };
  let start = T.sub(sourceTimeOfFrame(c.source, span.start), c.offset), end = T.sub(sourceTimeOfFrame(c.source, span.end), c.offset);
  if (c.source !== c.asset) {
    if (!T.lt(T.ZERO, end) || !T.lt(start, c.asset.duration)) return undefined;
    if (T.isNegative(start)) start = T.ZERO;
    if (T.lt(c.asset.duration, end)) end = c.asset.duration;
  }
  return { start: norm(start), end: norm(end) };
}
/** A frame of the notes' file as a frame of the asked file (the same frame when they are one file). */
function askedFrame(c: SpanClock, frame: number): number {
  if (c.source === c.asset || !c.source.video || !c.asset.video) return frame;
  const t = T.sub(sourceTimeOfFrame(c.source, frame), c.offset);
  return T.isNegative(t) ? 0 : sourceFrameOfTime(c.asset, t);
}

// ---------------------------------------------------------------- the search section (C9)
const HEBREW_WORD = /^[א-ת]+$/;
const PREFIX_LETTERS = new Set(['ו', 'ה', 'ב', 'ל', 'מ', 'ש', 'כ']);
/** footageSearch.ts formsOfKey, the same rule: a Hebrew word and the word without one or two prefix letters (≥ 2 letters left). */
function formsOfKey(key: string): string[] {
  const out = [key];
  if (!HEBREW_WORD.test(key)) return out;
  const letters = [...key];
  for (let k = 1; k <= 2; k++) {
    if (letters.length - k < 2 || !PREFIX_LETTERS.has(letters[k - 1]!)) break;
    out.push(letters.slice(k).join(''));
  }
  return out;
}
interface WordIndex { forms: (w: string) => string[]; skeleton: (f: string) => string | null }
function makeIndex(): WordIndex {
  const formCache = new Map<string, string[]>();
  const skelCache = new Map<string, string | null>();
  return {
    forms: (w) => { let f = formCache.get(w); if (!f) { f = formsOfKey(w); formCache.set(w, f); } return f; },
    skeleton: (f) => {
      let s = skelCache.get(f);
      if (s === undefined) { s = HEBREW_WORD.test(f) && [...f].length >= 3 ? heSkeleton(f) : null; skelCache.set(f, s); }
      return s;
    },
  };
}
/** footageSearch.ts tokenMatchesWord, the same rule: the original form as a prefix, a form without prefix letters as a whole word, or the same skeleton. */
function tokenMatchesWord(ix: WordIndex, forms: readonly string[], word: string): boolean {
  const wf = ix.forms(word);
  for (let q = 0; q < forms.length; q++) {
    const qf = forms[q]!, qs = ix.skeleton(qf);
    for (const f of wf) {
      if (q === 0 ? f.startsWith(qf) : f === qf) return true;
      if (qs !== null && qs === ix.skeleton(f)) return true;
    }
  }
  return false;
}
const anyWord = (ix: WordIndex, forms: readonly string[], words: readonly string[]) => words.some((w) => tokenMatchesWord(ix, forms, w));
const wordsOf = (text: string): string[] => { const k = searchKey(text); return k ? k.split(' ') : []; };
const nameWithoutExtension = (name: string) => name.replace(/\.[A-Za-z0-9]{1,8}$/, '');

type DateToken = ParsedFootageQuery['dates'][number];
const HEBREW_MONTH_ORDER: readonly HebrewMonth[] = ['tishrei', 'cheshvan', 'kislev', 'tevet', 'shevat', 'adar', 'nisan', 'iyar', 'sivan', 'tammuz', 'av', 'elul', 'adar1', 'adar2'];
interface DateFacts { gy: number; gm: number; hYears: Set<number>; hMonths: Set<HebrewMonth>; families: Set<string> }
/** footageSearch.ts dateFactsOf, the same reading of a file's capture date. */
function dateFactsOf(doc: ProjectDocument, assetId: string): DateFacts | null {
  const shown = shownCapture(doc, assetId);
  if (!shown) return null;
  try {
    const w = parseWall(shown.wall);
    const event = eventForCapture(doc, assetId);
    const facts: DateFacts = { gy: w.date.y, gm: w.date.m, hYears: new Set(), hMonths: new Set(), families: new Set() };
    for (const r of hebrewDayReadings(shown.capture, shown.wall, event ? event.afterSunset : null)) {
      const h = hebrewFromRd(r.rd);
      facts.hYears.add(h.y); facts.hMonths.add(h.m);
      for (const x of holidaysOn(r.rd, r.part)) facts.families.add(x.family);
    }
    return facts;
  } catch { return null; }
}
function dateMatches(f: DateFacts, d: DateToken): boolean {
  switch (d.kind) {
    case 'year': return f.gy === d.year;
    case 'month': return f.gm === d.month;
    case 'hebrewYear': return f.hYears.has(d.year);
    case 'hebrewMonth': {
      const m = HEBREW_MONTH_ORDER[d.month - 1];
      if (m === 'adar') return f.hMonths.has('adar') || f.hMonths.has('adar1') || f.hMonths.has('adar2');
      return m !== undefined && f.hMonths.has(m);
    }
    case 'holiday': return f.families.has(d.family);
  }
}
function cmpTimeOrNull(a: T.RationalTime | null, b: T.RationalTime | null): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  return T.cmp(a, b);
}
const NOTE_SOURCE_ORDER: readonly MomentSource[] = ['seen', 'onscreen'];
const captionIn = (span: FootageNotesData['spans'][number], lang: 'he' | 'en'): { text: string; lang: 'he' | 'en' } | null => {
  const other = lang === 'he' ? 'en' : 'he';
  const a = span.caption?.[lang], b = span.caption?.[other];
  return a ? { text: a, lang } : b ? { text: b, lang: other } : null;
};

/**
 * The search section «לפי מה שתואר» (plan §3.3 + C9): the tokens and AND semantics of searchFootage; every non-date token must match a
 * word form (footageQueryForms) of the span's captions (he+en), tags, on-screen text, or the file's name or event; a YEAR token matches
 * the capture date OR a whole on-screen word (so «2025» on screen is found, decision 6). Sources: `seen` when a caption/tag word matched,
 * `onscreen` when an on-screen word did. Times exact (sourceTimeOfFrame); snippet = the caption in `lang` (≤ snippetChars); `by` = the
 * model. Moments of one span merge; order as searchFootage; no score. `notes` is keyed by asset id (the pointer's data, read by the server).
 *
 * Details of this build: a moment needs at least one token found in the notes themselves (a seen or on-screen word, or a year on
 * screen): a span found only by its file's name or date is the exact section's, not this one's. Other date tokens (months, Hebrew
 * years, holidays) match the capture date only, as in searchFootage. Failed spans hold no text and are never found. A photo's moment
 * is the whole file (null times). An asset of the map that is not a picture of `doc` is skipped. `limit` as searchFootage (1–50).
 */
export function searchNotes(doc: ProjectDocument, notes: ReadonlyMap<string, FootageNotesData>, query: string, opts: { lang: 'he' | 'en'; limit: number }): Moment[] {
  if (!Number.isInteger(opts.limit) || opts.limit < 1) throw new RangeError('limit is a whole number of at least 1');
  if (opts.lang !== 'he' && opts.lang !== 'en') throw new RangeError('lang is he or en');
  const limit = opts.limit > FOOTAGE_LIMITS.maxResults ? FOOTAGE_LIMITS.maxResults : opts.limit;
  const q = parseFootageQuery(query);
  if (!q.words.length && !q.dates.length) return [];
  const ix = makeIndex();
  const tokens = q.words.map((w) => w.forms);
  const years = q.dates.flatMap((d) => (d.kind === 'year' ? [String(d.year)] : []));
  const otherDates = q.dates.filter((d) => d.kind !== 'year');
  interface Found { m: Moment; wall: string | null; name: string }
  const found: Found[] = [];
  for (const assetId of [...notes.keys()].sort(cpCmp)) {
    const asset = assetOf(doc, assetId), data = notes.get(assetId)!;
    if (!asset || !isPictureAsset(asset)) continue;
    const facts = q.dates.length ? dateFactsOf(doc, assetId) : null;
    if (otherDates.length && (!facts || !otherDates.every((d) => dateMatches(facts, d)))) continue;
    const yearByDate = years.map((y) => !!facts && facts.gy === Number(y));
    const clock = clockOf(doc, assetId)!;
    const wall = shownCapture(doc, assetId)?.wall ?? null;
    const nameWords = wordsOf(nameWithoutExtension(asset.name));
    const event = eventForCapture(doc, assetId);
    const eventWords = event ? [...new Set([...wordsOf(eventDisplayName(doc, event, 'he').name), ...wordsOf(eventDisplayName(doc, event, 'en').name)])] : [];
    const inFile = tokens.map((f) => anyWord(ix, f, nameWords) || anyWord(ix, f, eventWords));
    const by = cut(data.producer.model, 128);
    for (const span of data.spans) {
      if (span.state !== 'described') continue;
      const seenWords = [
        ...wordsOf(span.caption?.he ?? ''), ...wordsOf(span.caption?.en ?? ''),
        ...(span.tags?.he ?? []).flatMap(wordsOf), ...(span.tags?.en ?? []).flatMap(wordsOf),
      ];
      const screenWords = (span.text ?? []).flatMap(wordsOf);
      const sources = new Set<MomentSource>();
      let ok = true;
      for (let i = 0; i < tokens.length && ok; i++) {
        const seen = anyWord(ix, tokens[i]!, seenWords), screen = anyWord(ix, tokens[i]!, screenWords);
        if (seen) sources.add('seen');
        if (screen) sources.add('onscreen');
        ok = seen || screen || inFile[i]!;
      }
      for (let y = 0; y < years.length && ok; y++) {
        const screen = screenWords.includes(years[y]!);
        if (screen) sources.add('onscreen');
        ok = screen || yearByDate[y]!;
      }
      if (!ok || !sources.size) continue;
      const times = spanTimes(clock, data.rate, span);
      if (!times) continue;
      const m: Moment = { assetId, start: times.start, end: times.end, sources: NOTE_SOURCE_ORDER.filter((s) => sources.has(s)) };
      const cap = captionIn(span, opts.lang);
      if (cap) m.snippet = cut(cap.text, UNDERSTAND_LIMITS.snippetChars);
      if (by) m.by = by;
      found.push({ m, wall, name: asset.name });
    }
  }
  // one moment per (file, span): the union of its sources; the first snippet in span order
  const merged = new Map<string, Found>();
  for (const f of found) {
    const key = `${f.m.assetId}|${f.m.start ? `${f.m.start.value}/${f.m.start.timescale}` : '-'}|${f.m.end ? `${f.m.end.value}/${f.m.end.timescale}` : '-'}`;
    const prev = merged.get(key);
    if (!prev) { merged.set(key, f); continue; }
    prev.m.sources = NOTE_SOURCE_ORDER.filter((s) => prev.m.sources.includes(s) || f.m.sources.includes(s));
    if (prev.m.snippet === undefined && f.m.snippet !== undefined) prev.m.snippet = f.m.snippet;
  }
  const list = [...merged.values()].sort((a, b) => {
    const spanA = a.m.start !== null ? 0 : 1, spanB = b.m.start !== null ? 0 : 1;
    if (spanA !== spanB) return spanA - spanB;
    if (a.wall !== b.wall) { if (a.wall === null) return 1; if (b.wall === null) return -1; const c = compareWall(a.wall, b.wall); if (c) return c; }
    return cpCmp(a.name, b.name) || cmpTimeOrNull(a.m.start, b.m.start) || cpCmp(a.m.assetId, b.m.assetId) || cmpTimeOrNull(a.m.end, b.m.end);
  });
  return list.slice(0, limit).map((f) => f.m);
}

// ---------------------------------------------------------------- pages (C10)
/**
 * A page's JSON also stays within the characters the agent loop sends of one tool answer (AGENT_LIMITS.toolAnswerChars, 6,000 since
 * 2026-12-01; the rest would need read_more), as well as within pageBytes: whichever is smaller ends the page first.
 */
const PAGE_CHARS = AGENT_LIMITS.toolAnswerChars;
/** An opaque cursor: the next row's index and a tag that binds the kind of page, the asset and the digest the page was made from. */
const cursorTag = (kind: 'notes' | 'shots', assetId: string, digest: string) => sha256Hex(`${kind}|${assetId}|${digest}`).slice(0, 16);
const makeCursor = (kind: 'notes' | 'shots', assetId: string, digest: string, index: number) => `${index}.${cursorTag(kind, assetId, digest)}`;
function readCursor(kind: 'notes' | 'shots', assetId: string, digest: string | null, cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  const m = /^(\d{1,7})\.([0-9a-f]{16})$/.exec(cursor);
  if (!m || digest === null || m[2] !== cursorTag(kind, assetId, digest)) throw new UnderstandRefusal('badCursor');
  return Number(m[1]);
}
function pictureAsset(doc: ProjectDocument, assetId: string): Asset {
  const asset = assetOf(doc, assetId);
  if (!asset) throw new UnderstandRefusal('assetNotFound');
  if (!isPictureAsset(asset)) throw new UnderstandRefusal('noPicture');
  return asset;
}
/** The words said inside [start, end) of the asked asset (transcriptFor: its own transcript or a time-preserving source's), ≤ saidChars. */
function saidIn(doc: ProjectDocument, assetId: string, start: T.RationalTime, end: T.RationalTime): string {
  const tf = transcriptFor(doc, assetId);
  if (!tf) return '';
  const parts: string[] = [];
  for (const seg of (tf.transcript as Transcript).segments) {
    if (seg.words.length) {
      for (const w of seg.words) { const t = T.sub(w.start, tf.offset); if (T.lte(start, t) && T.lt(t, end)) parts.push(w.text.trim()); }
    } else {
      const t = T.sub(seg.start, tf.offset);
      if (T.lte(start, t) && T.lt(t, end)) parts.push(seg.text.trim());
    }
  }
  return cut(parts.filter(Boolean).join(' '), UNDERSTAND_LIMITS.saidChars);
}

/**
 * One page of an asset's notes (describe_clip and GET …/notes; C10): source frames, ONE caption language, said only with withSaid, ended early at pageBytes with `next`.
 *
 * Details of this build: `from`/`to` keep the spans that overlap [from, to) of the asked file's frames; the cursor binds the asset and
 * the pointer's digest (notesFor(doc, assetId).pointer.data), so a cursor made for other notes is UnderstandRefusal('badCursor'). The
 * caption is in `lang` (default `defaultLang`), the other language when the span has none in it (`captionLang` says which); tags in
 * the same language. A page holds at least one row; it ends before the row that would take its JSON past pageBytes or past
 * AGENT_LIMITS.toolAnswerChars characters (what the agent loop sends of one answer). `state` is
 * understandStateOf without a current producer and without a running job (the runtime's status answer knows those two).
 */
export function notesPage(doc: ProjectDocument, assetId: string, data: FootageNotesData | null, q: NotesQuery & { defaultLang: 'he' | 'en' }): NotesPage {
  const asset = pictureAsset(doc, assetId);
  const lang = q.lang ?? q.defaultLang;
  const other: 'he' | 'en' = lang === 'he' ? 'en' : 'he';
  const pointer = notesFor(doc, assetId);
  const digest = data && pointer ? pointer.pointer.data : null;
  const start = readCursor('notes', assetId, digest, q.cursor);
  const limit = Math.min(q.limit ?? UNDERSTAND_LIMITS.pageSpans, UNDERSTAND_LIMITS.maxPageSpans);
  const page: NotesPage = {
    assetId, rate: asset.video ? { num: asset.video.frameRate.num, den: asset.video.frameRate.den } : null,
    state: understandStateOf(doc, assetId, data, null, false),
    by: data ? { model: data.producer.model, describer: data.producer.describer } : null,
    rows: [], next: null, heuristic: true, note: NOTES_NOTE[lang],
  };
  if (!data) return page;
  const clock = clockOf(doc, assetId)!;
  const from = q.from ?? 0, to = q.to ?? Number.MAX_SAFE_INTEGER;
  const envelope = JSON.stringify({ ...page, next: makeCursor('notes', assetId, digest!, 9_999_999) });
  const budget = UNDERSTAND_LIMITS.pageBytes - utf8Bytes(envelope), charBudget = PAGE_CHARS - envelope.length;
  let used = 0, usedChars = 0;
  for (let idx = start; idx < data.spans.length; idx++) {
    const span = data.spans[idx]!;
    const times = spanTimes(clock, data.rate, span);
    if (!times) continue;
    const startFrame = askedFrame(clock, span.start), endFrame = Math.max(startFrame + 1, askedFrame(clock, span.end));
    if (!(endFrame > from && startFrame < to)) continue;
    if (page.rows.length >= limit) { page.next = makeCursor('notes', assetId, digest!, idx); break; }
    const row: NoteRow = { i: span.i, shots: [span.shots[0], span.shots[1]], startFrame, endFrame, keys: span.keys.map((k) => askedFrame(clock, k)), state: span.state };
    if (q.rational && times.start && times.end) { row.start = times.start; row.end = times.end; }
    if (span.why) row.why = span.why;
    if (span.size) row.size = span.size;
    const cap = captionIn(span, lang);
    if (cap) {
      row.caption = cap.text; row.captionLang = cap.lang;
      const o = cap.lang === lang ? span.caption?.[other] : undefined;
      if (q.both && o) row.captionOther = o;
    }
    const tagLang = cap?.lang ?? lang, tagOther: 'he' | 'en' = tagLang === 'he' ? 'en' : 'he';
    const tags = span.tags ? (span.tags[tagLang].length ? span.tags[tagLang] : span.tags[tagOther]) : [];
    if (tags.length) row.tags = [...tags];
    if (span.text?.length) row.text = [...span.text];
    if (q.withSaid && times.start && times.end) { const said = saidIn(doc, assetId, times.start, times.end); if (said) row.said = said; }
    const json = JSON.stringify(row), bytes = utf8Bytes(json) + 1, chars = json.length + 1;
    if (page.rows.length && (used + bytes > budget || usedChars + chars > charBudget)) { page.next = makeCursor('notes', assetId, digest!, idx); break; }
    used += bytes; usedChars += chars;
    page.rows.push(row);
  }
  return page;
}

/**
 * One page of an asset's shots (get_shots; C10): each shot with its first caption (≤ shotCaptionChars) when notes exist.
 *
 * Details of this build: shots come from cutFramesOf (the file's own cuts or a time-preserving source's), times through
 * sourceTimeOfFrame. A video without cuts — and a photo, which has no shots — is `measured: false`; the video's answer carries the
 * hint understand_footage. A page also ends before the row that would take its JSON past AGENT_LIMITS.toolAnswerChars. Captions are given only when the notes were made from the current cuts (data.cuts = cutsDigest of them):
 * a shot's caption is the first described span that covers it, in `lang` (default he, else the other language). The cursor binds
 * the asset and the cuts' digest.
 */
export function shotsPage(doc: ProjectDocument, assetId: string, data: FootageNotesData | null, q: ShotsQuery): ShotsPage {
  const asset = pictureAsset(doc, assetId);
  const rate = asset.video ? { num: asset.video.frameRate.num, den: asset.video.frameRate.den } : null;
  const frames = cutFramesOf(doc, assetId);
  const base: ShotsPage = { assetId, measured: false, method: null, edited: false, rate, total: 0, shots: [], next: null };
  if (!frames) {
    readCursor('shots', assetId, null, q.cursor);
    return asset.video ? { ...base, hint: 'understand_footage' } : base;
  }
  const scenes = sceneCutsFor(doc, assetId)!;
  const origin = own(doc.analyses, scenes.assetId)!.scenes!.origin;
  const digest = cutsDigest(frames);
  const first = readCursor('shots', assetId, digest, q.cursor);
  const limit = Math.min(q.limit ?? UNDERSTAND_LIMITS.shotsPage, UNDERSTAND_LIMITS.maxShotsPage);
  const bounds = [0, ...frames, frameCountOf(asset)];
  const total = bounds.length - 1;
  const lang = q.lang ?? 'he';
  const captions = data && data.cuts === digest ? data.spans : null;
  const shots: ShotRow[] = [];
  const charBudget = PAGE_CHARS - JSON.stringify({ ...base, measured: true, method: origin.method, edited: origin.edited, total, next: makeCursor('shots', assetId, digest, 9_999_999) }).length;
  let usedChars = 0;
  for (let i = first; i < total && shots.length < limit; i++) {
    const row: ShotRow = { i, startFrame: bounds[i]!, endFrame: bounds[i + 1]!, start: norm(sourceTimeOfFrame(asset, bounds[i]!)), end: norm(sourceTimeOfFrame(asset, bounds[i + 1]!)) };
    const span = captions?.find((s) => s.state === 'described' && s.shots[0] <= i && i <= s.shots[1] && captionIn(s, lang));
    if (span) row.caption = cut(captionIn(span, lang)!.text, UNDERSTAND_LIMITS.shotCaptionChars);
    const chars = JSON.stringify(row).length + 1;
    if (shots.length && usedChars + chars > charBudget) break;
    usedChars += chars;
    shots.push(row);
  }
  const nextIndex = first + shots.length;
  return { ...base, measured: true, method: origin.method, edited: origin.edited, total, shots, next: nextIndex < total ? makeCursor('shots', assetId, digest, nextIndex) : null };
}

/**
 * The computed state of an asset (understandContract ASSET_UNDERSTAND_STATES). `currentProducer` null = no describer; `describing` = a job holds it now.
 *
 * Details of this build, in this order: no_picture (sound, a LUT); describing; with notes (`data` given and a pointer that applies):
 * stale_model when a current producer is given and differs from the pointer's, shots_changed when a video's current cut frames do not
 * give the notes' `cuts` digest, partly_failed when any span failed, else described; without notes: shots_pending for a video without
 * cuts, else shots_only (a photo has no shots to measure). RangeError for an asset that is not in the document.
 */
export function understandStateOf(doc: ProjectDocument, assetId: string, data: FootageNotesData | null, currentProducer: string | null, describing: boolean): AssetUnderstandState {
  const asset = assetOf(doc, assetId);
  if (!asset) throw new RangeError(`understandStateOf: ${assetId} is not in the document`);
  if (!isPictureAsset(asset)) return 'no_picture';
  if (describing) return 'describing';
  const n = notesFor(doc, assetId);
  if (n && data) {
    if (currentProducer !== null && n.pointer.producer !== currentProducer) return 'stale_model';
    if (asset.video && cutsDigest(cutFramesOf(doc, n.assetId) ?? []) !== data.cuts) return 'shots_changed';
    return data.spans.some((s) => s.state === 'failed') ? 'partly_failed' : 'described';
  }
  if (asset.video && cutFramesOf(doc, assetId) === null) return 'shots_pending';
  return 'shots_only';
}
