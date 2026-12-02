# ADR-0050 Per-format position keys: a linked format's framing follows the subject («עקבו אחרי הדמות»), no model

Status: **Accepted as built (integration, 2026-12-02; branch `wt/subj-int`). Measured only against a synthetic disc; nobody has looked at the framing.**

## Context
A film is often delivered in more than one shape (16:9, 9:16, 1:1, 4:5). Linked formats (variants) already store per-clip overrides:
a fixed position, scale, hidden, text. A fixed crop of a wide picture into 9:16 loses a subject that moves. The shorts planner
(ADR-0018, `reframe.ts`) already turns a subject track into x keys, but only on clips of a short's own sequence. This track gives a
linked format its own moving framing, from what the project already has: a motion track of the clip's file (made by hand with the
existing tracker, ADR-0015), else the centre. No detector, no model, no new job (`subject-verify.md` C1/C2; lead decisions 2026-12-02).

## Decision
- `VariantOverride.keyframes` (optional, additive): x, y and scale keys of ONE clip in ONE format, clip-local rationals, frame-aligned,
  the master keys' easings. A format without the field projects byte for byte as before.
- One new public op, `set_variant_keyframes` (per property the WHOLE list; null clears a property; `keys: null` clears all three). In
  `ASSISTANT_EXCLUDED_OPS`; LEARN `no('formats')`. Undo is the generic entity diff of the variant (exact; one diff per transaction).
- A read-only planner `planFormatReframe` (core `subjectReframe.ts`), REST `POST /api/v1/projects/:id/variants/:variantId/reframe-plan`
  (observe) and MCP `plan_format_reframe`. It returns at most 200 operations (one per clip), applied by the client or agent as ONE
  transaction (one undo). The editor: the row «עקבו אחרי הדמות · לחצו על הדמות · כמה קרוב» in the format view, an Inspector list of the
  format's keys (delete one, «ביטול העקיבה»), the projected keys on the key strip (read-only).
- Open by default: an edit agent may plan and apply; no gate, no owner-only step.

## What is stored
Keys only: per clip and format, x/y/scale values at frame times (simplified by RDP, ε 0.004 frame widths, at most 2,000 per property).
No box, no face, no score, no per-frame sample, no fingerprint of the plan. The motion track the plan read is the existing ADR-0015 track
(a point or region track the person made); the planner creates no track.

## Precedence (verify C5)
- Format keys win like master keys: in that format they replace the master's keys of the same property AND the format's fixed value of
  that property (before the first key the first key holds). The master's keys of a property the format does not key still apply.
- `set_variant_override` is unchanged (args, description, body): it keeps format keys, as `set_clip_transform` keeps master keys. So
  `ASSISTANT_PROMPT_DIGEST` did not move (checked: the assistant and providers tests pass without re-pinning).
- The planner always writes x and y: an axis that does not move gets ONE key (or a fixed override when nothing moves and the format had
  no keys), never null, so a master camera move cannot leak into the format; warning `master_animation_replaced` when it hides master keys.
- In a keyed format view, a drag of the picture or a slider writes a KEY at the playhead into that property's list (one
  `set_variant_keyframes` with the whole list), never a fixed override that would hide under the keys or wipe them (C6). A property the
  format does not key still gets `set_variant_override`. The drag writes only the axes it changed.

## Override copy and write sites (verify C3/C4)
Every line under core, engine and server that matches `.overrides`, `copyOverrides(` or `shiftKeyframes(` is classified in
`packages/evals/src/overrideSites.allow.ts`; `overrideSites.test.ts` fails on an unlisted line or a stale row (no row is `todo`).
The second guard is a property fuzz (`subjectCopies.property.test.ts`, 5 frame rates, random keys incl. outside the clip and curve
easings): the projected `transformAt` of every format at every unchanged frame is equal before and after split, insert_gap, cut_range,
freeze outside the hold and trim start.

| Site | Rule |
|---|---|
| trim start (`trim_clip`, and `ripple_trim` through it) | shift the format keys by the same delta as the master keys |
| split, freeze (crossing clips), cut_range, insert_gap: the right piece | copy the override, then shift |
| freeze: the held clip | bake: sample the keys at the hold into the format's fixed x/y/scale and drop them |
| speed_ramp, speed curve (divide a clip into parts) | refuse `format_keys_speed` when any format keys the clip (as master keys are refused) |
| duplicate_clips, portrait blur backdrop | verbatim copy |
| replace_clip_asset | keep (time-preserving; the portrait blur relies on it) |
| replace_clip_media | keep and warn `format_keys_kept` (the editor shows it as a notice) |
| slip, speed, reverse, set_clip_speed_ramp | keep, as master keys |
| multicam applyLook (switch angle / set look) | drop and report `dropped: variant_keyframes` |
| multicam healing | not healable when either segment has format keys |
| multicam lookOfClip | does not carry them; `dropped` names them |
| new-id sites (apply_sequence_plan, language variant, templates, own templates, lessons, audiences) | nothing copied: nothing to do |

