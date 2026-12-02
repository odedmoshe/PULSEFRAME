/**
 * The candidates of a finished request: a listbox of pictures (arrows move, Space enlarges, Enter = «בחירה» at the playhead on a new
 * track, L = «לספרייה בלבד»), and under it, per option, its own buttons. The buttons are NOT inside the options (an option's children
 * are presentational; a button there would be a nested interactive control). Every option says «לא נבדק בעין»: nobody has looked at it.
 */
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import type { GenerationJobView } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { Button } from '../../ds/index.ts';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';
import { generateApi } from './generateApi.ts';
import { candidateState, choosable, nextIndex } from './generate.logic.ts';
import { gs, gx } from './generate.strings.ts';

export interface CandidatesProps {
  job: GenerationJobView; lang: Lang; busy: boolean;
  /** a selected picture clip can be replaced; otherwise the reason it cannot */ replaceReason: string | null;
  onChoose: (i: number) => void; onLibrary: (i: number) => void; onReplace: (i: number) => void; onDismissAll: () => void;
}

export function Candidates({ job, lang, busy, replaceReason, onChoose, onLibrary, onReplace, onDismissAll }: CandidatesProps): ReactElement | null {
  const cands = job.candidates;
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  if (cands.length === 0) return null;
  const rtl = lang === 'he';
  const i = Math.min(active, cands.length - 1);
  const cur = cands[i]!;
  const optId = (k: number) => `pf-gen-opt-${job.jobId}-${k}`;
  const onKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const to = nextIndex(e.key, i, cands.length, rtl);
    if (to !== null) { e.preventDefault(); setActive(to); return; }
    if (e.key === ' ') { e.preventDefault(); if (cur.url) setOpen(open === i ? null : i); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (choosable(cur) && !busy) onChoose(i); return; }
    if (e.key === 'l' || e.key === 'L') { e.preventDefault(); if (choosable(cur) && !busy) onLibrary(i); }
  };
  const label = (k: number) => gs(lang, 'candidate', { i: k + 1, n: cands.length });
  return (
    <section className="pf-gen-cands" aria-label={gs(lang, 'candidatesTitle')}>
      <h4 className="pf-gen-h">{gs(lang, 'candidatesTitle')}</h4>
      <p className="pf-gen-muted" id={`pf-gen-help-${job.jobId}`}>{gs(lang, 'candidatesHelp')}</p>
      <ul role="listbox" tabIndex={0} aria-label={gs(lang, 'candidatesTitle')} aria-describedby={`pf-gen-help-${job.jobId}`} aria-activedescendant={optId(i)} aria-orientation="horizontal"
        className="pf-gen-strip" data-testid={TID.candidates} onKeyDown={onKey} style={{ gridTemplateColumns: `repeat(${cands.length}, minmax(0, 1fr))` }}>
        {cands.map((c, k) => {
          const st = candidateState(c);
          return (
            <li key={c.index} id={optId(k)} role="option" aria-selected={k === i} aria-label={`${label(k)} · ${gx(lang, 'generate.notLooked')}`} data-testid={TID.candidate(k)} data-state={st}
              className={`pf-gen-opt${k === i ? ' is-active' : ''}`} onClick={() => setActive(k)}>
              {c.url ? <img className="pf-gen-thumb" src={generateApi.candidateUrl(job.projectId, job.jobId, c.index)} alt="" loading="lazy" /> : <span className="pf-gen-thumb is-gone" aria-hidden="true" />}
              <span className="pf-gen-cap">{label(k)}{c.w && c.h ? <> · <bdi dir="ltr">{gs(lang, 'candidateSize', { w: c.w, h: c.h })}</bdi></> : null}</span>
              <span className="pf-gen-muted">{st === 'applied' ? gs(lang, 'candidateApplied') : st === 'gone' ? gs(lang, 'candidateGone') : gx(lang, 'generate.notLooked')}</span>
            </li>
          );
        })}
      </ul>
      {open !== null && cands[open]?.url && (
        <figure className="pf-gen-big">
          <img src={generateApi.candidateUrl(job.projectId, job.jobId, cands[open]!.index)} alt={`${label(open)} · ${gx(lang, 'generate.notLooked')}`} />
          <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>{gs(lang, 'candidateClose')}</Button>
        </figure>
      )}
      <div className="pf-gen-actions" style={{ gridTemplateColumns: `repeat(${cands.length}, minmax(0, 1fr))` }}>
        {cands.map((c, k) => {
          const ok = choosable(c) && !busy;
          return (
            <div key={c.index} role="group" aria-label={gs(lang, 'candidateActions', { i: k + 1 })} className="pf-gen-act">
              <Button size="sm" variant="primary" disabled={!ok} onClick={() => onChoose(k)} data-testid={TID.choose(k)}>{gx(lang, 'generate.choose')}</Button>
              <Button size="sm" variant="secondary" disabled={!ok} onClick={() => onLibrary(k)} data-testid={TID.library(k)}>{gx(lang, 'generate.libraryOnly')}</Button>
              <Button size="sm" variant="secondary" disabled={!ok} {...(ok && replaceReason ? { disabledReason: replaceReason } : {})} onClick={() => onReplace(k)} data-testid={TID.replace(k)}>{gx(lang, 'generate.replaceSelected')}</Button>
            </div>
          );
        })}
      </div>
      <p className="pf-gen-muted">{gx(lang, 'generate.keptDays')}</p>
      <div className="pf-gen-row"><Button size="sm" variant="ghost" disabled={busy} onClick={onDismissAll} data-testid={TID.dismissAll}>{gx(lang, 'generate.dismissAll')}</Button></div>
    </section>
  );
}
