/**
 * The Inspector line «למדתי N שלבים מהקליפ הזה · החילו גם על…» (wave 8 teach). Mounted once in Inspector.tsx under the clip header.
 * - the owner's own session only (state.actor 'user:local'); a single selected clip the document still holds, the main version
 *   (no format viewed);
 * - fetches api.deriveLesson when the inspected clip changes and after a revision event that names the clip or a partner, debounced
 *   300 ms; a 501 or any failure shows nothing (never a dead button; the dialog says why when it is opened by the palette);
 * - shows only for ≥ 1 learnable part: a plain button (TEACH_TESTIDS.chip, data-count), reachable with Tab, never a popup; Enter or a
 *   click opens the dialog (teachSurface.set({ clipId })).
 * Nothing is drawn while the lesson routine (core LESSON_OPS_BUILT) is not built.
 */
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { LESSON_OPS_BUILT } from '@pulseframe/core';
import { api } from '../../api.ts';
import { useEditorState } from '../store.ts';
import './teach.css';
import { clipAndPartners, eventNamesAny, lessonClipId } from './teach.logic.ts';
import { teachSurface, TEACH_UI_BUILT } from './teach.state.ts';
import { teachStrings } from './teach.strings.ts';
import { TEACH_TESTIDS as TID } from './teach.testids.ts';

/** Digits drawn in <bdi> so a number stays whole inside a Hebrew sentence. */
export const withBdi = (text: string): ReactNode[] => text.split(/(\d+)/).map((p, i) => (/^\d+$/.test(p) ? <bdi key={i}>{p}</bdi> : p));

export function TeachChip(): ReactElement | null {
  const { state } = useEditorState();
  const clipId = LESSON_OPS_BUILT && TEACH_UI_BUILT ? lessonClipId(state) : null; // null once the document no longer holds the clip (an undo removed it)
  const [count, setCount] = useState(0);
  const [tick, setTick] = useState(0);
  const partners = useMemo(() => (clipId ? clipAndPartners(state.doc, clipId) : []), [clipId, state.doc]);
  const latest = state.activity[0];
  // a revision event that names the clip or a partner asks again (the chip's own first reading is the effect below)
  useEffect(() => { if (clipId && latest && eventNamesAny(latest, partners)) setTick((t) => t + 1); }, [latest?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setCount(0);
    if (!clipId || !state.doc) return;
    let live = true;
    const projectId = state.doc.id;
    const abort = new AbortController(); // a request still out when the clip goes (or the selection moves) is dropped, not answered
    const timer = setTimeout(() => {
      // any failure — a 404 for a clip that vanished meanwhile, a 501, the network — is "nothing to show", never a console error
      api.deriveLesson(projectId, clipId, abort.signal).then((l) => { if (live) setCount(l.parts.length); }, () => { if (live) setCount(0); });
    }, 300);
    return () => { live = false; clearTimeout(timer); abort.abort(); };
  }, [clipId, tick, state.doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!clipId || count < 1) return null;
  const S = teachStrings(state.lang);
  return <button type="button" className="pf-teach-chip" data-testid={TID.chip} data-count={count} onClick={() => teachSurface.set({ clipId })}>{withBdi(S.chip(count))}</button>;
}
