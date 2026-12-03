# ADR-0048 Timeline interchange: own TypeScript OTIO and FCP7 XML, import as one internal op

Status: **Accepted as built (integration, 2026-12-02; branch `wt/ix-int`).**

## Decision
- Export one sequence (optionally a linked format / audience or language version: the projected result is written, note `ix_variant`)
  as OpenTimelineIO JSON (`.otio`) and FCP7 XML (`xmeml` v4: cuts, track order, times, links, Cross Dissolve, markers only). Import
  OpenTimelineIO only. Own pure TypeScript in `packages/core/src/interchange/` (no fs/net import; a test walks the folder). No new
  dependency, no schema change. CUT from v1: EDL (with timecode / drop-frame), XML speed (`timeremap`), XML audio levels and fades,
  FCPXML, AAF, bundles, the export-sheet tile, the title-marker tick box, an add-file button in the import dialog, `relativePath`
  matching, pinned upstream OTIO samples (hand-written fixtures instead).
- Import is the INTERNAL op `apply_timeline_import` (v1). The server reads the file with the core reader, binds media (content hash,
  then exactly one file of the same name, then the owner's choice), plans with the core planner and commits ONE op with allowInternal:
  REST `POST /api/v1/projects/:id/timeline-import` (edit) and `/timeline-import/plan` (observe, read-only), MCP `import_timeline` and
  `plan_timeline_import`; export `GET …/timeline-export` (observe) and MCP `export_timeline`. No public op, so neither assistant
  prompt digest moved and no client can send already-snapped times. The answer is JSON `{fileName, mimeType, text, notes}`, never a
  header (Hebrew names); the web makes the Blob download.
- One import = one op = one revision = one undo, whatever its size: the 200-op cap is a REST transaction cap and does not apply to one
  op. Proven at the cap: a 2,000-clip file is one `apply_timeline_import`, one revision, and one undo restores the document byte for
  byte (interchangeContracts.test.ts); 2,001 clips are refused 422 `ix_too_large` before planning.
- A failing clip never refuses the file (verify C10): the op runs the existing guards clip by clip (asset kind, source bounds with
  speed, frame alignment, assertFree, the add_clip freeze rules) and skips a clip that fails into `output.skipped` (note
  `ix_clip_skipped` with the reason); transitions go through `checkTransition`, links through `link_clips`' own body (made before
  crossfades), crossfades through `set_audio_crossfade`'s own body; one that fails is left off its placed clip (`ix_transition_dropped`,
  `ix_link_dropped`). Markers off the frame grid are skipped (key `m<i>`). The op refuses only `ix_empty` (nothing placed at all) and
  passes the sequence cap of `add_sequence` through.

## Time rules (ADR-0003)
- OTIO numbers are read as their source text (JSON.parse's reviver context) by an own decimal parser (≤ 40 digits, |exponent| ≤ 30;
  "24.0" is an integer; Infinity / NaN / 1e400 refused). All arithmetic in BigInt fractions; no double in the reading path.
- Rates: integers; within 1e-6 of k·1000/1001 (k = 24, 30, 48, 60, 120) → NTSC exactly; the short forms 23.976 / 29.97 / … → NTSC
  with `ix_rate_short`; else the exact decimal as a rational with safe terms.
- Positions follow OTIO's summing rule: an item's record start is the exact sum of the `source_range.duration` of the items before it
  in its track, from 0 (`global_start_time` is NOT added: it is a display offset); a Transition takes no track time.
- C1: a clip's record length is `source_range.duration`; a LinearTimeWarp only scales the media read (source span = duration × speed).
  Written the same way: `source_range = {start: availableStart + sourceIn, duration: RECORD duration}` + `time_scalar`. Speed ratios
  are recovered as p/q ≤ 8000 when the text is that ratio or the double nearest it, else nearest with `ix_speed_approx`.
- Every record edge is snapped ONCE to the project frame grid (round half up, as T.nearestFrameIndex) from its own exact absolute time,
  so nothing accumulates (240 one-second clips at 29.97 into 30 fps end at frame 7207 for an exact 7207.2; rounding lengths would give
  7200). The largest edge shift is answered as `maxShiftFrames` (rounded up) and `ix_rate_snapped`.
