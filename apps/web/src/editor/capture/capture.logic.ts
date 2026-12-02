/**
 * «הקלטה» — the interface's pure logic (wave 8 capture, builder W3): the dialog's choices and the bitrate they size, the
 * minutes-that-fit line (core recordingMinutesThatFit over `GET …/imports` room; an estimate, never blocks), the words of every
 * problem, the bar's numbers, and — the part that matters — turning the import jobs of one session into ONE `place_recording` call
 * (savedJob pattern of story.logic.ts): which jobs are done, which takes they hold (from the asset's recording record, as the recording
 * page reported it), the frame they start at, the layout by UI language, the lane names. Nothing here fabricates a number; every
 * time is a rational. No I/O; the placement functions are injected (core's, until W1's bodies are merged a labelled stand-in in tests).
 */
import { dictionaries, type Key } from '@pulseframe/i18n';
import * as T from '@pulseframe/time';
import {
  CAPTURE_LANE_NAMES, RECORDING_LIMITS, recordingMinutesThatFit, takesPlacement, voiceOverFromAnchor,
  type ImportJobView, type ImportRoom, type PlaceRecordingArgs, type PlaceRecordingTake, type ProjectDocument, type RecordingKind, type RecordingRecord, type TakeTiming, type TakesPlacement, type VoiceOverPlacement,
} from '@pulseframe/core';
import type { CaptureMode, CaptureOptions, CaptureProblem, CaptureState } from './capture.contract.ts';

export type Lang = 'he' | 'en';
export const CAPTURE_MODES: readonly CaptureMode[] = ['screen', 'camera', 'screen-camera'];

// ------------------------------------------------------------------------------------------------------------------ the choices
export interface DialogChoices { mode: CaptureMode; rate: 30 | 60; computerSound: boolean; microphone: boolean; countdown: boolean }
/** The screen rate offered first: the project's own when it is exactly 30 or 60, else 30. */
export function defaultScreenRate(rate: { num: number; den: number }): 30 | 60 {
  return rate.den === 1 && (rate.num === 30 || rate.num === 60) ? rate.num : 30;
}
export const defaultChoices = (projectRate: { num: number; den: number }): DialogChoices => ({ mode: 'screen', rate: defaultScreenRate(projectRate), computerSound: false, microphone: true, countdown: true });
export const toOptions = (c: DialogChoices): CaptureOptions => ({ mode: c.mode, rate: c.rate, computerSound: c.mode !== 'camera' && c.computerSound, microphone: c.microphone, countdown: c.countdown });
/** The takes a choice makes (the screen file, the camera file, the microphone's own WAV): the sum of their asked bitrates sizes the estimate. */
export function takeKinds(c: Pick<DialogChoices, 'mode' | 'microphone'>): RecordingKind[] {
  const out: RecordingKind[] = c.mode === 'screen' ? ['screen'] : c.mode === 'camera' ? ['camera'] : ['screen', 'camera'];
  if (c.microphone) out.push('voice');
  return out;
}
export function choiceBitsPerSecond(c: Pick<DialogChoices, 'mode' | 'microphone' | 'rate'>): number {
  const b = RECORDING_LIMITS.bitsPerSecond;
  return takeKinds(c).reduce((s, k) => s + (k === 'screen' ? (c.rate === 60 ? b.screen60 : b.screen30) : k === 'camera' ? b.camera : b.voice48k), 0);
}
/** The minutes-that-fit sentence: i18n capture.minutesFit, or capture.minutesUnknown when neither the disk nor a ceiling can be read (never a guess). */
export function minutesFitText(room: ImportRoom | null, bitsPerSecond: number, say: (k: Key) => string): string {
  const n = room ? recordingMinutesThatFit(room, bitsPerSecond) : null;
  return n === null ? say('capture.minutesUnknown') : say('capture.minutesFit').replace('{n}', String(n));
}
/** Why the voice-over cannot start now (an i18n key), or null when it can: it plays the film, so an empty timeline has nothing to record against. */
export const voiceOverBlocked = (hasDoc: boolean, duration: T.RationalTime | undefined): 'capture.noDocument' | 'capture.nothingToPlay' | null =>
  (!hasDoc ? 'capture.noDocument' : !duration || T.isZero(duration) || T.isNegative(duration) ? 'capture.nothingToPlay' : null);
