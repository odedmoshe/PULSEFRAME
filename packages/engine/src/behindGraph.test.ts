/**
 * «מאחורי הדמות» — the graph: resolveSubject, markBehind, describeMoment, the evaluate wiring (W1 owns this file; behind-w1.md). Each todo is named after a check of the plan as corrected by
 * the verifier; the builder turns each into a test. None may be deleted; one that cannot be built is reported with the reason.
 */
import { describe, it } from 'vitest';

describe('W1 — the graph (behind.ts resolveSubject, markBehind; evaluate.ts barePicture, describeMoment)', () => {
  it.todo('resolveSubject: fixed as stored; a point track moves it, a region track also scales it; nothing rotates (subjectPlacement)');
  it.todo('C5: a track with a markLost span: the subject is inactive there (lossFlags weakIsLost=false), active elsewhere, no active or inactive run shorter than H+1 source frames; outside the track inactive');
  it.todo('C7: a ramp at a transition keeps the shown frame\'s subject (evaluate end to end, not only withPictureOf)');
  it.todo('markBehind: under lists only lower pictures with an active subject and no transition; a picture above the title, hidden, deleted or moved away is not under it; behind is absent when under is empty');
  it.todo('C6: on every transition frame of the subject picture (its in layer and the previous clip\'s out layer) the title has no behind');
  it.todo('check 11: a behind title over frames with no subject below gives a graph equal to the same title without behind (no buffer path either)');
  it.todo('check 12: splitting the picture at its middle leaves the graphs of all its frames equal; a trim leaves the uncovered frames without behind');
  it.todo('describeMoment: subject {source, state, active} on pictures and behind {under: clipIds} on overlays; never a point or a shape number (C15)');
  it.todo('a picture deleted or moved out from under the title: the title draws in front there (graph without behind), and back behind when it returns');
  it.todo('check 18: the frame key changes when feather changes and when a point moves; nothing else in the frame changes');
});

