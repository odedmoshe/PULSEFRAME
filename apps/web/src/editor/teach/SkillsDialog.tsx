/**
 * The palette's «הפעלת מיומנות…» dialog (wave 8 skills; skills-plan §3.6 skill source without import/export, W3). Mounted by TeachHost
 * (SkillsDialogHost); renders nothing until SKILLS_UI_BUILT.
 *  1. The saved skills (skillsApi.list), one radio row each: the name in <bdi>, the part words, «על מה להפעיל», and a mark for an
 *     unavailable skill (never run; it can still be picked, by keyboard too, to reach «מחיקה») or one whose step was checked again (still runs).
 *  2. «על אילו קליפים»: the selection on the timeline (a tick per clip), or, with nothing selected, the skill's saved kind in words;
 *     the server's answer decides which clips (a dry run: skillsApi.run with dryRun) and its rows are shown per clip.
 *  3. «החלה על N קליפים» (Enter): skillsApi.run with expectedRevision and a key; a 409 plans again; nothing_matched says so; then the
 *     existing undo toast. «לא נבדק» is said whenever a look or an effect is in the skill. «מחיקה» says it cannot be undone.
 * ds Dialog (modal, Escape closes, focus kept inside), RTL from lang, focus back to the opener; no deferred focus.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { findClip } from '@pulseframe/core';
import type { SkillSummary } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { translateRefusal } from '@pulseframe/i18n';
import { Dialog } from '../../ds/index.ts';
import './skills.css';
import { useEditorState } from '../store.ts';
import { clipLabel } from '../Timeline.tsx';
import { withBdi } from './TeachChip.tsx';
import { applySkill, canRun, countSkipped, deletedTitle, failureText, needsNotChecked, partWord, partWords, planSkill, rowState, runRows, selectorText, targetsFor, type PlanResult } from './skills.logic.ts';
import { SKILLS_UI_BUILT, skillsSurface } from './skills.state.ts';
import { isolate, sk } from './skills.strings.ts';
import { SKILLS_TESTIDS as TID } from './skills.testids.ts';
import { skillsApi } from './skillsApi.ts';
import { hash } from './teach.logic.ts';
import { useSyncExternalStore } from 'react';
import { teachStrings } from './teach.strings.ts';

/** Close the dialog and give the focus back, focus first in the same task (the rule of craft.state.ts closeSurface). */
export function closeSkills(back: HTMLElement | null | undefined): void {
  if (back && back.isConnected) back.focus();
  skillsSurface.set(null);
}

export interface SkillsViewProps {
  lang: Lang;
  status: 'loading' | 'error' | 'ready';
  skills: SkillSummary[];
  picked: string | null;
  onPick(id: string): void;
  /** the selected clips (ids with their words) and the ones unticked */
  selection: { id: string; label: string }[];
  unticked: ReadonlySet<string>;
  onTick(id: string): void;
  plan: PlanResult | 'loading' | null;
  /** a pre-check: the skill needs clips and none are selected */
  needClips: boolean;
  stale: boolean;
  error: string | null;
  onRemove(): void;
  labelOf(clipId: string): string;
  readError?: string | null;
}

