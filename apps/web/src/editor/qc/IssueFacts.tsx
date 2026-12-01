/**
 * The numbers behind a preflight row, in words (wave 8 qc): the frame range of any row that has one, and for the qc codes the
 * `measured` keys (frames / minFrames, heldFrames / atStart, wordStartMs / wordEndMs / cutMs / approximate, more / listed),
 * each labelled a rule of thumb. Never quotes a transcript word and never says the film is fine.
 */
import type { ReactElement } from 'react';
import { dictionaries } from '@pulseframe/i18n';
import type { PreflightIssue } from '../../api.ts';
import { Say } from './Say.tsx';

export function IssueFacts({ lang, issue, frames }: { lang: 'he' | 'en'; issue: PreflightIssue; frames: string }) {
  const D = dictionaries[lang];
  const m = issue.measured ?? {};
  const has = (k: string) => typeof m[k] === 'number';
  const lines: ReactElement[] = [];
  if (issue.range) lines.push(<small key="r">{frames} <bdi dir="ltr" className="num">{issue.range.startFrame}–{issue.range.endFrame}</bdi></small>);
  if (issue.code === 'flash_clip') {
    if (has('frames')) lines.push(<small key="f"><Say t={D['qc.frames']} vars={{ n: m.frames! }} />{has('minFrames') && <> · <Say t={D['qc.rule.flash_clip']} vars={{ n: m.minFrames! }} /></>}</small>);
    lines.push(<small key="i">{D['qc.flash.ignore']}</small>);
  } else if (issue.code === 'held_past_picture') {
    if (has('heldFrames')) lines.push(<small key="h"><Say t={D['qc.frames']} vars={{ n: m.heldFrames! }} /> · {m.atStart ? D['qc.held.start'] : D['qc.held.end']}</small>);
    if (!issue.fix) lines.push(<small key="n">{D['qc.held.noFix']}</small>);
  } else if (issue.code === 'ends_mid_word' || issue.code === 'cut_mid_word') {
    if (has('wordStartMs') && has('wordEndMs') && has('cutMs')) lines.push(<small key="w"><Say t={D['qc.word.times']} vars={{ a: m.wordStartMs!, b: m.wordEndMs!, c: m.cutMs! }} /></small>);
    if (m.approximate) lines.push(<small key="a">{D['qc.word.approximate']}</small>);
    if (has('more')) lines.push(<small key="m"><Say t={D['qc.word.more']} vars={{ n: m.more!, m: m.listed ?? 0 }} /></small>);
  } else if (issue.code === 'title_hidden') {
    lines.push(<small key="t">{D['qc.rule.title_hidden']}</small>);
  }
  const qc = ['flash_clip', 'held_past_picture', 'title_hidden', 'ends_mid_word', 'cut_mid_word'].includes(issue.code);
  if (qc) lines.push(<small key="rt">{D['qc.ruleOfThumb']}</small>);
  return <>{lines}</>;
}
