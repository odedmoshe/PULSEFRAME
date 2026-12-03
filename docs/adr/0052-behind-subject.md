# ADR-0052 «מאחורי הדמות»: a title or drawing behind a hand-drawn subject shape (shapes only, no model)

Status: **Accepted as built (integration, 2026-12-02; branch `wt/behind-pre`). Verified on synthetic fixtures in headless software Chromium only; nobody has looked at a real photo or clip, and nothing is timed.**
Sources: `.artifacts/wave8/behind-verify.md` (C1–C18), `.artifacts/wave8/decisions.md` (behind row), the pre-pass `685dd33`.

## Decision
A picture or video clip may carry a `subject`: an ellipse, a rectangle or a polygon of up to 32 points drawn by the owner (or an agent),
fixed or following an existing point or region motion track. A title or drawn clip may carry `behind: true`. On each frame the
evaluator (`markBehind`) lists, for every behind overlay, the subject pictures below it in the layer order; the compositor KNOCKS OUT
the union of their coverage from the overlay's own buffer (`destination-out` of an alpha-only plane), so the picture shows through
the letters where the subject is. Two public ops, `set_clip_subject` and `set_clip_behind`, both registered (REST, MCP, UI through
`Store.commit`, undoable as one two-op transaction), both in `ASSISTANT_EXCLUDED_OPS` (the assistant prompt digest is unchanged).

### Why knock-out, not a redraw of the subject on top
- Privacy regions (ADR-0015) are drawn on the picture before effects: the hole shows the already-hidden picture. A redraw would have
  to repeat them; the coverage module never touches picture pixels.
- An adjustment layer between the picture and the title (ADR-0016): the hole shows the adjusted picture, consistent with its
  surroundings; a redraw would show the raw subject.
- A blend mode on the picture: the hole shows the blended picture, which is what the owner sees there.
- Speed, reverse, freeze, stutter and velocity ramps: the subject is resolved at the picture's own shown source frame
  (`withPictureOf` carries `subject`, C7), as regions and stabilisation are.

### Where knock-out is not the true layered result (C1)
Equal to "title really under the subject" only for an opaque picture with the normal blend. With picture alpha a_p (opacity × edge),
title alpha a_t, frame-before F and picture P, coverage is multiplied by a_p; the title's own weight is then right, and the rest
differs by **a_t·a_p(1−a_p)(F−P)**, at most a quarter of |F−P| at a_p = ½ (a picture fading in or out by keyframed opacity). Accepted.
Pixel-moving effects on the picture (distort, motion, time taps) are not followed by the shape.

### Pictures between, transitions, tracking loss, masks
- C2: for each subject picture j, its coverage is multiplied by (1 − rect_k·o_k) for every picture k with j < k < title (k's own placed
  rectangle and opacity): B-roll over A-roll hides the A-roll's subject. Exactly right for opaque rectangular pictures; a see-through,
  masked or blended picture between (and, per W1, a picture between that is itself in a transition or a still with `hasAlpha`) is
  warned as `behind_covered`.
