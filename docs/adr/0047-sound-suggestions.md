# ADR-00NN — «הצעות סאונד» (sound suggestions)  — DRAFT by the sounddesign integrator, 2026-12-02

Status: **Accepted as built (integration, 2026-12-02; branch `wt/sd-int`).**
decisions.md line 29 and «sounddesign — re-decided 2026-12-02» (the re-decision wins); `sounddesign-verify.md` C1–C13.

## Context
A creator's edit often wants small sounds at fixed editing moments: a whoosh on a whip, a shutter on a flash or a freeze, a thud under a
title, a chime on the closing title, a pop on a sticker, a riser into a music peak. The editor already makes ten such sounds itself
(apps/server/src/sfx.ts, ffmpeg formulas, no third-party content) and the review booth (ADR-0036) lets the owner mark each one
good / not good after hearing the exact bytes. What was missing: something that proposes where the sounds go, at what level, and places
the chosen ones as one undoable step — without anyone claiming the result sounds right. Nobody in this project has listened to any of it.

## Decision
- A pure planner (`packages/core/src/soundDesignPlan.ts`, `planSoundSuggestions`) reads the document and a fixed rule table and returns
  suggestions; it never changes anything. Method word `rules-v1`; every surface says «כללי עריכה קבועים, לא האזנה לסרט».
- One internal op `apply_sound_suggestions` (`packages/core/src/soundDesignOps.ts`): one transaction, generic entity undo. It always
  passes its own effects-track id to `add_clip` (never "the first free sound track", C2a); adds each built-in sound to the library
  deduplicated by content hash, putting the asset in `affected` only when new (undo never removes an asset that was there); places each
  sound through `add_clip`'s and `set_clip_gain`'s own bodies; records ONE `recipeRuns` entry per sequence (`recipeId: 'sounddesign'`),
  updated by each apply, whose `params.cues` remembers every key ever placed (C10).
- The server (`apps/server/src/soundDesign/`) always plans again from the document as it is at apply (409 `stale_revision` otherwise);
  nothing from a client becomes an op argument but keys, a replacement from the cue's explicit alternatives and a level step of 0 or −6 dB.
  No governance change: no stored internal op in a proposal, no `SERVER_PLANNED_PROPOSAL_OPS`, no `beforeAccept` (C1 kept).
- «הציעו שוב»: `again: true` on the apply body (`args.again` on the op) lets a key whose recorded clip was deleted by hand be placed
  again; a key whose clip is still there stays refused. Without it, a hand-deleted sound is never offered again by itself.

## The rules table (fixed; a labelled heuristic)
| Cue kind | Moment (sequence clock, exact rationals) | Default sound | Alternatives («החליפו», explicit list) | Rule level (peak after gain) |
|---|---|---|---|---|
| transition-move (whip ×4, push ×4, zoom, cross-zoom ×2, spin ×2) | decisive frame `switchFrame(n, beatSwitchFrame(...))`, reused | whoosh-short if 2·frames·den ≤ num, else whoosh | whoosh-short, whoosh, whoosh-low, whoosh-reverse | −14 dBFS |
| transition-flash (flash) | decisive frame | shutter | shutter, thud | −12 |
| title (text, not credits) | clip start | thud | thud, pop, chime | −12 |
| ending (last title at ≥ 4/5 of the film or in its last 10 s) | clip start | chime | chime, thud | −16 |
| freeze | clip start | shutter | shutter, thud | −12 |
| element (element / sticker / icon / illustration picture) | clip start | pop | pop, thud | −14 |
| reveal (peak section of a known-grid beat analysis, unmuted, not ramped/reversed) | section start through sourceIn and speed | riser, or riser-short when a higher-priority cue is in the 1.5 s before | riser, riser-short, whoosh-reverse | −16 |
Every other transition id is `none` (dissolve, wipes, dips, shapes, glitch-cut, punch-in/out, slices…); the table is exhaustive over core
TRANSITIONS and a test fails on an unclassified id (C8). Placement: the sound's envelope peak on the moment, start floored to the frame
grid once, clamped ≥ 0. Density: no two starts < 1.5 s apart, ≤ 2 starts in any 10 s, ≤ ⌈duration / 8 s⌉ and ≤ 40 per film, priority
freeze > ending > title > reveal > flash > move > element; an existing sound effect (any procedural, library or stock sound; never camera
sound or music, C9) within 1.5 s blocks a cue. Level: gainDb = min(0, L − P, −10 − P) + step, P the sample peak this machine measures on
its own render (stereo 48 kHz s16, max of both channels); the gain is computed and stored on the machine that places it (C6). Ducking:
only audio tracks on which every clip with sound has a transcript are sources, −10 dB, 50/300 ms, set only when the op creates the track
(C5). The master limiter is not touched; a missing limiter is one line with a jump to its control.