/** The body of the dialog: pure of the store and the network, so it can be drawn and read without a browser (skills.view.test.tsx). */
export function SkillsBody({ v }: { v: SkillsViewProps }) {
  const { lang } = v;
  const S = teachStrings(lang);
  const picked = v.skills.find((s) => s.id === v.picked) ?? null;
  const rows = picked && v.plan && v.plan !== 'loading' && v.plan.kind === 'planned'
    ? runRows(v.plan.answer, picked.parts.length, v.selection.length ? v.selection.filter((c) => !v.unticked.has(c.id)).map((c) => c.id) : null) : null;
  const answer = v.plan && v.plan !== 'loading' && v.plan.kind !== 'failed' ? v.plan.answer : null;
  return (
    <div dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang} className="pf-skills">
      {v.status === 'loading' && <p role="status" className="pf-skill-hint" data-testid={TID.loading}>{sk(lang, 'loading')}</p>}
      {v.status === 'error' && <p role="alert" className="pf-skill-err" data-testid={TID.error}><bdi dir="auto">{v.readError ?? sk(lang, 'unreadable')}</bdi></p>}
      {v.status === 'ready' && v.skills.length === 0 && <p role="status" className="pf-skill-hint" data-testid={TID.empty}>{sk(lang, 'empty')}</p>}
      {v.status === 'ready' && v.skills.length > 0 && (
        <>
          <h3 id="pf-skills-list">{sk(lang, 'mine')}</h3>
          <ul role="radiogroup" aria-labelledby="pf-skills-list" className="pf-skill-list" data-testid={TID.list}>
            {v.skills.map((s) => {
              const state = rowState(s);
              const id = `sk-${s.id}`;
              const words = partWords(lang, s.parts);
              return (
                <li key={s.id} data-testid={TID.row} data-skill-id={s.id} data-state={state}>
                  <label htmlFor={id}>
                    <input id={id} type="radio" name="pf-skill" checked={v.picked === s.id} aria-describedby={`${id}-d`} data-testid={TID.pick} onChange={() => v.onPick(s.id)} />
                    <span>
                      <strong><bdi dir="auto">{s.name}</bdi></strong>
                      <span className="pf-skill-detail" id={`${id}-d`}>
                        <span data-testid={TID.parts}>{words.join(' · ')}</span>
                        {' · '}<span data-testid={TID.applyTo}>{sk(lang, 'applyTo')}: {selectorText(lang, s.selector)}</span>
                        {state === 'unavailable' && <span className="pf-skill-mark" data-testid={TID.rowMark}> · {sk(lang, 'unavailable')}</span>}
                        {state === 'op-changed' && <span className="pf-skill-mark" data-testid={TID.rowMark}> · {sk(lang, 'opChanged')}</span>}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {picked && !picked.available && (
            <>
              {/* an unavailable skill can be picked (keyboard too) only to be deleted: it is never planned or run (the run stays disabled) */}
              <p role="status" className="pf-skill-hint">{sk(lang, 'unavailable')}. {sk(lang, 'unavailableNext')}</p>
              <p><button type="button" className="ghost" data-testid={TID.remove} data-skill-id={picked.id} onClick={v.onRemove}>{sk(lang, 'delete')}</button></p>
            </>
          )}
          {picked && picked.available && (
            <>
              <h3 id="pf-skills-targets">{sk(lang, 'targets')}</h3>
              {v.selection.length > 0 ? (
                <>
                  <p className="pf-skill-hint">{sk(lang, 'targetsSelected')}</p>
                  <ul aria-labelledby="pf-skills-targets" className="pf-skill-scroll" data-testid={TID.targets}>
                    {v.selection.map((c) => {
                      const id = `skt-${c.id}`;
                      return (
                        <li key={c.id} data-testid={TID.target} data-clip-id={c.id}>
                          <label htmlFor={id}><input id={id} type="checkbox" checked={!v.unticked.has(c.id)} data-testid={TID.targetTick} onChange={() => v.onTick(c.id)} /><span><bdi dir="auto">{c.label}</bdi></span></label>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : picked.selector.by === 'kind'
                ? <p className="pf-skill-hint" data-testid={TID.targetsKind}>{sk(lang, 'targetsKind', { what: selectorText(lang, picked.selector) })}</p>
                : null}
              {v.needClips && <p role="status" className="pf-skill-hint" data-testid={TID.needClips}>{sk(lang, 'needClips')}</p>}
              {v.plan === 'loading' && <p role="status" className="pf-skill-hint" data-testid={TID.loading}>{sk(lang, 'loading')}</p>}
              {v.plan && v.plan !== 'loading' && v.plan.kind === 'nothing_matched' && <p role="status" className="pf-skill-hint" data-testid={TID.nothingMatched}>{sk(lang, 'nothingMatched')}</p>}
              {v.plan && v.plan !== 'loading' && v.plan.kind === 'failed' && <p role="alert" className="pf-skill-err" data-testid={TID.error}><bdi dir="auto">{v.plan.message}</bdi></p>}
              {answer && v.plan !== 'loading' && v.plan?.kind === 'planned' && (
                <>
                  <p className="pf-skill-hint" data-testid={TID.summary}>{withBdi(sk(lang, 'summary', { n: answer.targets, a: answer.applied, s: countSkipped(answer) }))}</p>
                  {answer.cap && <p className="pf-skill-hint">{sk(lang, 'warn.cap')}</p>}
                  {answer.sequence && answer.sequence.notSearched > 0 && <p className="pf-skill-hint" data-testid={TID.notSearched}>{withBdi(sk(lang, 'notSearched', { n: answer.sequence.notSearched }))}</p>}
                  {answer.rounded > 0 && <p className="pf-skill-hint">{withBdi(sk(lang, 'rounded', { n: answer.rounded }))}</p>}
                </>
              )}
              {rows && rows.rows.length > 0 && (
                <>
                  <h3 id="pf-skills-rows">{sk(lang, 'rows')}</h3>
                  <ul aria-labelledby="pf-skills-rows" className="pf-skill-rows pf-skill-scroll" data-testid={TID.rows}>
                    {rows.rows.map((r) => (
                      <li key={r.clipId} data-testid={TID.rowLine} data-clip-id={r.clipId} data-state={r.state}>
                        <bdi dir="auto">{v.labelOf(r.clipId)}</bdi> · {sk(lang, r.state === 'applies' ? 'rowApplies' : r.state === 'partly' ? 'rowPartly' : 'rowSkipped')}
                        {r.skips.length > 0 && (
                          <ul>
                            {r.skips.map((s) => <li key={s.part} data-testid={TID.rowSkip} data-code={s.code}>{sk(lang, 'rowSkip', { part: picked.parts.find((p) => p.key === s.part) ? partWord(lang, picked.parts.find((p) => p.key === s.part)!.kind) : s.part, why: s.code === 'no_sound' ? S.noSound : translateRefusal(lang, s.message) ?? s.message })}</li>)}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                  {rows.more && <p className="pf-skill-hint">{sk(lang, 'moreSkips')}</p>}
                </>
              )}
              {needsNotChecked(picked.parts) && <p className="pf-skill-warn" data-testid={TID.notChecked}>{sk(lang, 'notChecked')}</p>}
              <p><button type="button" className="ghost" data-testid={TID.remove} data-skill-id={picked.id} onClick={v.onRemove}>{sk(lang, 'delete')}</button></p>
            </>
          )}
        </>
      )}
      {v.stale && <p role="alert" className="pf-skill-err" data-testid={TID.stale}>{sk(lang, 'stale')}</p>}
    </div>
  );
}

export function SkillsDialog({ targets: initial }: { targets: string[] }) {
  const { editor, state } = useEditorState();
  const lang = state.lang, doc = state.doc;
  const [opener] = useState<HTMLElement | null>(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const close = () => closeSkills(opener);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [relist, setRelist] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [plan, setPlan] = useState<PlanResult | 'loading' | null>(null);
  const [replan, setReplan] = useState(0);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const projectId = doc?.id;
  const revision = state.revision;
  const selection = useMemo(() => initial.filter((id) => !!doc && !!findClip(doc, id)), [initial, doc]);
  const skill = skills.find((s) => s.id === picked) ?? null;
  const want = useMemo(() => targetsFor(skill, selection, unticked), [skill, selection, unticked]);

  useEffect(() => {
    let live = true;
    skillsApi.list().then((r) => { if (live) { setSkills(r.skills as SkillSummary[]); setStatus('ready'); } }, (e: unknown) => { if (live) { setStatus('error'); setReadError(failureText(lang, e)); } });
    return () => { live = false; };
  }, [relist, lang]);
  useEffect(() => {
    if (!projectId || !skill || !skill.available || want.kind === 'needClips') { setPlan(null); return; }
    let live = true;
    setPlan('loading'); setError(null);
    void planSkill(skillsApi, lang, { projectId, skillId: skill.id, targets: want.kind === 'explicit' ? want.targets : null, revision }).then((r) => { if (live) setPlan(r); });
    return () => { live = false; };
  }, [projectId, skill?.id, skill?.available, want, revision, replan, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // the list is read after the dialog opened (the ds Dialog gave the focus to its first control, the close button): when the list is drawn
  // the first skill's radio takes it, unless the person already moved it. A layout effect, never a timer (deferredFocus.test.ts).
  useLayoutEffect(() => {
    if (status !== 'ready' || !body.current) return;
    const a = document.activeElement, root = body.current.closest('[role=dialog]');
    if (root && (a === root || a === document.body || (a instanceof HTMLElement && a.classList.contains('pf-dialog-x')))) body.current.querySelector<HTMLElement>('input[type=radio]:not([disabled])')?.focus();
  }, [status]);

  if (!doc || !projectId) return null;
  const label = (id: string) => { const f = findClip(doc, id); const t = f ? clipLabel(doc, f.clip, lang).replace(/\s+/g, ' ').trim() : id; return (t.length > 40 ? `${t.slice(0, 39)}…` : t) || id; };
  const planned = plan && plan !== 'loading' && plan.kind === 'planned' ? plan.answer : null;
  const n = planned?.targets ?? 0;
  const applies = canRun(skill, planned, busy);
  const pick = (id: string) => { setPicked(id); setUnticked(new Set()); setStale(false); setError(null); };
  const tick = (id: string) => { const next = new Set(unticked); if (next.has(id)) next.delete(id); else next.add(id); setUnticked(next); setStale(false); setError(null); };
  const apply = async () => {
    if (!applies || !skill) return;
    setBusy(true); setError(null); setStale(false);
    const explicit = want.kind === 'explicit' ? want.targets : null;
    const r = await applySkill(skillsApi, lang, { projectId, skillId: skill.id, targets: explicit, revision, idempotencyKey: `skill:${revision}:${hash(JSON.stringify([skill.id, explicit]))}` });
    setBusy(false);
    if (r.kind === 'applied') {
      const skipped = countSkipped(r.answer);
      const body = [skipped ? sk(lang, 'doneSkipped', { n: skipped }) : '', needsNotChecked(skill.parts) ? sk(lang, 'notChecked') : ''].filter(Boolean).join(' · ');
      close();
      editor.notify({ kind: r.transactionId ? 'undo' : 'info', title: r.answer.targets === 1 ? sk(lang, 'doneOne', { name: isolate(skill.name) }) : sk(lang, 'done', { name: isolate(skill.name), n: r.answer.targets }), ...(body ? { body } : {}), ...(r.transactionId ? { undoes: r.transactionId } : {}) });
    } else if (r.kind === 'stale') { setStale(true); setReplan((x) => x + 1); }
    else if (r.kind === 'nothing_matched') setPlan({ kind: 'nothing_matched', answer: { outcome: 'nothing_matched', revision, transactionId: null, targets: 0, applied: 0, skipped: [], skippedByCode: {}, rounded: 0, opChanged: [], warnings: [] } });
    else setError(r.message);
  };
  const remove = async () => {
    if (!skill) return;
    const name = skill.name;
    setError(null);
    try { await skillsApi.remove(skill.id); } catch (e) { setError(failureText(lang, e)); return; }
    setPicked(null); setPlan(null); setRelist((x) => x + 1);
    editor.notify({ kind: 'info', title: deletedTitle(lang, name) });
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && t.tagName === 'INPUT') {
      e.preventDefault();
      if (t.getAttribute('type') === 'radio' && !(t as HTMLInputElement).checked) { t.click(); return; }
      void apply();
    }
  };
  const view: SkillsViewProps = {
    lang, status, skills, picked, onPick: pick, selection: selection.map((id) => ({ id, label: label(id) })), unticked, onTick: tick, plan,
    needClips: !!skill && skill.available && want.kind === 'needClips', stale, error: null, onRemove: () => void remove(), labelOf: label, readError,
  };
  return (
    <Dialog open onClose={close} title={sk(lang, 'run')} size="md" closeLabel={sk(lang, 'close')} testId={TID.dialog}
      footer={<div className="pf-skill-foot">
        {error && <span role="alert" className="pf-skill-err" data-testid={TID.error}><bdi dir="auto">{error}</bdi></span>}
        <button type="button" className="ghost" data-testid={TID.close} onClick={close}>{sk(lang, 'close')}</button>
        <button type="button" className="primary" data-testid={TID.apply} disabled={!applies} aria-busy={busy || undefined} onClick={() => void apply()}>{withBdi(n === 1 ? sk(lang, 'applyOne') : sk(lang, 'apply', { n: Math.max(n, 1) }))}</button>
      </div>}>
      <div ref={body} onKeyDown={onKey}><SkillsBody v={view} /></div>
    </Dialog>
  );
}

export function SkillsDialogHost() {
  const s = useSyncExternalStore(skillsSurface.subscribe, skillsSurface.get);
  if (!SKILLS_UI_BUILT || !s) return null;
  return <SkillsDialog targets={s.targets} />;
}
