/**
 * «הצעות סאונד» — the card in the Sound tab (wave 8 sounddesign, builder W3). Mounted by ONE pre-pass line as the first section of
 * SoundPanel, only once SOUND_DESIGN_UI_BUILT. Plan §3.6 as corrected by verify C4–C6, C10–C12 and the re-decision of 2026-12-02: in
 * open mode a sound not heard in the booth may be added and is marked «לא הושמע»; guarded mode does not offer it.
 *
 * What it does: the ten sounds as tiles (▶ through the booth's own audio route, `played` from x-pf-content-sha256, «טוב»/«לא טוב»
 * only); the list in time order (tick, listen in place on a ghost document, «החליפו», −6 dB, «לא כאן»); «הוסרו ביד» with «הציעו שוב»;
 * kept rows; the footer with «קבלו הכול (n)». Nothing here says a sound fits or is good: a row says what the sound is and where it goes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactElement } from 'react';
import { Play, Square } from 'lucide-react';
import { findClip, type BoothItemView, type SoundDesignPlanView, type SoundDesignSfxId, type SoundDesignSoundRow, type SoundDesignSoundsView } from '@pulseframe/core';
import { dictionaries, type Lang } from '@pulseframe/i18n';
import { ApiFailure, api } from '../../api.ts';
import { Button } from '../../ds/index.ts';
import { useEditorState } from '../store.ts';
import { sayFailure } from '../sayFailure.ts';
import { isOwnerActor } from '../library/library.logic.ts';
import { AudioCard, type AudioControl } from '../booth/AudioCard.tsx';
import { answerBody } from '../booth/booth.logic.ts';
import { openBooth, readVolume, writeVolume } from '../booth/booth.state.ts';
import { makeSay } from '../booth/booth.strings.ts';
import { SEND_TESTIDS } from '../send/send.testids.ts';
import { soundDesignApi } from './soundDesignApi.ts';
import { SOUND_DESIGN_TESTIDS as TID } from './sounddesign.testids.ts';
import { SOUND_DESIGN_UI_BUILT, soundDesignReveal } from './sounddesign.state.ts';
import { soundDesignStrings } from './sounddesign.strings.ts';
import {
  LISTEN_MS, applyBody, againBody, buildGhost, buildRows, emptyChoices, frameOf, isBad, listenFrom, needsAnswer, noTranscriptLine, readNotHere, replaceChoices,
  soundName, stripVisible, tickedCount, timecodeOf, transitionNameOf, writeNotHere, type Choices, type Row,
} from './sounddesign.logic.ts';
import './sounddesign.css';

/** True once W3 has built the card (the mount, the test ids test and the proof read it). */
export { SOUND_DESIGN_UI_BUILT };

type Say = ReturnType<typeof soundDesignStrings>;
const fillN = (text: string, n: number): string => text.replace('{n}', String(n));