## Modes (re-decision 2026-12-02)
| | open (default) | guarded (`PF_MODE=guarded`) |
|---|---|---|
| read the plan (REST, MCP `get_sound_suggestions`) | any observe credential; a stamped agent acts as the owner and reads heard/unheard | any observe credential; a non-owner gets cue numbers and ids, an empty offered list, note `guarded_reader`, no heard / recipe / bad count |
| apply (REST, MCP `apply_sound_suggestions`) | the owner and any agent stamped open (edit grant); logged as itself | the owner's own session only (403 `owner_required`) |
| propose-mode credential | 403 `insufficient_scope` (a proposal cannot carry an internal step) | same |
| unheard sound | may be placed; answered «לא הושמע» and ONE succeeded job row `sounddesign.apply` in GET /api/v1/open-warnings | not offered; an explicit choice is 409 `sound_not_heard` |
| sound marked not good | never placed (validation, not a gate): the cue takes the first alternative not marked bad, else is dropped; an explicit choice is 409 `sound_marked_bad` | same |
An open-mode read-only credential (not stamped) is planned without the booth: its rows carry no `unheard` reason (integration fix).

## What "heard" means
A sound is HEARD only when its booth verdict is `ok`, the answer's recipe equals the booth item's recipe now (the recipe includes the
ffmpeg first line), and the answer's `played` is present and equals the content hash THIS server process renders for it (`heardOf`, never
the booth's in-memory `servedSha`). `skip`, a missing `played`, another recipe or other bytes are unheard. "Heard" says that someone pressed
«טוב» after the page played those bytes; it says nothing about whether the sound fits the film.

## Validation
Before commit the server makes each sound (`makeSfx`) and checks its content hash equals the one it measured and judged; a difference is
500 `sound_bytes_changed` with nothing committed (both modes). The op re-checks: only the ten built-in sounds (origin generated,
procedural id = sfx id), gain ≤ the −10 dBFS cap of the measured peak, unique keys, not served (unless `again` on a removed key), the run
and track are this sequence's, the anchor clip exists. A rebuild (family film, story) does not count these sounds as its own edits; their
anchors replaced by the rebuild are listed `cue-gone` with jump-to and «בחרו את כל אלה». In a calm audience version a sound whose
recorded cue is transition-* and whose anchor transition calm softens gets gain 0, listed `transition_sound`, keepable (ADR-0030).

## Cut or not built
The agent proposal path; moves on re-run; library sounds in «החליפו»; ramp cues; the master-limiter tick; generalising perform mode's
ghost (listening in place uses `showGhost` as it is); the timeline lane (`SoundSuggestionLane` draws nothing) — the card with jump-to is
the whole interface. Peaks are not claimed equal across machines' ffmpeg builds.

## Evidence (one run each, this container, synthetic fixtures, nobody listened)
proof:sounddesign 13/13 in guarded and 13/13 with PF_MODE=open (docs/evidence/sounddesign-proof.json, sounddesign-proof.open.json),
including D9 (the plan in headless Chromium equals the server's; the listen-in-place ghost equals the committed clip by hash, start
sample and gain) and D13 (the card driven headless: strip, ten answers, Space, «קבלו הכול» one revision, one undo back to the hash) and
D10's rebuild half (a family film rebuilt through the recipe route). audit:a11y: the card's strip, an open tile, the list, «החליפו» and
the removed/kept sections in both themes and languages, all shown, 0 heuristic findings (after a fix: a pressed primary button kept a
pale toggle tint under its label). Unit tests: packages/core/src/soundDesign*, apps/server/src/soundDesign* (incl. soundDesignRebuild,
soundDesignCalm), apps/web/src/editor/sounddesign. None of this is listening.

## Laptop rows the owner would check by ear (not done here: no one has listened)
- Play a film with whips and titles after «קבלו הכול»: does each whoosh land on the switch, not a frame early or late?
- Are the levels (−12…−16 dBFS sample peak per sound before the mix) comfortable over camera sound and music, or too loud / too quiet?
- Under typed or transcribed speech: is the −10 dB ducking of the effects track enough to keep words clear?
- The calm version: is the whip sound really silent and nothing else changed?
- On the laptop's own ffmpeg: do the ten sounds render (the strip says why if not), and do booth answers given there count as heard?
