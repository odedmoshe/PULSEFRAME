/**
 * pnpm proof:behind — «מאחורי הדמות» (wave 8 behind; behind-plan.md §6 as corrected by behind-verify.md C18 and decisions.md: SHAPES
 * ONLY). LEAD: the entry point and the list of checks. W3 owns both part files and builds the checks there:
 *   behind-proof.render.ts (B1–B18, C2, C5, C7, C12 below: Node, the server's stills and export, headless Chromium for the digest)
 *   behind-proof.ui.ts (U1, U2: the editor in Chromium).
 * Until every part is built it runs nothing and exits 2 (blocked), the code the proofs use for "cannot run here", never a pass.
 * Fixtures are SYNTHETIC only, made at proof time in a temporary folder and deleted after the run:
 *   F1 a 640×360 PNG, background #204060 with a disc #E0C040 at (400, 170) r = 90 (raw RGBA written, encoded with ffmpeg);
 *   F2 a 2 s, 30 fps, 320×180 H.264 clip of the same scene, the disc moving +2 px per frame in x.
 * The overlay is a TITLE with a solid #FF00FF background box (stickers are cut: no `behind` on a media clip). No matte, no cut-out
 * (verifier C10, C11: checks 16, 17 and 20 of the plan are CUT, and so is check 3, choke).
 *
 *  B1  Node: a rect subject on integer bounds, feather 0, gives exactly 255 inside and 0 outside, the 255 count equal to its area.
 *  B2  Node: the ellipse area within 0.2% of πab; a triangle's within 0.5%.
 *  B4  Node: feather r gives a symmetric ramp of 4r+1 px, its 50% crossing within 0.5 px of the edge.
 *  B5  Node: union, opacity and C2 occlusion match their integer formulas for every byte pair of a 16×16 grid.
 *  B6  the coverage SHA-256 from Node equals the one computed in headless Chromium for 10 seeded inputs (shapes, rotations, scales,
 *      feathers, an occluder) — the same module, loaded in the page.
 *  B7  still (render_frame) of F1 with the title behind an ellipse equal to the disc (feather 0): pixels inside the disc shrunk by 2 px
 *      equal F1 byte for byte; title pixels outside the disc grown by 2 px equal #FF00FF; pixels outside the title equal F1.
 *  B8  with feather 4 px the still's profile across the edge equals the Node coverage applied as αT·(255−m)/255 within 1/255.
 *  B10 F2 with a shape following a motion track set exactly with `edit_motion_track set`: at frames 0, 15, 30 and 45, inside the moved
 *      disc (shrunk 2 px) the frame equals the same frame rendered without the title.
 *  B11 a behind title over frames with no subject below is byte-identical to the same project with behind off, also for a subject
 *      that does not touch the title (verifier "most likely" 3); preflight lists behind_no_subject with the exact range.
 *  B12 splitting the picture at its middle leaves all 60 frames byte-identical; a trim, then moving the title onto the uncovered part,
 *      gives that frame in front plus the preflight row.
 *  B13 the two-op transaction [set_clip_subject, set_clip_behind] is one undo: after undo the document equals (canonical JSON) the one
 *      before; redo restores the subject and behind.
 *  B14 remove_motion_track is refused while a subject follows the track (the hint names set_clip_subject); with unbind the subject is gone.
 *  B15 with a transition on the picture, its transition frames (both the incoming and the previous clip's outgoing side, C6) show the
 *      title in front, and preflight lists behind_in_transition there.
 *  B18 the frame key changes when the feather changes and when a point moves; nothing else in the frame changes.
 *  C2  B-roll on V2 over A-roll on V1 with the subject on V1 and the title on top: where the opaque V2 rectangle covers the subject the
 *      title has NO hole (equals the frame with behind off there).
 *  C5  a track with a markLost span: the title is in front there and behind elsewhere; no run of either is shorter than H+1 source
 *      frames (H = ceil(fps/3)); preflight subject_track_loss lists the span.
 *  C7  a velocity ramp at a transition keeps the shown frame's subject.
 *  C12 a polygon without a box is accepted from REST and from MCP, and the box stored equals polygonBox of the points.
 *  U1  (C18 check 19) editor, keyboard only: select the title, Place tab «מאחורי הדמות» → «סמנו את הדמות», arrows + Space × 4 + Enter:
 *      exactly one history entry; the dashed outline element is present with the honesty line; Escape before Enter commits nothing.
 *  U2  (check 9) the paused editor preview equals the still byte for byte at three frames, and the exported frame is within 6/255
 *      (the render-fuzz bound).
 * Must stay green: typecheck, test, audit:a11y, audit:testids, proof:editor-interactions, proof:tracking, proof:adjust, proof:phase7,
 * conformance:render-fuzz (behind added to its feature mix), conformance:opacity, proof:trend-baseline (no hash changes), the drawn
 * carrier tests, the op fuzz suites, proof:templates (the gated «טקסט מאחורי הדמות» unchanged, C9).
 * Not provable here (the laptop): a drawn shape on a real photo and a short real clip, looked at by the owner; playback cost per frame
 * with one and three behind titles at the playing size and at 1080 (C3, several samples); paused preview vs still in the owner's
 * Chrome with a GPU canvas (destination-out rounding, C4).
 */
import { BEHIND_PROOF_RENDER } from './behind-proof.render.ts';
import { BEHIND_PROOF_UI } from './behind-proof.ui.ts';

/** One part of the proof: built or not, and its checks (id → run). Each run returns true (pass) or a failure sentence. */
export interface BehindProofPart { built: boolean; checks: Record<string, () => Promise<true | string>> }
const parts = { render: BEHIND_PROOF_RENDER, ui: BEHIND_PROOF_UI };
const pending = Object.entries(parts).filter(([, p]) => !p.built).map(([k]) => k);
if (pending.length) {
  console.error(`behind-proof: not built yet (parts pending: ${pending.join(', ')}); nothing was measured`);
  process.exit(2);
}
let failed = 0;
for (const [name, part] of Object.entries(parts)) {
  for (const [id, check] of Object.entries(part.checks)) {
    const r = await check();
    console.log(`${r === true ? 'PASS' : 'FAIL'} ${id} (${name})${r === true ? '' : `: ${r}`}`);
    if (r !== true) failed++;
  }
}
process.exit(failed ? 1 : 0);
