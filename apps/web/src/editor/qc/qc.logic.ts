/**
 * Pure logic of «בדיקה לפני ייצוא» (wave 8 qc): the count line, the rules of the quiet state with their numbers, and the sound
 * findings of the chosen output. No React, no I/O. A rule of thumb is shown with its number and never as a verdict.
 */
import { CHECK_LIMITS, QC_LIMITS, type SoundChecks } from '@pulseframe/core';
import type { PreflightIssue, PreflightReport } from '../../api.ts';
import { rowsOfFindings, type FindingRow } from '../send/send.logic.ts';

/** `{n}`-style placeholders filled with plain values (the view wraps the numbers in <bdi dir="ltr">). */
export const fill = (template: string, vars: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
/** The template cut into text and variable pieces, so the view can isolate every number. */
export function pieces(template: string, vars: Record<string, string | number>): { text: string; num: boolean }[] {
  return template.split(/(\{\w+\})/).filter((p) => p !== '').map((p) => { const m = /^\{(\w+)\}$/.exec(p); return m ? { text: String(vars[m[1]!] ?? ''), num: true } : { text: p, num: false }; });
}

/** The issues the list shows (the loudness-target one has its own row). */
export const listedIssues = (report: PreflightReport | null): PreflightIssue[] => report?.issues.filter((i) => i.code !== 'no_loudness_target') ?? [];

export interface SoundView { open: FindingRow[]; explained: FindingRow[] }
/** The silence and clipped findings of a measured sound report: those nothing explains, and those the edit explains (not counted). */
export function soundView(sound: SoundChecks | null | 'measuring'): SoundView | null {
  if (!sound || sound === 'measuring' || sound.status !== 'measured') return null;
  const rows = rowsOfFindings(sound.findings, { num: 1, den: 1 });
  return { open: rows.filter((r) => !r.why), explained: rows.filter((r) => r.why) };
}
/** The sound findings with their start frame at the project's rate (a jump lands on a frame). */
export function soundViewAt(sound: SoundChecks | null, rate: { num: number; den: number }): SoundView | null {
  if (!sound || sound.status !== 'measured') return null;
  const rows = rowsOfFindings(sound.findings, rate);
  return { open: rows.filter((r) => !r.why), explained: rows.filter((r) => r.why) };
}

export interface SummaryCounts { blockers: number; warnings: number; notes: number; sound: number | 'measuring' | 'none' }
/** The counts of the line: what the report lists, and the sound findings nothing explains. Nothing is counted that was not measured. */
export function summaryCounts(report: PreflightReport, sound: SoundChecks | null | 'measuring'): SummaryCounts {
  const issues = listedIssues(report);
  const view = soundView(sound);
  return {
    blockers: issues.filter((i) => i.severity === 'blocker').length, warnings: issues.filter((i) => i.severity === 'warning').length, notes: issues.filter((i) => i.severity === 'note').length,
    sound: sound === 'measuring' ? 'measuring' : view ? view.open.length : 'none',
  };
}

/** The rules the quiet state names, each with its numbers; the sound rules only when the sound was measured. */
export function quietRules(frameRate: { num: number; den: number }, soundMeasured: boolean): { key: string; vars: Record<string, string | number> }[] {
  const flashFrames = Math.ceil((frameRate.num * QC_LIMITS.flashClipSeconds.num) / (frameRate.den * QC_LIMITS.flashClipSeconds.den));
  const rules: { key: string; vars: Record<string, string | number> }[] = [
    { key: 'flash_clip', vars: { n: flashFrames } }, { key: 'held_past_picture', vars: {} }, { key: 'title_hidden', vars: {} },
    { key: 'ends_mid_word', vars: {} }, { key: 'cut_mid_word', vars: { n: QC_LIMITS.wordMarginFrames } },
  ];
  if (soundMeasured) rules.push({ key: 'silence', vars: { db: CHECK_LIMITS.silenceDbfs, s: CHECK_LIMITS.silenceSeconds.num / CHECK_LIMITS.silenceSeconds.den } }, { key: 'clipped', vars: { n: CHECK_LIMITS.clippedSamplesPerBlock } });
  rules.push({ key: 'wordsOnlyTimed', vars: {} });
  return rules;
}

/** The seconds one slowed source frame stays, for the reason `slow_speed`. */
export const slowSeconds = QC_LIMITS.slowFrameSeconds.num / QC_LIMITS.slowFrameSeconds.den;