/** Voice-over asks for the microphone only; the film plays out loud unless muted. */
export const VOICE_OVER_BITS = RECORDING_LIMITS.bitsPerSecond.voice48k;

// ------------------------------------------------------------------------------------------------------------------ words
const has = (k: string): k is Key => k in dictionaries.he;
/** The sentence of a problem (capture.* and the route codes' error.code.*); numbers and names go in as given, never as a verdict. */
export function problemText(p: CaptureProblem, say: (k: Key) => string, lang: Lang, o: { elapsedMs?: number } = {}): string {
  switch (p.kind) {
    case 'denied': return say('capture.denied').replace('{what}', lang === 'en' ? say(p.what === 'screen' ? 'capture.screen' : p.what === 'camera' ? 'capture.camera' : 'capture.microphone').toLowerCase() : say(p.what === 'screen' ? 'capture.screen' : p.what === 'camera' ? 'capture.camera' : 'capture.microphone'));
    case 'busy': return say('capture.busy');
    case 'no-device': { const w = say(p.what === 'screen' ? 'capture.screen' : p.what === 'camera' ? 'capture.camera' : 'capture.microphone'); return say('capture.noDevice').replace('{what}', lang === 'en' ? w.toLowerCase() : w); }
    case 'no-codec': return say('capture.noCodec');
    case 'insecure': return say('capture.insecure');
    case 'no-api': return say('capture.noApi');
    case 'no-computer-sound': return say('capture.noComputerSound');
    case 'backlog-warn': return say('capture.backlogWarn');
    case 'backlog-stop': return say('capture.backlogStop');
    case 'cap-reached': return say('capture.capReached');
    case 'disk-full': return say('capture.diskFull');
    case 'server': { const k = `error.code.${p.code}`; return has(k) ? say(k) : p.message; }
    default: { // a problem kind the engine added later (e.g. no_device): its own sentence, else the code, never a blank
      const o = p as { kind?: string; message?: string }; const k = `capture.${o.kind}`;
      return o.message ?? (o.kind && has(k) ? say(k) : o.kind ?? say('capture.notBuilt'));
    }
  }
}
/** «ההקלטה נקטעה; מה שהגיע עד {time} נשמר.» */
export const interruptedText = (say: (k: Key) => string, elapsedMs: number): string => say('capture.interrupted').replace('{time}', formatClock(elapsedMs));
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}
/** Bytes as KB / MB / GB with one decimal (a count the bar shows, labelled by its unit; decimal point as typed, the bar isolates it). */
export function formatBytes(n: number): string {
  const b = Math.max(0, n);
  if (b < 1024 ** 2) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
}
/** «מקליט {time} · נשמר {size}» for the bar's accessible name. */
export const barLine = (say: (k: Key) => string, elapsedMs: number, savedBytes: number): string => say('capture.recordingBar').replace('{time}', formatClock(elapsedMs)).replace('{size}', formatBytes(savedBytes));
/** The warnings of the bar: each problem once, in order, with its words. */
export function barWarnings(state: Extract<CaptureState, { kind: 'recording' }>, say: (k: Key) => string, lang: Lang): { key: string; text: string }[] {
  const seen = new Set<string>(), out: { key: string; text: string }[] = [];
  for (const w of state.warnings) {
    const key = w.kind === 'server' ? `server:${w.code}` : w.kind === 'denied' ? `denied:${w.what}` : w.kind;
    if (!seen.has(key)) { seen.add(key); out.push({ key, text: problemText(w, say, lang) }); }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------------ the session's jobs
/** One take of the session as the document knows it: from the asset's record (as the recording page reported it), never from the file name. */
export interface SessionTake { jobId: string; assetId: string; kind: RecordingKind; startOffsetUs: number; duration: T.RationalTime; voiceOver?: NonNullable<RecordingRecord['voiceOver']>; interrupted: boolean }
export type SessionOutcome =
  | { state: 'waiting'; done: number; total: number }
  /** every job is finished; `takes` are the ones that reached the library (`failed` counts the others: named on the toast, never hidden) */
  | { state: 'ready'; takes: SessionTake[]; failed: number; missingRecord: number };
/** Maps a ready job to its take, or null when the asset is not in the document yet / carries no recording record. */
function takeOf(job: ImportJobView, doc: ProjectDocument): SessionTake | 'no-asset' | 'no-record' {
  const a = job.assetId ? doc.assets[job.assetId] : undefined;
  if (!a) return 'no-asset';
  const rec = a.provenance.upload?.recording;
  if (!rec) return 'no-record';
  return { jobId: job.jobId, assetId: a.id, kind: rec.kind, startOffsetUs: rec.startOffsetUs, duration: a.duration, ...(rec.voiceOver ? { voiceOver: rec.voiceOver } : {}), interrupted: rec.interrupted === true };
}
/**
 * The state of the session's import jobs. `seen` is what the card list showed of each job while it lingered (a ready job leaves the list
 * after a few seconds): the caller keeps the last view of each job id it saw, so a finished job is never lost to the linger timer.
 * Waiting until EVERY job is finished (ready, failed or canceled) AND every ready job's asset is in the document.
 */
export function sessionOutcome(jobIds: readonly string[], seen: ReadonlyMap<string, ImportJobView>, doc: ProjectDocument): SessionOutcome {
  const takes: SessionTake[] = [];
  let failed = 0, missingRecord = 0, done = 0;
  for (const id of jobIds) {
    const j = seen.get(id);
    if (!j) continue;
    if (j.state === 'failed' || j.state === 'canceled') { failed++; done++; continue; }
    if (j.state !== 'ready') continue;
    const t = takeOf(j, doc);
    if (t === 'no-asset') continue; // the document has not loaded the asset yet
    done++;
    if (t === 'no-record') missingRecord++; else takes.push(t);
  }
  return done < jobIds.length ? { state: 'waiting', done, total: jobIds.length } : { state: 'ready', takes, failed, missingRecord };
}
/**
 * The conform time left of a session (W1's ImportJobView.remainingSeconds: measured from ffmpeg's speed, «לפי הקצב עד עכשיו»): the most
 * any unfinished job of the session reports, or null when none reports one (never a guess).
 */
export function sessionRemainingSeconds(jobIds: readonly string[], seen: ReadonlyMap<string, ImportJobView>): number | null {
  let most: number | null = null;
  for (const id of jobIds) {
    const j = seen.get(id);
    if (!j || j.state === 'ready' || j.state === 'failed' || j.state === 'canceled') continue;
    if (typeof j.remainingSeconds === 'number' && Number.isFinite(j.remainingSeconds) && j.remainingSeconds >= 0) most = Math.max(most ?? 0, j.remainingSeconds);
  }
  return most;
}
/** The line while the session's files are saved and converted: n/m, the measured time left when the server reports one, and that the take is safe on disk. */
export function waitingLine(say: (k: Key) => string, waitingFiles: string, done: number, total: number, remainingSeconds: number | null): string {
  const parts = [`${waitingFiles} (${done}/${total})`];
  if (remainingSeconds !== null) parts.push(remainingSeconds < 60 ? say('capture.remainingShort') : say('capture.remaining').replace('{n}', String(Math.max(1, Math.round(remainingSeconds / 60)))));
  parts.push(say('capture.savedOnDisk'));
  return parts.join(' · ');
}
/**
 * How a session's import job ended, from its job row (GET /jobs/:id; integrator, after the first browser run): the import cards list only
 * open and failed jobs, and a recording's import job was not uploaded by this tab, so its finish can be missed by the card list. A view
 * with only what sessionOutcome reads (state, assetId), or null while the job is still open (the card list says how far it is).
 */
export function viewFromJobRow(jobId: string, row: { status?: unknown; output?: unknown } | null | undefined): ImportJobView | null {
  const status = row?.status;
  const assetId = (row?.output as { assetId?: unknown } | null | undefined)?.assetId;
  const state: ImportJobView['state'] | null = status === 'succeeded' ? (typeof assetId === 'string' ? 'ready' : null) : status === 'failed' ? 'failed' : status === 'canceled' ? 'canceled' : null;
  if (!state) return null;
  return { jobId, projectId: '', name: '', byteSize: 0, via: 'browser', state, waitingFor: null, percent: null, queuePosition: null, reasons: [], assetId: state === 'ready' ? (assetId as string) : null, deduplicated: false, error: null, batchId: null, dropId: null, retryOf: null, attempt: 1, createdAt: '', updatedAt: '' } as ImportJobView;
}
/** A finished view never goes back to an open one (a list answer older than the job row). */
export const mergeSeen = (old: ImportJobView | undefined, next: ImportJobView): ImportJobView => {
  const done = (j: ImportJobView) => j.state === 'ready' || j.state === 'failed' || j.state === 'canceled';
  return old && done(old) && !done(next) ? old : next;
};
/** True when a ready job's asset is missing from the document (the caller reloads the document once). */
export const needsReload = (jobIds: readonly string[], seen: ReadonlyMap<string, ImportJobView>, doc: ProjectDocument): boolean =>
  jobIds.some((id) => { const j = seen.get(id); return !!j && j.state === 'ready' && !!j.assetId && !doc.assets[j.assetId]; });

// ------------------------------------------------------------------------------------------------------------------ placement
export interface PlaceDeps { takesPlacement(takes: readonly TakeTiming[], at: number, rate: T.Rate): TakesPlacement }
export const CORE_PLACE: PlaceDeps = { takesPlacement };
/** The layout of one screen with one camera: the window sits in the corner the language ends at. */
export const layoutFor = (lang: Lang): 'layout.pip-bottom-left' | 'layout.pip-bottom-right' => (lang === 'he' ? 'layout.pip-bottom-left' : 'layout.pip-bottom-right');
export interface PlacePlan { args: PlaceRecordingArgs; skipped: { assetId: string; why: string }[] }
/**
 * The `place_recording` call of a finished session, or null when no take can be placed. A voice-over (a take with `voiceOver`) lands where
 * its anchor says (core voiceOverFromAnchor, or the engine's done.placement of that same anchor), ignoring the playhead; every other session starts at `at` (the playhead frame recorded at start) and is aligned by the
 * takes' start offsets (takesPlacement). Screen + camera together get the layout of the UI language; lane names in the UI language.
 */
export function placeArgs(takes: readonly SessionTake[], at: number, rate: T.Rate, lang: Lang, deps: PlaceDeps = CORE_PLACE, voicePlacement: VoiceOverPlacement | null = null): PlacePlan | null {
  if (!takes.length) return null;
  const placed: PlaceRecordingTake[] = [];
  const skipped: PlacePlan['skipped'] = [];
  const voiceOver = takes.filter((t) => t.kind === 'voice' && t.voiceOver);
  const rest = takes.filter((t) => !(t.kind === 'voice' && t.voiceOver));
  for (const v of voiceOver) {
    // the engine's own placement of this take (done.placement) when it is the take's anchor; else the same core rule from the record
    const anchor = v.voiceOver!.anchor;
    const { start, sourceIn } = voicePlacement && T.eq(voicePlacement.anchor, anchor) ? voicePlacement : voiceOverFromAnchor(anchor, rate);
    placed.push({ assetId: v.assetId, role: 'voice', start, sourceIn });
  }
  if (rest.length) {
    const r = deps.takesPlacement(rest.map((t) => ({ assetId: t.assetId, role: t.kind, startOffsetUs: t.startOffsetUs, duration: t.duration })), at, rate);
    placed.push(...r.takes);
    skipped.push(...r.skipped);
  }
  if (!placed.length) return null;
  const screens = placed.filter((t) => t.role === 'screen').length, cameras = placed.filter((t) => t.role === 'camera').length;
  const args: PlaceRecordingArgs = { takes: placed, ...(screens === 1 && cameras === 1 ? { layoutId: layoutFor(lang) } : {}), laneNames: { ...CAPTURE_LANE_NAMES[lang] } };
  return { args, skipped };
}
