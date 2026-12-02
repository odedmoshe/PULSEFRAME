/**
 * A transition added in the editor makes room for itself (audit 2026-12-02, lead decision D7): every set_transition the editor sends
 * with a type asks for makeRoom (the previous clip's end is trimmed by the frames the transition lacks, and the track closes up, in
 * the same undoable step), and the commit's result becomes a short notice: what was trimmed (with undo as the way back), or, where
 * no room could be made, the warning that a picture holds still for part of the transition. REST and MCP callers choose for
 * themselves. Pure; the store applies it in commitNow.
 */
import { TRANSITION_HANDLE_WARNING, type OpCall } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';

/** `ops` with makeRoom: true on each set_transition that sets a type and does not say otherwise. */
export function withMakeRoom(ops: readonly OpCall[]): OpCall[] {
  return ops.map((c) => {
    if (c.op !== 'set_transition') return c;
    const args = c.args as Record<string, unknown> | undefined;
    return args && args.type !== null && args.makeRoom === undefined ? { ...c, args: { ...args, makeRoom: true } } : c;
  });
}
export const TRANSITION_ROOM_STRINGS = {
  he: { trimmed: (n: number) => `כדי שלמעבר יהיה חומר, קוצרו ${n} פריימים מסוף הקליפ הקודם והרצועה נסגרה. ביטול מחזיר את המצב הקודם.` },
  en: { trimmed: (n: number) => `To give the transition real pictures, ${n} frames were trimmed off the end of the previous clip and the track closed up. Undo puts it back.` },
} as const;
/** The notice of a commit's set_transition results, or null when nothing was trimmed and nothing holds. */
export function transitionRoomNotice(results: readonly { op: string; output?: Record<string, unknown> }[] | undefined, lang: Lang, transactionId?: string | null): { kind: 'undo' | 'info'; title: string; undoes?: string } | null {
  let frames = 0, holds = false;
  for (const r of results ?? []) {
    if (r.op !== 'set_transition') continue;
    for (const m of (r.output?.madeRoom as { frames: number }[] | undefined) ?? []) frames += m.frames;
    if (((r.output?.warnings as { code?: string }[] | undefined) ?? []).some((w) => w.code === TRANSITION_HANDLE_WARNING.code)) holds = true;
  }
  const L = lang === 'en' ? 'en' : 'he';
  if (holds) return { kind: 'info', title: TRANSITION_HANDLE_WARNING[L] };
  if (frames) return { kind: 'undo', title: TRANSITION_ROOM_STRINGS[L].trimmed(frames), ...(transactionId ? { undoes: transactionId } : {}) };
  return null;
}