## Limits
- At most 200 operations per plan (the transaction cap; one undo). A longer film is planned in parts with `clipIds` (refusal
  `plan_too_large` says so); in the editor, a too-long plan is asked again for the selected picture clips (up to 200).
- At most 24,000 format keys in the whole document (all formats, clips, properties), checked only in `set_variant_keyframes` and the
  planner, never on split or copy (the ink precedent). At most 2,000 keys per property (the master keys' cap).
- Skipped with a warning and left as they are: rotated clips, clips with `follow`, clips under a backdrop blur. Stills are centred
  (`still_centred`); a clip with no covering track is centred (`clip_centred`); `track_mostly_lost` when more than half the frames held.
- The planner reads tracks only (none created), so the track limits of ADR-0015 (10,800 samples per track, 43,200 per project, 64
  tracks) are not reached by planning.

## The heuristic and its numbers (a heuristic; nobody has looked at it)
- The shorts planner's numbers unchanged: dead zone 0.08 frame widths, at most 0.6 frame widths a second, a ±0.25 s moving average,
  the median of the first 0.5 s as the start, RDP ε 0.004. x is `cameraPath` on the track's u; y is the same call with the axes swapped
  (`fitScale` is symmetric; same sign). `reframe.ts` is not edited (shorts byte-identical: the shorts unit goldens and `proof:shorts`
  48/48 after the change).
- The end of a clip: `cameraPath`'s average is cut short in the last 0.25 s, so the camera lagged a moving subject there. The format
  planner pads the subject samples beyond both clip edges (continuing the edge velocity for the half window, clamped to the frame;
  an unusable edge is not padded) and cuts the path back. On the proof's synthetic disc (1920×1080 into 9:16, 0.32 frame widths a
  second) the worst |camera − target| over the last 10 frames was 0.1186 frame widths unpadded, 0.0992 holding the edge value, 0.0797
  continuing the velocity (bound: dead zone + 0.02 = 0.10). The same lag remains in the shorts reframe (not changed here).
- `proof:subject` (one sample, 2026-12-02): check 5 (x, 9:16) worst 0.077 of 0.10, check 8 (y, 16:9 cover) worst 0.077, check 7 worst
  step 0.02 = the limit, no fill colour at the frame's edge, export PSNR 47.6–47.9 dB against stills, paused preview equal to
  `render_frame` byte for byte. These are measurements against a synthetic disc on a synthetic texture.
- The real tracker (ADR-0015, model-free LK median flow) on the same disc from a click: a flat white disc kept 6 of 90 usable samples
  (lost from frame 6; the planner then holds and warns `track_mostly_lost`); the same disc with a pattern painted on it kept 90 of 90,
  worst error 2.2 px. A subject with no texture of its own on a textured background is lost by the tracker.

## Not built (and why)
- Automatic face finding («מצאו פנים לבד») and the click-and-follow face detector (shape B'): they wait for the owner's answer on the
  ADR-0039 sentence put to the owner on 2026-12-02 (`subject-verify.md` C2). Storing a face box for every frame (shape B) is rejected
  (C1).
- Matte, depth, finding a person by identity: not in this track.
- Editing format keys on the canvas (MotionPath, dragging keys on the strip, curves): later; version 1 has the read-only strip, the
  Inspector list and the drag-writes-a-key fix.
- Track lists for long clips, a stale-track marker, a per-file subject menu (the default is the newest covering track).
- Perform mode's two-axis camera with zoom for «כמה קרוב» with movement.

## Laptop rows (the owner judges by eye)
- SU-A: a real clip of a person walking across a wide shot, a track made by «לחצו על הדמות», then «עקבו אחרי הדמות» in 9:16: does the
  framing keep the person in view, and does it feel calm or jumpy?
- SU-B: the same at «כמה קרוב» 130 %: does the person stay in view at the clip's start and end?
- SU-C: a plain-coloured subject (a shirt with no pattern) on a busy background: does the tracker keep it (the synthetic flat disc was
  lost after 6 frames)?
- SU-D: a two-clip film in 9:16 and 1:1 together: after one drag in the 9:16 view, is the 1:1 framing unchanged?
- SU-E: the exported 9:16 MP4 played on a phone: does the moving crop look the same as in the editor?

## Evidence
`docs/evidence/subject-proof.json` (13 pass, 1 reported), `shorts-proof.json`, `audiences-proof.json`, `keyframes-proof.json`,
`multicam-proof.json`, the a11y report (states subject-row and subject-keys, he/en, dark/light).