// ------------------------------------------------------------------------------------------------------------------ one sound to answer
/** ▶ (the booth's AudioCard, which hands `played` back) and «טוב» / «לא טוב». Used by a tile and by an alternative that is not ok yet. */
function SoundAnswer({ lang, row, view, S, autoPlay, onAnswered }: { lang: Lang; row: SoundDesignSoundRow; view: BoothItemView | undefined; S: Say; autoPlay: boolean; onAnswered: () => void }): ReactElement {
  const say = useMemo(() => makeSay(lang), [lang]);
  const [volume, setVolume] = useState<number>(readVolume);
  const [played, setPlayed] = useState<string | null>(null);
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const control = useRef<AudioControl | null>(null) as MutableRefObject<AudioControl | null>;
  useEffect(() => { if (autoPlay) control.current?.restart(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!view) return <p className="pf-sd-note" role="status">{S('tileNoBooth')}</p>;
  const name = row.name[lang];
  const answer = (verdict: 'ok' | 'bad') => {
    setBusy(true);
    api.putBoothAnswer(view.item.id, answerBody(view, { verdict, extras: played ? { played } : undefined })).then(
      () => { setBusy(false); setLine(S('tileSaved', { name })); onAnswered(); },
      (e: unknown) => { setBusy(false); setLine(S('tileSaveFailed', { name, why: sayFailure(lang, e) })); },
    );
  };
  const reason = played ? undefined : S('tileAnswerFirst');
  return (
    <div className="pf-sd-answer">
      <AudioCard lang={lang} say={say} view={view} volume={volume} onVolume={(v) => { setVolume(v); writeVolume(v); }} onPlayed={setPlayed} control={control} />
      <div className="pf-sd-actions">
        <Button size="sm" variant="primary" busy={busy} disabledReason={reason} data-testid={TID.tileGood(row.sfxId)} onClick={() => answer('ok')}>{dictionaries[lang]['sounddesign.good']}</Button>
        <Button size="sm" variant="secondary" busy={busy} disabledReason={reason} data-testid={TID.tileBad(row.sfxId)} onClick={() => answer('bad')}>{dictionaries[lang]['sounddesign.notGood']}</Button>
      </div>
      {line && <p className="pf-sd-note" role="status">{line}</p>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------ the card
export function SoundDesignCard(): ReactElement | null {
  const { editor, state } = useEditorState();
  const lang = state.lang;
  const S = useMemo(() => soundDesignStrings(lang), [lang]);
  const D = dictionaries[lang];
  const rootRef = useRef<HTMLDivElement>(null);
  const doc = state.doc, raw = state.rawDoc;
  const projectId = raw?.id ?? null;
  const sequenceId = raw && state.activeSequenceId && state.activeSequenceId !== raw.mainSequenceId ? state.activeSequenceId : undefined;
  const planSeq = sequenceId ?? raw?.mainSequenceId ?? '';
  const owner = isOwnerActor(state.actor);
  const rate = doc?.settings.frameRate ?? { num: 30, den: 1 };

  const [sounds, setSounds] = useState<SoundDesignSoundsView | null>(null);
  const [booth, setBooth] = useState<Map<string, BoothItemView>>(new Map());
  const [view, setView] = useState<SoundDesignPlanView | null>(null);
  const [failure, setFailure] = useState<{ notBuilt: boolean; text: string } | null>(null);
  const [choices, setChoices] = useState<Choices>(emptyChoices);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [openTile, setOpenTile] = useState<SoundDesignSfxId | null>(null);
  const [openReplace, setOpenReplace] = useState<string | null>(null);
  const [answerOpen, setAnswerOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [listening, setListening] = useState<string | null>(null);
  const [listened, setListened] = useState<ReadonlySet<string>>(new Set());
  const [soundsTick, setSoundsTick] = useState(0);
  const ghostOn = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  // ---- loading: the plan follows the revision; the sounds follow answers
  useEffect(() => {
    if (!projectId) return;
    const my = ++seq.current;
    soundDesignApi.sounds().then((v) => { if (my === seq.current) setSounds(v); }, (e: unknown) => { if (my === seq.current) setFailure({ notBuilt: e instanceof ApiFailure && e.code === 'sounddesign_not_built', text: sayFailure(lang, e) }); });
  }, [projectId, soundsTick, lang]);
  useEffect(() => {
    if (!projectId || !owner || !sounds?.boothBuilt) return;
    let live = true;
    api.booth().then((v) => { if (live) setBooth(new Map(v.items.filter((x) => x.item.id.startsWith('sfx:')).map((x) => [x.item.id, x]))); }, () => undefined);
    return () => { live = false; };
  }, [projectId, owner, sounds?.boothBuilt, soundsTick]);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setHidden(readNotHere(projectId, planSeq));
    soundDesignApi.plan(projectId, sequenceId).then((v) => { if (live) { setView(v); setFailure(null); } }, (e: unknown) => { if (live) setFailure({ notBuilt: e instanceof ApiFailure && e.code === 'sounddesign_not_built', text: sayFailure(lang, e) }); });
    return () => { live = false; };
  }, [projectId, sequenceId, planSeq, state.revision, soundsTick, lang]);

  // ---- listening in place: the ghost is cleared at its end, on any revision change and on unmount
  const stopListen = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (ghostOn.current) { ghostOn.current = false; editor.player?.pause(); editor.showGhost(null); }
    setListening(null);
  }, [editor]);
  useEffect(() => { stopListen(); }, [state.revision, state.viewVariantId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopListen(), [stopListen]);

  // ---- the palette command: open the section and bring it into view (no focus is moved)
  const reveal = useSyncExternalStore(soundDesignReveal.subscribe, soundDesignReveal.get);
  useEffect(() => {
    if (!reveal) return;
    const sec = rootRef.current?.closest('section');
    const toggle = sec?.querySelector<HTMLButtonElement>('.pf-section-toggle');
    if (sec && toggle && sec.getAttribute('data-open') === 'false') toggle.click();
    sec?.scrollIntoView({ block: 'nearest' });
  }, [reveal]);

  const mode = view?.mode ?? 'open';
  const plan = view?.plan ?? null;
  const soundRows = sounds?.sounds ?? [];
  const rows = useMemo(() => (plan ? buildRows(plan, soundRows, mode, choices, hidden) : []), [plan, soundRows, mode, choices, hidden]);
  const nTicked = tickedCount(rows);
  const inFormat = !!state.viewVariantId;

  const patch = (c: Partial<Choices>) => setChoices((cur) => ({ ...cur, ...c }));
  const jumpClip = (clipId: string) => { if (!doc) return; const f = findClip(doc, clipId); editor.select(clipId); if (f) editor.seek(frameOf(f.clip.start, rate)); };
  const refresh = () => setSoundsTick((n) => n + 1);

  const listen = (row: Row, asSfx?: SoundDesignSfxId) => {
    stopListen();
    if (!raw || !plan) return;
    const r: Row = asSfx ? { ...row, sfxId: asSfx } : row;
    const g = buildGhost(raw, plan, r, soundRows, lang);
    if (!g.ok) { setMessage(g.why === 'noSound' ? S('listenNoSound') : S('listenFailed', { why: g.detail ?? '' })); return; }
    if (!editor.player) { setMessage(S('listenNoPlayer')); return; }
    ghostOn.current = true;
    editor.showGhost(g.doc);
    editor.player.seek(listenFrom(row.s.cueAt, rate));
    void editor.player.play();
    setListening(row.s.key);
    setListened((cur) => new Set(cur).add(row.s.key));
    setMessage(S('listenPlaying', { what: soundName(r.sfxId, soundRows, lang) }));
    timer.current = setTimeout(stopListen, LISTEN_MS);
  };

  const accept = async () => {
    if (!projectId || !view || !nTicked) return;
    stopListen(); setBusy(true); setMessage(S('accepting'));
    try {
      const a = await soundDesignApi.apply(projectId, applyBody(view.plan, view.revision, rows, sequenceId));
      const unheard = a.placed.filter((p) => !p.heard).length;
      setMessage([a.placed.length === 1 ? S('placedOne') : S('placedMany', { n: a.placed.length }), unheard ? (unheard === 1 ? S('placedUnheardOne') : S('placedUnheardMany', { n: unheard })) : ''].filter(Boolean).join('. '));
      setChoices(emptyChoices());
      await editor.load(projectId);
    } catch (e) {
      setMessage(e instanceof ApiFailure && e.code === 'stale_revision' ? S('stale') : sayFailure(lang, e));
      refresh();
    } finally { setBusy(false); }
  };
  const offerAgain = async (key: string, what: string) => {
    if (!projectId || !view) return;
    setBusy(true);
    try {
      await (soundDesignApi.apply as (id: string, body: unknown) => Promise<unknown>)(projectId, againBody(view.revision, key, sequenceId));
      await editor.load(projectId);
    } catch (e) { setMessage(S('offerAgainFailed', { why: sayFailure(lang, e) })); refresh(); } finally { setBusy(false); void what; }
  };
  const hide = (key: string) => {
    if (!projectId) return;
    const next = new Set(hidden).add(key);
    setHidden(next); writeNotHere(projectId, planSeq, next);
  };
  const unhide = () => { if (!projectId) return; setHidden(new Set()); writeNotHere(projectId, planSeq, new Set()); };
  const toLimiter = () => { document.querySelector(`[data-testid="${SEND_TESTIDS.limiter}"]`)?.scrollIntoView({ block: 'center' }); };

  if (!projectId) return null;
  const body = (() => {
    if (failure?.notBuilt) return <p className="pf-sd-note" role="status" data-testid={TID.notBuilt}>{D['sounddesign.notBuilt']}</p>;
    if (failure && !view) return (
      <div><p className="pf-sd-warn" role="alert" data-testid={TID.error}>{failure.text}</p><Button size="sm" onClick={refresh}>{S('retry')}</Button></div>
    );
    if (!view || !plan) return <p className="pf-sd-note" role="status">{S('loading')}</p>;
    const notOk = soundRows.filter((x) => x.heard !== undefined && x.heard !== 'ok').length;
    const anyUnheardRow = rows.some((r) => r.unheard);
    const found = rows.length === 1 ? D['sounddesign.foundOne'] : fillN(D['sounddesign.foundMany'], rows.length);
    const dropped = plan.droppedBad ?? 0;
    return (
      <>
        <p className="pf-sd-found" role="status" data-testid={TID.found}>{rows.length ? found : D['sounddesign.none']}</p>
        {dropped > 0 && <p className="pf-sd-note">{dropped === 1 ? D['sounddesign.droppedOne'] : fillN(D['sounddesign.droppedMany'], dropped)}</p>}
        <p className="pf-sd-note" data-testid={TID.method}>{D['sounddesign.method']}</p>
        {sounds?.unavailable && <p className="pf-sd-warn" role="status">{D['sounddesign.noFfmpeg'].replace('{why}', sounds.unavailable.message)}</p>}
        {sounds && !sounds.boothBuilt && <p className="pf-sd-warn" role="status">{D['sounddesign.boothNotBuilt']}</p>}

        {sounds && stripVisible(soundRows) && (
          <div className="pf-sd-strip-wrap">
            <h4 className="pf-sd-h">{D['sounddesign.tenSounds']}</h4>
            <p className="pf-sd-note">{notOk ? D['sounddesign.listenFirst'] : S('stripHelp')}</p>
            {!owner && <p className="pf-sd-note">{S('tileOwnerOnly')}</p>}
            <ul className="pf-sd-strip" data-testid={TID.strip}>
              {soundRows.map((x) => {
                const name = x.name[lang], open = openTile === x.sfxId;
                const st = x.heard === 'ok' ? S('tileOk') : x.heard === 'bad' ? S('tileBad') : S('tileUnheard');
                return (
                  <li key={x.sfxId} className="pf-sd-tile" data-testid={TID.tile(x.sfxId)} data-heard={x.heard ?? 'unknown'}>
                    <div className="pf-sd-tile-head">
                      <Button size="sm" variant="ghost" aria-pressed={open} aria-label={S('tilePlay', { name })} data-testid={TID.tilePlay(x.sfxId)} disabled={!owner || !sounds.boothBuilt}
                        icon={open ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} onClick={() => setOpenTile(open ? null : x.sfxId)}>{name}</Button>
                      <span className="pf-sd-state" data-state={x.heard ?? 'unknown'}>{st}</span>
                    </div>
                    {open && owner && <SoundAnswer lang={lang} row={x} view={booth.get(x.boothItemId)} S={S} autoPlay onAnswered={refresh} />}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {owner && sounds?.boothBuilt && <p className="pf-sd-note"><Button size="sm" variant="ghost" data-testid={TID.toBooth} onClick={openBooth}>{D['sounddesign.toBooth']}</Button></p>}

        {rows.length > 0 && rows.some((r) => !listened.has(r.s.key)) && <p className="pf-sd-note" data-testid={TID.notHeardInFilm}>{D['sounddesign.notHeardInFilm']}</p>}
        {(anyUnheardRow || notOk > 0) && <p className="pf-sd-note" data-testid={TID.unheardLine}>{mode === 'open' ? D['sounddesign.unheardOpen'] : D['sounddesign.unheardGuarded']}</p>}

        <ul className="pf-sd-list" data-testid={TID.list} dir="auto">
          {rows.map((r) => {
            const k = r.s.key, tname = r.s.kind === 'transition-move' ? transitionNameOf(raw, r.s.anchorClipId, lang) : '';
            const cue = r.s.kind === 'transition-move' ? (tname ? D['sounddesign.cue.transition-move'].replace('{name}', tname) : (lang === 'he' ? 'מעבר' : 'Transition')) : D[`sounddesign.cue.${r.s.kind}` as 'sounddesign.cue.title'];
            const what = `${soundName(r.sfxId, soundRows, lang)} · ${cue}`;
            const tc = timecodeOf(r.s.cueAt, rate);
            const listenOff = inFormat ? D['sounddesign.inFormat'] : !sounds?.sounds.find((x) => x.sfxId === r.sfxId)?.contentSha256 ? S('listenNoSound') : undefined;
            return (
              <li key={k} className="pf-sd-row" data-testid={TID.row(k)} data-key={k} data-default={r.s.default} data-unheard={r.unheard ? 'true' : 'false'}>
                <label className="pf-sd-tick">
                  <input type="checkbox" checked={r.ticked} disabled={!r.tickable} aria-label={S('rowTick', { what })} data-testid={TID.rowTick(k)} onChange={(e) => patch({ ticked: { ...choices.ticked, [k]: e.target.checked } })} />
                  <span className="pf-sd-what">{what}</span>
                </label>
                <button type="button" className="pf-sd-time" aria-label={S('rowTimeJump', { time: tc })} onClick={() => jumpClip(r.s.anchorClipId)}><bdi dir="ltr">{tc}</bdi></button>
                {r.underSpeech && <span className="pf-sd-badge">{D['sounddesign.speech']}</span>}
                {r.unheard && <span className="pf-sd-badge" data-part="unheard">{D['sounddesign.unheard']}</span>}
                {!r.tickable && <span className="pf-sd-note">{D['sounddesign.unheardGuarded']}</span>}
                <div className="pf-sd-actions">
                  <Button size="sm" variant="ghost" aria-pressed={listening === k} aria-label={S('rowListen', { what })} disabledReason={listenOff} data-testid={TID.rowListen(k)}
                    icon={listening === k ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} onClick={() => (listening === k ? stopListen() : listen(r))}>{D['sounddesign.listen']}</Button>
                  <Button size="sm" variant="ghost" aria-expanded={openReplace === k} aria-label={S('rowReplace', { what })} data-testid={TID.rowReplace(k)} onClick={() => setOpenReplace(openReplace === k ? null : k)}>{D['sounddesign.replace']}</Button>
                  <label className="pf-sd-level"><input type="checkbox" checked={r.step === -6} aria-label={S('rowLevel', { what })} data-testid={TID.rowLevel(k)}
                    onChange={(e) => patch({ level: { ...choices.level, [k]: e.target.checked ? -6 : 0 } })} /> {D['sounddesign.levelStep']}</label>
                  <Button size="sm" variant="ghost" aria-label={S('rowNotHere', { what })} data-testid={TID.rowNotHere(k)} onClick={() => hide(k)}>{D['sounddesign.notHere']}</Button>
                </div>
                {openReplace === k && (
                  <div className="pf-sd-replace" role="group" aria-label={S('replaceHeading')}>
                    <p className="pf-sd-note">{S('replaceHeading')}</p>
                    <ul>
                      {replaceChoices(r.s).map((alt) => {
                        const row = soundRows.find((x) => x.sfxId === alt);
                        const chosen = r.sfxId === alt, bad = isBad(alt, soundRows), answer = needsAnswer(alt, soundRows);
                        const canChoose = !bad && (!answer || mode === 'open');
                        const key2 = `${k}|${alt}`;
                        return (
                          <li key={alt} className="pf-sd-alt">
                            <span>{soundName(alt, soundRows, lang)}</span>
                            <Button size="sm" variant="ghost" aria-label={S('replaceListen', { name: soundName(alt, soundRows, lang) })} disabledReason={listenOff} icon={<Play size={14} aria-hidden="true" />} onClick={() => listen(r, alt)}>{D['sounddesign.listen']}</Button>
                            <Button size="sm" variant={chosen ? 'primary' : 'secondary'} aria-pressed={chosen} disabledReason={canChoose ? undefined : bad ? D['sounddesign.notGood'] : S('replaceNotHeard')}
                              onClick={() => patch({ replace: { ...choices.replace, [k]: alt } })}>{chosen ? S('replaceChosen', { name: soundName(alt, soundRows, lang) }) : D['sounddesign.replace']}</Button>
                            {answer && owner && row && (
                              <>
                                <Button size="sm" variant="ghost" aria-expanded={answerOpen === key2} onClick={() => setAnswerOpen(answerOpen === key2 ? null : key2)}>{S('tilePlay', { name: row.name[lang] })}</Button>
                                {answerOpen === key2 && <SoundAnswer lang={lang} row={row} view={booth.get(row.boothItemId)} S={S} autoPlay onAnswered={refresh} />}
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {hidden.size > 0 && (
          <p className="pf-sd-note">{hidden.size === 1 ? S('hiddenOne') : S('hiddenMany', { n: hidden.size })} <Button size="sm" variant="ghost" onClick={unhide}>{S('hiddenShow')}</Button></p>
        )}

        {plan.removedByHand.length > 0 && (
          <div className="pf-sd-removed" data-testid={TID.removed}>
            <h4 className="pf-sd-h">{fillN(D['sounddesign.removedByHand'], plan.removedByHand.length)}</h4>
            <p className="pf-sd-note">{S('removedHelp')}</p>
            <ul>
              {plan.removedByHand.map((x) => {
                const what = `${soundName(x.sfxId, soundRows, lang)} · ${D[`sounddesign.cue.${x.kind}` as 'sounddesign.cue.title'].replace('{name}', transitionNameOf(raw, x.anchorClipId, lang))}`.trim();
                return (
                  <li key={x.key}><span>{what}</span> <Button size="sm" variant="ghost" busy={busy} aria-label={S('offerAgainFor', { what })} data-testid={TID.offerAgain(x.key)} onClick={() => void offerAgain(x.key, what)}>{D['sounddesign.offerAgain']}</Button></li>
                );
              })}
            </ul>
          </div>
        )}
        {plan.kept.length > 0 && (
          <div className="pf-sd-kept" data-testid={TID.kept}>
            <h4 className="pf-sd-h">{S('keptHeading')}</h4>
            <ul>
              {plan.kept.map((x) => (
                <li key={x.clipId}>
                  <span>{x.why === 'edited' ? D['sounddesign.edited'] : D['sounddesign.cueGone']}</span>{' '}
                  <Button size="sm" variant="ghost" onClick={() => jumpClip(x.clipId)}>{S('keptJump')}</Button>
                </li>
              ))}
            </ul>
            {plan.kept.some((x) => x.why === 'cue-gone') && (
              <Button size="sm" variant="secondary" data-testid={TID.selectCueGone} onClick={() => {
                const ids = plan.kept.filter((x) => x.why === 'cue-gone').map((x) => x.clipId);
                editor.select(ids[0]!); for (const id of ids.slice(1)) editor.select(id, 'toggle');
              }}>{D['sounddesign.selectCueGone']}</Button>
            )}
          </div>
        )}

        <div className="pf-sd-speech" data-testid={TID.speech}>
          {plan.speechSources.length > 0 && <p className="pf-sd-note">{S('speechSection')}</p>}
          {noTranscriptLine(plan) && <p className="pf-sd-note">{D['sounddesign.noTranscript']}</p>}
          {plan.speechLeftOut.map((x) => <p key={x.trackId} className="pf-sd-note">{D['sounddesign.speechLeftOut'].replace('{name}', x.name)}</p>)}
        </div>
        <p className="pf-sd-note">{D['sounddesign.ceiling']}</p>
        {plan.limiterMissing && (
          <p className="pf-sd-note" data-testid={TID.limiterMissing}>{D['sounddesign.limiterMissing']}{' '}
            <Button size="sm" variant="ghost" aria-label={S('limiterJump')} data-testid={TID.toLimiter} onClick={toLimiter}>{D['sounddesign.toLimiter']}</Button></p>
        )}
        <div className="pf-sd-footer">
          <Button variant="primary" busy={busy} disabledReason={nTicked ? undefined : S('acceptNone')} data-testid={TID.acceptAll} onClick={() => void accept()}>{fillN(D['sounddesign.acceptAll'], nTicked)}</Button>
          <p className="pf-sd-note">{S('acceptHelp')}</p>
        </div>
        {message && <p className="pf-sd-note" role="status" aria-live="polite">{message}</p>}
      </>
    );
  })();
  return <div className="pf-sd" ref={rootRef} data-testid={TID.card} data-mode={mode}>{body}</div>;
}
