/**
 * «הקלטה» — the dialog, the countdown and the recording bar (wave 8 capture, builder W3). Mounted by ONE pre-pass line in Transport.tsx
 * (CaptureHost, the stage) and one ImportMenu item, both only once CAPTURE_UI_BUILT, so no dead control is shown. Plan §3.6 as cut by the
 * lead (no pause, no «שקט יותר», no latency measurement run):
 *  - a modal dialog on the design system's Dialog (focus trapped, Esc closes and RELEASES every stream) with three radio cards (arrows,
 *    roving tab stop), «קול המחשב» and «מיקרופון», the screen rate 30/60, «ספירה לאחור», the minutes-that-fit line (core
 *    recordingMinutesThatFit over `GET …/imports` room; an estimate; never blocks), «התחלה» (Enter, also from a card);
 *  - the 3-2-1 overlay (Esc cancels: handle.cancelCountdown, every track released, no job row);
 *  - the bar in the stage (role status: time, saved, warnings, «עצירה», «מחיקת ההקלטה»; Esc = stop and keep);
 *  - after the stop the import cards show as usual; when EVERY import job of the session has finished the takes are placed by ONE
 *    `place_recording` through Editor.commit at the playhead frame recorded at start (a voice-over where its anchor says), layout by UI
 *    language for screen + camera, lane names in the UI language, an undo toast (capture.placed).
 * PRIVACY (the lead reads these lines): the engine handle's release() runs on EVERY way out — dialog closed (Esc, backdrop, «ביטול»,
 * «סגירה»), a problem, the countdown cancelled, discard, the take finished, and unmount. Nothing is stored in the page: the bytes go
 * only to the recording routes through the engine's uploader. No keyboard focus is moved from a timer.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Camera, Monitor, MonitorPlay } from 'lucide-react';
import type { Key } from '@pulseframe/i18n';
import type { ImportJobView, VoiceOverPlacement } from '@pulseframe/core';
import { Button, Dialog, Seg, Switch, rovingNext, rovingTabStop, useDir } from '../../ds/index.ts';
import { isolate } from '../../ds/util.tsx';
import { useEditorState } from '../store.ts';
import { type CaptureHandle, type CaptureMode, type CaptureProblem, type CaptureState } from './capture.contract.ts';
import { CAPTURE_MODES, VOICE_OVER_BITS, choiceBitsPerSecond, defaultChoices, interruptedText, minutesFitText, needsReload, mergeSeen, placeArgs, problemText, sessionOutcome, sessionRemainingSeconds, toOptions, viewFromJobRow, waitingLine, type DialogChoices, type Lang } from './capture.logic.ts';
import { captureStrings } from './capture.strings.ts';
import { CAPTURE_TESTIDS as TID } from './capture.testids.ts';
import { onCaptureOpen, type CaptureOpenKind } from './capture.open.ts';
import { ENGINES, browserPorts, proofCountdownSeconds, type VoiceOverHandle, type VoiceOverState } from './capture.wire.ts';
import { captureApi } from './captureApi.ts';
import { api } from '../../api.ts';
import { RecordingBar } from './RecordingBar.tsx';
import './capture.css';

export { CAPTURE_UI_BUILT } from './capture.built.ts';
/** The ImportMenu item's id (ImportHosts.tsx puts it on «הקלטה…»); listed here with the other ids the interface owns. */
export const CAPTURE_MENU_ITEM_ID: string = TID.menuItem;

type Handle = CaptureHandle | VoiceOverHandle;
interface Pending { jobIds: string[]; at: number; lang: Lang; voiceOver: boolean; interruptedAtMs: number | null; transportEnded: boolean; placement: VoiceOverPlacement | null }
type After = { kind: 'none' } | { kind: 'stopping' } | { kind: 'waiting'; done: number; total: number; remaining: number | null } | { kind: 'placing' } | { kind: 'note'; text: string; tone: 'info' | 'warn' };