- C6: a subject picture in a transition (its `in` side and the previous clip's `out` side) contributes nothing: the title is shown
  in front for the whole transition, labelled (`behind_in_transition`, panel line). Dissolve weighting is left for later (L3).
- C5: a tracked subject on a frame flagged by `lossFlags(track, fps, weakIsLost=false)` or outside the track contributes nothing (title
  in front), with the closing filter bounding the switching (runs ≥ H+1 source frames, H = ceil(fps/3)): one change, not a flicker
  (ADR-0009). A shape moves with the point and scales with a region track; it never rotates or changes outline (worded so in the panel).
- The picture's own mask is not intersected with the shape in v1: `subject_masked` warns where the shape reaches past it.
- Preflight (item 14, `preflight.behind.ts`) walks the frames of the behind clips' spans as the tracking rows do (C13); five warnings,
  none blocks (`behind_no_subject`, `behind_in_transition`, `subject_track_loss`, `behind_covered`, `subject_masked`), at most
  `MAX_BEHIND_RUNS` = 20 rows per code and clip plus one summing row. The export sheet words all five from i18n `behind.preflight.*`.

### Not the gated template (C9)
`tpl.text-behind-subject` «טקסט מאחורי הדמות» stays gated (`needs_capability`, needs video segmentation) with its reason string
unchanged: a template cannot draw a shape around a person. The hand-drawn feature is a different thing and does not lift that gate.

## What is built
- core (pre-pass): schema fields, `subject.ts` contract (shapes, `SUBJECT_RULE`, refusals with next steps, sentences, preflight codes and
  severities), validation (polygon box derived and re-derived by one function, C12; points quantised; no motion track on a still),
  copy sites (split/paste/duplicate carry both fields; the subject is cleared where the file changes; remove_motion_track and
  remove_asset refusals name `set_clip_subject subject=null`; own templates list both as NOT kept).
- engine W1: `markBehind` (graph indices final after follows), the C2/C5/C6/C7 rules; server preflight rows.
- engine W2: `subjectCoverage` (one integer module, the same bytes in Node and Chromium), a frame-sized scratch slot 19
  (`BEHIND_KNOCKOUT_SLOT`) drawn by sub-rectangle with `destination-out` (C3, C4); `drawBehindPlain` for a behind overlay with no other
  look: drawn straight onto the frame outside the coverage box and only the box through a buffer; `hasLook` does not test `behind`.
  The coverage box is cut to the frame grown by the feather pad and trimmed to its non-zero bytes. No coverage cache.
- web W3: Place block «מאחורי הדמות» and Mask block «הדמות בתמונה» (only when `BEHIND_UI_BUILT && BEHIND_GRAPH_BUILT &&
  BEHIND_COVERAGE_BUILT`), the drawing mode «סמנו את הדמות» with a keyboard path (polygon default), the dashed outline and the honesty
  line «הקצוות הם הצורה שציירתם, לא זיהוי של הדמות».
- render-fuzz has `behind` in its feature mix.

## Departures from the plan (as built and integrated)
1. CUT per decisions: the matte consumer and its route/checks (no `matte` member reserved), the cut-out source, stickers (`behind` on
   media clips), choke. Feather stays.
2. W2: coverage box cut to the frame grown by the pad, then trimmed; `hasLook` ignores `behind`; plain behind overlays go through
   `drawBehindPlain`. No conflict with W3's expected numbers in the end (B1, B2, B4, B5, B8 passed unchanged).
3. Integration: `drawBehindPlain` clipped the direct draw to ONE path of four rectangles. In headless Chromium that changed the
   antialiased edge of the rounded title box by one level (11 pixels in B11; 20 of 921 600 bytes on a bare 640×360 canvas, 0 with four
   one-rectangle clips). Now each rectangle is its own clip (the overlay is placed up to four times, each pixel once). Cost: up to four
   extra text placements per behind title per frame where the coverage box is inside the frame — not timed.
4. W1: two more cases count as see-through for `behind_covered` (a picture between that is in a transition; a still with `hasAlpha`).

## Verified here (worktree `wt/behind-pre`, headless Chromium software canvas, synthetic fixtures)
`pnpm proof:behind`: 20 checks (B1, B2, B4–B8, B10–B15, B18, C2, C5, C7, C12, U1, U2). Runs: 1st 16/20 (B6, B7, B11, C7 failed),
2nd 19/20 (B6), 3rd 19/20 (B6), 4th 20/20, 5th 20/20 (with samples), 6th 20/20 (after merging the head at 236bc99). One sample each (5th run):
- B1 57 600 pixels at 255 (= 320×180), 0 others wrong; B2 ellipse area 0.126 % off πab (limit 0.2 %), triangle 0.001 % (limit 0.5 %);
  B4 ramp 16 px for r = 4 (want 15…17), asymmetry 0, 50 % crossing at 160.00; B5 0 of 528 formula cells differ;
  B6 10 of 10 Node/Chromium coverage digests equal (107 546 bytes); B7 0 of 24 344 hole pixels, 0 of 129 123 outer title pixels
  (492 of them the title's own antialiased edge), 0 of 74 665 outside; B8 worst 0.50/255 over 38 416 edge pixels (limit 1);
  B11 6 of 6 stills byte-identical to behind off; behind_no_subject 0…59; C2 0 of 11 820 covered and 0 of 11 820 open pixels wrong;
  C5 runs 15, 30, 15 (shortest 15 ≥ H+1 = 11), in front 15…44 for a markLost span 25–35, preflight lists the same 30 frames;
  C7 0 of 20 transition layers with the wrong subject; U2 paused preview = still at frames 5, 25, 50, export mean |Δ| 1.65/255 (≤ 6).
- Regression runs (one each unless said): typecheck exit 0 (twice: before and after merging the head at 236bc99);
  `pnpm test` 10105 passed / 6 failed / 11 skipped / 13 todo over 943 files (733 s) — two failures were integration defects
  (drawnSites allow-list, the knock-out call pattern test), one a fuzz stream shift (interchange-fuzz, made deterministic), three
  timing under load (importQueue, voiceClean ×2: pass alone); the changed and behind files after the fixes and after the merge:
  16 files, 140 tests passed. ops-fuzz at 60 seeds passed (its never-accepted list is empty, so both ops were accepted).
  audit:a11y 0 findings (twice; a third run after the merge found 1 in the capture track's state with shown=false, then 0 alone);
  audit:testids PASS (before the merge); proof:editor-interactions 197/198 then 198/198 (story dialog close timing, unrelated);
  conformance:render-fuzz 2/2 (33 frames with a subject, preview mean 0, export ≤ 2.56); proof:adjust 13/13; proof:tracking 26/26;
  proof:trend-baseline 348 of 348 pixel hashes unchanged (the rewritten file was not kept); proof:templates 147/147 with
  `tpl.text-behind-subject` still refused 409 needs_capability, reason unchanged; conformance:opacity 13/13; proof:phase7 33/33.
  Assistant prompt digest unchanged (sha256:d0413fa0…ab73; localChat.test.ts).

## Not established
- How a drawn shape looks on a real photo or a real clip; nobody has looked (only synthetic discs on flat colour).
- Any timing: playback cost with 1 and 3 behind titles at the playing size (short side ≤ 540) and at 1080 (C3); the four-clip
  placement of the integration fix adds draws.
- The owner's GPU-backed preview canvas: `destination-out` rounding and the one-rectangle-clip exactness were measured in headless
  software Chromium only (C4).
- The dashed outline element was found present (U1) but never measured against the drawn shape; the light-theme contrast fix for
  «סיום» was not re-audited by W3 (the a11y audit of this integration covers what it scans).
- B4's ramp bounds (4r ± 1) are W3's reading of "4r+1"; the measured ramp is 4r.
- The C1 bound is arithmetic, not measured on a fading picture.

## Laptop rows for the owner (by eye, real footage)
1. Draw an ellipse around a person in a real photo, put a title behind: do the letters go behind the person cleanly, with feather 0
   and with a small feather?
2. The same on a short real clip with a point track (and a region track): does the shape follow; does the title come to the front
   (once, without flicker) where the track is lost?
3. A crossfade between two photos with behind titles: the title pops to the front for the dissolve — acceptable?
4. Playback in the owner's Chrome with 1 and with 3 behind titles, at the playing size and paused at 1080: smooth? (ms per frame if the
   timing overlay is on.)
5. Paused preview against an exported frame on the GPU canvas: any visible edge difference around the letters?
