# ADR-0034: The drawn carrier and «ציור חי», the live drawing

Status: **Accepted (lead, 2026-12-01); integrated and merged.** On the integration branch, one run each: `pnpm proof:ink` 12/12,
`proof:editor-interactions` 156/156 (before the last merge), `baseline:keys --check` and `trend-baseline --check` 0 differences.
After the merge to the main branch only typecheck and the unit tests were rerun. The 10× parse bound of the argument schema is
accepted. Measured in headless Chromium only: nobody has looked at a drawing or drawn with a pen, a touch screen or a real hand.

## Context
Creators want to draw over the picture (circle a detail, underline, sign, scribble) and have the marks appear in the film as they were
drawn. A later track (trip map) needs the same kind of non-text picture clip on a titles track. The plan's first carrier, an empty
title with an `ink` field, would have made about 79 `type === 'text'` sites treat a drawing as a title unless each was guarded
(ink-verify C1). A new clip kind makes the compiler name every site and makes a site that tests `type === 'text'` skip a drawing.

## Decisions
1. **One clip kind `type: 'drawn'`** on titles tracks, with a discriminated payload `drawn: { kind: 'ink', … } | { kind: 'map', … }`,
   one predicate (`isDrawnClip`), one refusal for text ops (`drawn_not_text`), one shift hook (`shiftDrawn`), one summary for agents,
   one compositor dispatch to a per-kind painter registry, one frame-key rule. **No schema version bump**: an older build refuses a
   document holding a drawn clip whole (strict union; archive import says "cannot be read by this version"); a document without one is
   byte-identical (proof I1, plus `baseline:keys --check` 0 differences and `proof:trend-baseline --check` 348 hashes, 0 differ).
2. **The stored form** (`packages/core/src/inkContract.ts`): a stroke is `{ brush, color, width, at, n, pts }`; `pts` packs each point
   as 6 bytes (x int16, y int16 absolute around the clip's anchor in 1/10 000 of the frame height, dt uint16 ms) in base64url without
   padding, exactly 8 characters a point, canonical by construction (no spare bits). Colours upper-case `#RRGGBB`; speeds an enum.
   The op arguments stay readable integer arrays, so the op log is readable beside the packed state.
3. **Caps**: 2 000 points a stroke, 200 strokes and 8 000 points a drawing (schema), 24 000 drawing points in a project (in `add_ink`
   only, C6: a split or duplicate near the cap must not fail validation; a split stores the strokes twice, 6 bytes a point a copy).
   The op's argument schema bounds only parsing, at ten times the stroke and stroke-count caps, so the op answers a cap + 1 with its
   own sentence. Refusals count strokes from 1 in English and Hebrew; `details.stroke` keeps the zero-based index.
4. **The play rule**: at clip-local time t the drawing shown is D(t) = floor((offset + t + 1/fps) · 1000 · speed) ms of drawing, exact
   on rational time (taps and the shutter included); play `all` shows everything from the first frame. Split right halves and
   trim-start move `offset`; a start moved left gives a negative offset (the drawing starts later), never clamped.
5. **Fade (C7)**: a drawn layer fades through the layer buffer (drawn opaque, faded once), so crossings of strokes do not darken.
6. **Editor**: Shift+D or the stage header's «ציור» on a paused frame; the mode owns every key in the capture phase; Ctrl+Z removes the
   last session stroke only; each stroke is simplified once at pen-up (`simplifyInkStroke`, RDP at 6 units); the session ghost is
   `add_ink` with play `all` on a copy of the document (C2), never stored; «סיום» is ONE commit of `add_ink` (one undo).
7. **Agents**: `add_ink` / `edit_ink` on MCP and REST as ordinary ops; `get_timeline` gives counts and the box, never the packed
   points; no REST `/ink` route. Left out of the in-editor assistant's op list so its reviewed prompt is unchanged.
8. **Privacy (C12)**: a drawing is pixels agents can see (`render_frame`, stills, exports) and its summary is in `get_timeline`. A
   child's handwritten name in a drawing survives an archive "without family details". Drawings are not called "not people data".

## Cut (version 1)
Chalk; pressure (fixed width per stroke); wiggle; the eraser and re-opening a drawing (`edit_ink` changes play, speed and the fade
only); speeds other than «כפי שצויר» 1× and «הכול מיד»; the localStorage session mirror; the REST ink route; cross-host
simplification equality (I2), byte equality of the wet overlay with the stored stroke (I16), the BigInt path.

## Verified (integration, one run each, this machine, headless Chromium)
- `pnpm proof:ink` on the tree merged with the lead's branch of 2026-12-01: 12/12 checks (I1, I3, I4, I5, I6, I7, I9, I11, I12, I13, I15, I17); I5 export PSNR marker 37.35 dB,
  highlighter 43.49, neon 37.76 (one sample each); I17 the stage canvas after pen-up equals the server still of the ghost document
  byte for byte at frame 0 (640×360).
- Unit tests of core, engine (Node pixel stand-in, a labelled test double), web (no DOM: pure functions and the key handler), server
  MCP; ops-fuzz 60 seeds.
- One timing sample, not a gate: W1 measured a commit at the 24 000-point cap at 54 ms against 31 ms without (1 000 clips, load unknown).

## Not verified
- Nobody has looked at a drawing, its playback or its brushes. No pen, no touch screen, no real hand has drawn one. What reaches the
  screen past the stage canvas is not measured (headless Chromium here shows the 2D canvas black in page screenshots).
- The wet overlay (display size) against the committed stroke (frame size) differs by design (C3); not measured.
- Windows, other browsers, a GPU-backed canvas.