const ICON: Record<CaptureMode, ReactElement> = {
  screen: <Monitor size={22} strokeWidth={1.75} aria-hidden="true" />, camera: <Camera size={22} strokeWidth={1.75} aria-hidden="true" />, 'screen-camera': <MonitorPlay size={22} strokeWidth={1.75} aria-hidden="true" />,
};
const MODE_KEY: Record<CaptureMode, Key> = { screen: 'capture.screen', camera: 'capture.camera', 'screen-camera': 'capture.screenAndCamera' };

export function CaptureHost(): ReactElement | null {
  const { editor, state, t } = useEditorState();
  const lang: Lang = state.lang;
  const S = captureStrings(lang);
  const engines = ENGINES;
  const [open, setOpen] = useState<CaptureOpenKind | null>(null);
  const [choices, setChoices] = useState<DialogChoices>(() => defaultChoices(state.doc?.settings.frameRate ?? { num: 30, den: 1 }));
  const [cap, setCap] = useState<CaptureState>({ kind: 'idle' });
  const [problem, setProblem] = useState<string | null>(null);
  const [filmMuted, setFilmMuted] = useState(false);
  const [after, setAfter] = useState<After>({ kind: 'none' });
  const [latencyLine, setLatencyLine] = useState<string | null>(null);
  const handleRef = useRef<Handle | null>(null);
  const kindRef = useRef<CaptureOpenKind>('record');
  const atRef = useRef(0);
  const elapsedRef = useRef(0);
  const endedByRef = useRef<string>('stop');
  /** the voice-over engine's own placement of its take (done.placement; lead: one rule, core voiceOverPlacement) */
  const voPlacementRef = useRef<VoiceOverPlacement | null>(null);
  const pending = useRef<Pending | null>(null);
  const seen = useRef(new Map<string, ImportJobView>());
  const reloaded = useRef(new Set<number>());
  const placing = useRef(false);
  const adopted = useRef(new Set<string>());
  const previewRef = useRef<MediaStream | null>(null);
  const [, bump] = useState(0);
  const [polled, setPolled] = useState(0);
  const say = t as (k: Key) => string;

  /** THE release: every stream of the take stopped, whatever way out was taken. Idempotent. */
  const release = useCallback(() => { const h = handleRef.current; handleRef.current = null; try { h?.release(); } catch { /* released already */ } }, []);
  useEffect(() => () => release(), [release]);
  useEffect(() => onCaptureOpen((k) => {
    if (!editor.getState().doc || handleRef.current) return;
    kindRef.current = k; setProblem(null); setAfter({ kind: 'none' }); setCap({ kind: 'idle' }); setOpen(k);
  }), [editor]);

  /** The voice-over engine's own states, shown through the same bar and dialog (W2's VoiceOverState → CaptureState). */
  const onVoState = useCallback((v: VoiceOverState) => {
    if (v.kind === 'recording') { setFilmMuted(v.film === 'muted'); setLatencyLine(say('capture.latencyStated').replace('{ms}', String(v.latencyMs))); }
    if (v.kind === 'done') { endedByRef.current = v.endedBy; voPlacementRef.current = v.placement; onCapState({ kind: 'done', session: v.session, importJobIds: v.importJobId ? [v.importJobId] : [], interrupted: v.interrupted }); return; }
    const m: CaptureState = v.kind === 'idle' ? { kind: 'idle' } : v.kind === 'preparing' ? { kind: 'asking' } : v.kind === 'ready' ? { kind: 'ready', previews: { camera: null } } : v.kind === 'countdown' ? { kind: 'countdown', left: v.left }
      : v.kind === 'recording' ? { kind: 'recording', elapsedMs: v.elapsedMs, savedBytes: v.savedBytes, backlogBytes: v.backlogBytes, warnings: v.warnings } : v.kind === 'finishing' ? { kind: 'finishing', takes: [] } : { kind: 'failed', problem: v.problem };
    onCapState(m);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const onCapState = useCallback((s: CaptureState) => {
    setCap(s);
    if (s.kind === 'recording') elapsedRef.current = s.elapsedMs;
    if (s.kind === 'ready') previewRef.current = s.previews.camera;
    if (s.kind === 'failed') { setProblem(problemText(s.problem, say, lang, { elapsedMs: elapsedRef.current })); release(); setOpen((o) => o ?? kindRef.current); }
    if (s.kind === 'done') adopt(s.importJobIds, s.interrupted, endedByRef.current);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The session's import jobs, from `stop()` or from a take the engine ended itself (a voice-over's transport change). Once per take. */
  function adopt(jobIds: string[], interrupted: boolean, endedBy = 'stop'): void {
    const key = jobIds.join('|');
    if (adopted.current.has(key)) return; // `stop()` and the engine's own `done` both report the same take
    if (!jobIds.length) { release(); setOpen(null); setAfter({ kind: 'note', text: S.nothingToPlace, tone: 'warn' }); return; }
    adopted.current.add(key);
    const voiceOver = kindRef.current === 'voice-over';
    pending.current = { jobIds, at: atRef.current, lang, voiceOver, interruptedAtMs: interrupted ? elapsedRef.current : null, transportEnded: endedBy === 'transport', placement: voiceOver ? voPlacementRef.current : null };
    placing.current = false; seen.current.clear(); reloaded.current.clear();
    release(); setOpen(null);
    setAfter({ kind: 'waiting', done: 0, total: jobIds.length, remaining: null });
    bump((n) => n + 1);
  }

  async function begin(): Promise<void> {
    const kind = kindRef.current;
    setProblem(null);
    if (!editor.getState().doc) return;
    atRef.current = editor.frame; endedByRef.current = 'stop'; voPlacementRef.current = null; pending.current = null; elapsedRef.current = 0; previewRef.current = null;
    try {
      if (kind === 'record') {
        const cd = proofCountdownSeconds();
        const h = engines.createCapture(browserPorts(onCapState), { projectId: editor.getState().doc!.id, ...(cd !== undefined ? { countdownSeconds: cd } : {}) });
        handleRef.current = h;
        await h.prepare(toOptions(choices));
        await h.start();
      } else {
        const player = editor.player;
        if (!player) { setProblem(say('capture.notBuilt')); return; }
        const bp = browserPorts(onCapState);
        const h = engines.createVoiceOver({ player, play: () => player.play(), pause: () => player.pause(), frameRate: () => editor.getState().doc!.settings.frameRate, getUserMedia: bp.getUserMedia, api: captureApi, projectId: editor.getState().doc!.id, now: bp.now, onState: onVoState, ...(bp.test ? { test: bp.test } : {}), ...(proofCountdownSeconds() !== undefined ? { countdownSeconds: proofCountdownSeconds()! } : {}) });
        handleRef.current = h;
        await h.prepare();
        h.setFilm(filmMuted ? 'muted' : 'normal');
        await h.start();
      }
    } catch (e) {
      // the engine reports its own failed state; a throw it did not report still frees everything and says why
      if (handleRef.current) { release(); setProblem((p) => p ?? (e instanceof Error && e.message ? e.message : say('capture.notBuilt'))); }
    }
  }
  const cancelCountdown = useCallback(() => { try { handleRef.current?.cancelCountdown(); } finally { release(); setOpen(null); setCap({ kind: 'idle' }); } }, [release]);
  const stop = useCallback(async () => {
    const h = handleRef.current;
    if (!h || pending.current) return;
    endedByRef.current = 'stop'; setAfter({ kind: 'stopping' });
    try { const r = await h.stop(); if (r && 'importJobIds' in r) adopt(r.importJobIds, false); else if (r && r.importJobId) { voPlacementRef.current = r.placement; adopt([r.importJobId], r.interrupted, 'stop'); } else if (r === null) adopt([], false); }
    catch { release(); setAfter({ kind: 'note', text: S.importFailed, tone: 'warn' }); }
    if (kindRef.current === 'voice-over' && editor.player?.playing) editor.player.pause();
  }, [editor, release, S.importFailed]); // eslint-disable-line react-hooks/exhaustive-deps
  const discard = useCallback(async () => {
    const h = handleRef.current;
    try { await h?.discard(); } catch { /* the server could not be reached: the tracks are released all the same */ }
    release(); setOpen(null); setCap({ kind: 'idle' }); setAfter({ kind: 'none' });
  }, [release]);
  const closeDialog = useCallback(() => { release(); setOpen(null); setCap({ kind: 'idle' }); setProblem(null); }, [release]);

  const phase = cap.kind;
  // Esc: while counting down it cancels; while recording it stops and keeps (capture phase so the editor's own Esc never sees it)
  useEffect(() => {
    if (phase !== 'countdown' && phase !== 'recording') return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (phase === 'countdown') cancelCountdown(); else void stop();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [phase, cancelCountdown, stop]);

  // after the stop: wait for every import job of the session, then place once
  const jobs = state.imports.jobs;
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    for (const j of jobs) if (p.jobIds.includes(j.jobId)) seen.current.set(j.jobId, mergeSeen(seen.current.get(j.jobId), j));
    const doc = state.doc;
    if (!doc || placing.current) return;
    if (needsReload(p.jobIds, seen.current, doc)) { const n = Object.keys(doc.assets).length; if (!reloaded.current.has(n)) { reloaded.current.add(n); void editor.load(doc.id).catch(() => undefined); } return; }
    const out = sessionOutcome(p.jobIds, seen.current, doc);
    if (out.state === 'waiting') { const remaining = sessionRemainingSeconds(p.jobIds, seen.current); setAfter((a) => (a.kind === 'waiting' && a.done === out.done && a.total === out.total && a.remaining === remaining ? a : { kind: 'waiting', done: out.done, total: out.total, remaining })); return; }
    placing.current = true;
    pending.current = null;
    setAfter({ kind: 'placing' });
    void (async () => {
      const plan = placeArgs(out.takes, p.at, doc.settings.frameRate, p.lang, undefined, p.placement);
      const failedNote = out.failed || out.missingRecord ? S.importFailed : '';
      if (!plan) { setAfter({ kind: 'note', text: [S.nothingToPlace, failedNote].filter(Boolean).join('. '), tone: 'warn' }); return; }
      let r = null;
      try { r = await editor.commit([{ op: 'place_recording', args: plan.args }], 'Place recording'); } catch { r = null; }
      if (!r || r.committed === false) { setAfter({ kind: 'note', text: S.placeFailed, tone: 'warn' }); return; }
      const pip = plan.args.layoutId ? S.layoutCorner : '';
      const lines = [pip, p.interruptedAtMs !== null ? interruptedText(say, p.interruptedAtMs) : '', p.transportEnded ? say('capture.transportEnded') : '', failedNote].filter(Boolean);
      editor.notify({ kind: 'undo', title: say('capture.placed').replace(/\s·\s(ביטול|Undo)\s*$/, ''), ...(lines.length ? { body: lines.join('. ') } : {}), ...(r.transactionId ? { undoes: r.transactionId } : {}) });
      setAfter({ kind: 'none' });
    })();
  }, [jobs, state.doc, state.revision, pending.current, polled]); // eslint-disable-line react-hooks/exhaustive-deps
  // a lingering ready card leaves the list after a few seconds: ask for the list while the session waits so no finished job is missed
  useEffect(() => {
    if (after.kind !== 'waiting') return;
    const id = setInterval(() => { void editor.imports.refresh().catch(() => undefined); }, 3000);
    // and each of the session's import jobs from its job row: the card list leaves out finished jobs (integrator, after the first run)
    const rows = setInterval(() => {
      const p = pending.current;
      if (!p) return;
      void Promise.all(p.jobIds.map(async (jobId) => {
        const v = viewFromJobRow(jobId, await api.job(jobId).catch(() => null));
        if (v && seen.current.get(jobId)?.state !== v.state) { seen.current.set(jobId, mergeSeen(seen.current.get(jobId), v)); return true; }
        return false;
      })).then((changed) => { if (changed.some(Boolean)) setPolled((n) => n + 1); });
    }, 1500);
    return () => { clearInterval(id); clearInterval(rows); };
  }, [after.kind, editor]);

  const dialogOpen = open !== null && (phase === 'idle' || phase === 'asking' || phase === 'ready' || phase === 'failed');
  const preview = cap.kind === 'ready' ? cap.previews.camera : null;
  return (
    <>
      {dialogOpen && <CaptureDialogBody lang={lang} say={say} kind={open!} choices={choices} setChoices={setChoices} busy={phase === 'asking' || phase === 'ready'} problem={problem} preview={preview} onStart={() => void begin()} onClose={closeDialog} filmMuted={filmMuted} setFilmMuted={setFilmMuted} />}
      {phase === 'countdown' && <Countdown lang={lang} left={cap.kind === 'countdown' ? cap.left : 0} preview={previewRef.current} />}
      {phase === 'recording' && cap.kind === 'recording' && (
        <RecordingBar lang={lang} say={say} variant={kindRef.current === 'voice-over' ? 'voice-over' : 'record'} rec={cap} stopping={after.kind === 'stopping'} onStop={() => void stop()} onDiscard={() => void discard()}
          filmMuted={filmMuted} onFilmMuted={(m) => { setFilmMuted(m); try { (handleRef.current as VoiceOverHandle | null)?.setFilm?.(m ? 'muted' : 'normal'); } catch { /* the engine applies it per session */ } }}
          latencyLine={latencyLine} echoLine={kindRef.current === 'voice-over' ? say('capture.echo') : null} />
      )}
      {phase === 'finishing' && <div className="pf-cap-after" role="status" data-state="stopping">{S.stopping}</div>}
      {phase !== 'recording' && phase !== 'finishing' && after.kind !== 'none' && <AfterLine after={after} S={S} say={say} />}
    </>
  );
}

function AfterLine({ after, S, say }: { after: After; S: ReturnType<typeof captureStrings>; say: (k: Key) => string }): ReactElement | null {
  if (after.kind === 'none') return null;
  const text = after.kind === 'stopping' ? S.stopping : after.kind === 'placing' ? S.placing : after.kind === 'waiting' ? waitingLine(say, S.waitingFiles, after.done, after.total, after.remaining) : after.text;
  return <div className="pf-cap-after" role="status" data-state={after.kind} data-tone={after.kind === 'note' ? after.tone : 'info'}>{isolate(text)}</div>;
}

function Countdown({ lang, left, preview }: { lang: Lang; left: number; preview: MediaStream | null }): ReactElement {
  const S = captureStrings(lang);
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { const v = video.current; if (v) v.srcObject = preview; return () => { if (v) v.srcObject = null; }; }, [preview]);
  return (
    <div className="pf-cap-countdown" role="alert" aria-label={S.countdownAria(left)} data-testid={TID.countdown} data-left={left}>
      {preview && <video ref={video} className="pf-cap-countdown-video" autoPlay muted playsInline data-testid={TID.preview} aria-label={S.previewLabel} />}
      <span className="pf-cap-count num" aria-hidden="true">{left}</span>
      <span className="pf-cap-esc">{S.escCancels}</span>
      <span className="pf-sr">{S.countdownAria(left)}</span>
    </div>
  );
}

interface BodyProps {
  lang: Lang; say: (k: Key) => string; kind: CaptureOpenKind; choices: DialogChoices; setChoices(c: DialogChoices): void; busy: boolean; problem: string | null; preview: MediaStream | null;
  onStart(): void; onClose(): void; filmMuted: boolean; setFilmMuted(m: boolean): void;
}
function CaptureDialogBody({ lang, say, kind, choices, setChoices, busy, problem, preview, onStart, onClose, filmMuted, setFilmMuted }: BodyProps): ReactElement {
  const { editor, state } = useEditorState();
  const S = captureStrings(lang);
  const dir = useDir();
  const voice = kind === 'voice-over';
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [roomAsked, setRoomAsked] = useState(false);
  useEffect(() => { let live = true; void editor.imports.refresh().catch(() => undefined).then(() => { if (live) setRoomAsked(true); }); return () => { live = false; }; }, [editor]);
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { const v = video.current; if (v) v.srcObject = preview; return () => { if (v) v.srcObject = null; }; }, [preview]);

  const room = state.imports.room;
  // the voice-over is the microphone alone: its minutes are the voice's, never a picture's
  const minutes = !room && !roomAsked ? S.roomChecking : minutesFitText(room, voice ? VOICE_OVER_BITS : choiceBitsPerSecond(choices), say);
  const active = Math.max(0, CAPTURE_MODES.indexOf(choices.mode));
  const stop = rovingTabStop(active, CAPTURE_MODES.length, []);
  const onCardKey = (e: KeyboardEvent, i: number) => {
    if (e.key === 'Enter') { e.preventDefault(); onStart(); return; }
    const to = rovingNext(i, e.key, { count: CAPTURE_MODES.length, dir });
    if (to === null) return;
    e.preventDefault(); refs.current[to]?.focus(); setChoices({ ...choices, mode: CAPTURE_MODES[to]! });
  };
  const camera = choices.mode === 'camera';
  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>{S.cancel}</Button>
      <Button variant="primary" data-testid={TID.start} busy={busy} onClick={onStart}>{say('capture.start')}</Button>
    </>
  );
  return (
    <Dialog open onClose={onClose} title={voice ? S.voiceOverTitle : S.dialogTitle} size="md" closeLabel={S.close} footer={footer} testId={TID.dialog} className="pf-cap-dialog">
      <div className="pf-cap-body" data-state={busy ? 'asking' : problem ? 'problem' : 'idle'}>
        {voice ? (
          <>
            <p className="pf-cap-muted">{S.voiceOverIntro}</p>
            <Switch label={S.filmWhileLabel + ': ' + say('capture.filmMuted')} checked={filmMuted} onChange={setFilmMuted} />
          </>
        ) : (
          <>
            <div role="radiogroup" aria-label={S.modeLabel} className="pf-cap-modes">
              {CAPTURE_MODES.map((m, i) => (
                <button key={m} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={choices.mode === m} tabIndex={i === stop ? 0 : -1} data-autofocus={i === stop ? '' : undefined} className="pf-cap-mode" data-testid={TID.mode(m)}
                  onClick={() => setChoices({ ...choices, mode: m })} onKeyDown={(e) => onCardKey(e, i)}>
                  {ICON[m]}
                  <b>{say(MODE_KEY[m])}</b>
                  <span>{S.modeHint[m]}</span>
                </button>
              ))}
            </div>
            <div className="pf-cap-opts">
              {/* computer sound belongs to the screen: in camera mode the switch is not shown (a disabled switch's dim label failed the contrast audit) */}
              {!camera && <Switch label={say('capture.computerSound')} checked={choices.computerSound} onChange={(v) => setChoices({ ...choices, computerSound: v })} testId={TID.computerSound} />}
              <Switch label={say('capture.microphone')} checked={choices.microphone} onChange={(v) => setChoices({ ...choices, microphone: v })} testId={TID.microphone} />
              <Switch label={say('capture.countdown')} checked={choices.countdown} onChange={(v) => setChoices({ ...choices, countdown: v })} testId={TID.countdownSwitch} />
              <div className="pf-cap-rate" data-testid={TID.rate}>
                <span className="pf-cap-label">{S.rateLabel}</span>
                <Seg label={S.rateLabel} size="sm" value={String(choices.rate)} onChange={(v) => setChoices({ ...choices, rate: v === '60' ? 60 : 30 })}
                  options={[{ value: '30', label: S.rate(30), disabled: camera }, { value: '60', label: S.rate(60), disabled: camera }]} />
              </div>
            </div>
            {choices.mode !== 'screen' && (
              <div className="pf-cap-preview" aria-label={S.previewLabel}>
                <video ref={video} autoPlay muted playsInline data-testid={TID.preview} aria-label={S.previewLabel} hidden={!preview} />
                {!preview && <p className="pf-cap-muted">{S.previewOff}</p>}
              </div>
            )}
          </>
        )}
        <p className="pf-cap-fit" data-testid={TID.minutesFit}>{isolate(minutes)}</p>
        {busy && <p className="pf-cap-muted" role="status">{S.askingBrowser}</p>}
        <p className="pf-cap-problem" role={problem ? 'alert' : undefined} data-testid={TID.problem} hidden={!problem}>{problem}</p>
      </div>
    </Dialog>
  );
}
export type { CaptureProblem };