- sourceIn: from the file's own start (available_range.start subtracted), rounded to the clip's own rate grid when within 1/1000
  frame, else to flicks (1/705,600,000 s); the shift is stated (`ix_source_rounded`, nanoseconds).
- Markers: stack markers in stack time; clip markers through the clip's source_range to record time (outside the clip →
  `ix_marker_outside`); all snapped to the grid.
- C2 audio crossfades: our crossfade overlaps two sound clips; an OTIO track cannot. Written as the earlier clip at its base length plus
  an audio `Transition.1` (SMPTE_Dissolve, in_offset 0, out_offset d); read back as `set_audio_crossfade` semantics (earlier clip
  lengthened by d into its handle), never `set_transition` (picture only).
- C3 picture transitions: ours plays over the incoming clip's first frames; written in 0 / out frames. A foreign (centred) transition
  keeps its cut; our dissolve is placed at the cut with frames = in_offset + out_offset (≤ 150, `ix_transition_shifted`).
- Other overlapping sounds (allowed on our sound tracks) are moved to extra sound tracks «name (2)», … in the neutral form, so neither
  the OTIO nor the XML has an overlap on one track; nothing moves in time (`ix_sound_lanes`, info).
- XML: one timebase in the whole file (the sequence's); only integer and n·1000/1001 rates (else 422 `ix_rate_unsupported`); a source
  time off that grid is rounded half up to a frame (`ix_source_rounded`); no `<timecode>`.

## Kept / approximated / dropped (as built; every row is a note in the answer, he/en wording in i18n `interchange.note.<code>`)
| What | OTIO | FCP7 XML | Import (OTIO) |
|---|---|---|---|
| Cuts, order, record times, sourceIn | kept exactly (project grid) | kept (frames at the timebase; off-grid source rounded) | kept, each edge snapped once |
| Picture tracks / layer order | kept, bottom-most first | kept | kept |
| Title, drawn, caption, adjustment tracks | dropped (`ix_track_dropped`, `ix_title_dropped`, `ix_drawn_dropped`, `ix_adjustment_dropped`; captions → SRT, `ix_caption_track`) | same | — |
| Hidden / muted track | Track enabled:false | `<enabled>FALSE` | imported hidden / muted (`ix_track_disabled`) |
| Speed (constant) | LinearTimeWarp time_scalar | dropped (`ix_xml_speed_dropped`) | kept (ratio; `ix_speed_approx` when not exact) |
| Reverse | negative time_scalar — a CONVENTION, not tried in any editor (`ix_reverse_convention`) | dropped | read the same convention |
| Freeze | FreezeFrame.1 | dropped (`ix_xml_freeze_dropped`) | kept (time_scalar 0 too) |
| Ramp, keepPitch, multicam | ramp at its start speed (`ix_ramp_dropped`), keepPitch dropped, multicam flattened (info) | same | — |
| Effects, keyframes, transform, follow / stabilise / impact / depth / mask / redact / blend | dropped (one note per code with count and first time) | same | unknown effects dropped (`ix_unknown_effect`) |
| Dissolve | kept (in 0 / out frames) | `<transitionitem>` from the cut, outgoing clip extended — a GUESS at the FCP7 layout, not checked | kept at the cut |
| Other transition types | dissolve of the same length, own name in metadata (`ix_transition_approx`) | Cross Dissolve | our type when the metadata names one, else dissolve (`ix_transition_type`) |
| Audio crossfade | audio Transition.1 (`ix_crossfade`) | dropped (`ix_xml_audio_dropped`) | set_audio_crossfade semantics |
| Clip gain | metadata.pulseframe only (`ix_gain_metadata`) | dropped | read only from our metadata |
| Fades, volume keys, sound effects, track gain/pan/duck | dropped (`ix_audio_dropped`) | dropped | — |
| Links | metadata linkKey | `<link>` lists | linkKey; else inferred on equal media and range (`ix_link_inferred`); failing link rules → `ix_link_dropped` |
| Markers | Marker.2 on the Stack, five colours | name and time; colours not written (`ix_xml_marker_color`) | kept; other colours → nearest (`ix_marker_color`) |
| Media | ExternalReference, target_url = percent-encoded NAME (never a path or file://), contentHash in metadata (`ix_media_offline`) | `<pathurl>` = percent-encoded name | bound by hash / one name (`ix_name_match`) / owner; else red marker «חסר: name» (`ix_media_missing`) |
| Stills | no available_range | duration from the clip | placed on picture tracks |
| Generated / conformed / offset-origin files | written with a note each (`ix_generated_media`, `ix_conformed`, `ix_source_from_zero`) | same | — |
| Nested stacks, generators, unknown schemas, track-level trims | — | — | dropped with notes; the items after them keep their places |
| Metadata times | never written | — | never win over the ranges (`ix_metadata_times_differ`, C5) |

## Untrusted input
REST body ≤ 8 MiB checked before parsing (413), MCP content ≤ 2 MB; JSON depth ≤ 64 by a string-aware scanner before JSON.parse;
≤ 2,000 clips (counted before reading), 64 tracks, 2,000 markers, 2,000 media, 1 MiB neutral form; only listed OTIO schemas are read,
every key with Object.hasOwn (a `__proto__` key from JSON.parse is an own data property and never reaches a prototype); every name
through cleanIxName (C0/C1 controls, bidi overrides and isolates, lone surrogates removed, NFC, length capped) and rendered as text
(`<bdi>`), never as a link or an instruction; a URL or path in a file is only reduced to a basename and compared with asset names: never
fetched or opened (proof I10 and a server test: `http://127.0.0.1:1/x` and `../../etc/passwd` fetch nothing and no file appears).
XML text is cleaned and escaped. Export never writes a local path.

## Autonomy
Open by default: an edit agent exports, plans and imports exactly like the owner (MCP tools); guarded mode is the normal scopes plus
assertUnrestricted on import (as shorts); a propose-mode credential is refused the import up front (a proposal cannot carry the internal
step) and may still plan. No new gate.

## Evidence (one sample each, 2026-12-02, wt/ix-int)
- `pnpm proof:interchange` I1–I12 pass (docs/evidence/interchange-proof.json): includes I4 rendered equality (12 frames byte-identical
  where only kept features act, 2 differ where dropped title/adjustment/caption act), I6 one undo restores the document hash, I7 rate
  change 29.97 → 30, I8 the hand-written fixtures (C1 speed, C2 crossfade, C3 centred transition, misc NTSC), I9 Chromium DOMParser
  reads the XML.
- I13a–c browser rows in proof:editor-interactions (`PF_PROOF_ONLY=interchange`) 3/3 (docs/evidence/interchange-ui-proof.json).
- Hand-written OTIO fixtures in packages/fixtures/otio/ with hand-computed expectations — written from the published schema, not by our
  writer. Our writer→reader round trip proves only consistency.

## Not established (what is a guess)
- Nobody has opened one of these files in DaVinci Resolve or Premiere, and no file written by those editors has been imported: every
  format card says «לא נבדק עדיין» (static text, changed in code by the laptop wave).
- The FCP7 XML dissolve layout (transitionitem from the cut, outgoing clip extended over it) is a guess.
- Reverse as a negative time_scalar is a convention, not a standard.
- Media are written by name only: the other editor will show them offline until relinked there.
- Source time 0 is the file's own time origin, which may not be what another editor calls 0 (MPEG-TS starts near 1.4 s).

## Laptop rows (owner, with the real editors)
- I1 Open our `.otio` in DaVinci Resolve: clips, positions, a 2× clip and the clip after it, a dissolve, an audio crossfade, markers.
- I2 Open our `.otio` in Premiere (25.6+ reads OTIO, per forum posts only) — same checks.
- I3 Open our `.xml` in Premiere and in Resolve: cuts, links, the dissolve layout (the guess above), markers without colour; check the
  time origin of an MPEG-TS or offset-origin file.
- I4 Import into PULSEFRAME an `.otio` written by Resolve and one by Premiere: positions follow the cuts there, centred transitions sit
  at the cut, media bind by name — the real conformance evidence.
- I5 Reverse and speed clips both ways (the negative time_scalar convention).
- I6 Relinking the offline media in each editor from the names we write.
