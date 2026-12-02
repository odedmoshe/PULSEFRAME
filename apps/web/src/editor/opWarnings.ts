/**
 * The warnings a commit's results carry, said to the person (journey audit 2026-12-02, round 3). Ops warn instead of refusing
 * (transition_short_handle, merge_dropped, …); until now only API callers saw them. The notice is the one the make-room notice uses
 * (store.ts notify), not blocking. set_transition's own rows are said by transitionRoomNotice and format_keys_kept by the replace
 * notice (keptKeysNotice), so they are left out here. An unknown code is said in plain words, never as its code. Pure.
 */
import { MERGE_CUES_DROPPED, TRANSITION_HANDLE_WARNING } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';

const KNOWN: Record<string, { he: string; en: string }> = { [TRANSITION_HANDLE_WARNING.code]: TRANSITION_HANDLE_WARNING, [MERGE_CUES_DROPPED.code]: MERGE_CUES_DROPPED };
const OTHER = { he: 'השינוי נשמר עם הערה: אחד הפריטים לא יוצא בדיוק כמו שהיה. כדאי לבדוק את התוצאה, ואפשר לבטל.', en: 'The change was saved with a note: something did not come out exactly as it was. Check the result; you can undo.' };
const SAID_ELSEWHERE: Record<string, string[]> = { set_transition: [TRANSITION_HANDLE_WARNING.code], replace_clip_media: ['format_keys_kept'] };

export function opWarningsNotice(results: readonly { op: string; output?: Record<string, unknown> | null }[] | undefined, lang: Lang): { kind: 'info'; title: string } | null {
  const L = lang === 'en' ? 'en' : 'he';
  const codes = new Set<string>();
  for (const r of results ?? []) for (const w of ((r.output?.warnings as { code?: unknown }[] | undefined) ?? [])) {
    const code = typeof w?.code === 'string' ? w.code : '';
    if (code && !(SAID_ELSEWHERE[r.op] ?? []).includes(code)) codes.add(code);
  }
  if (!codes.size) return null;
  const lines = [...new Set([...codes].map((c) => (KNOWN[c] ?? OTHER)[L]))];
  return { kind: 'info', title: lines.join(' ') };
}
