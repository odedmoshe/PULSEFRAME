# ADR-0041: «למדו אותי פעם אחת» — a lesson derived from edits of one clip and applied to others

Status: **Accepted (lead, 2026-12-01); integrated and merged.** `pnpm proof:teach` 14/14 in guarded mode and 14/14 with `PF_MODE=open`
on the integration branch (one run each, synthetic media); `proof:editor-interactions` 148/148 before the last merge, not rerun
after it. Lead's notes: the command bar assistant's prompt digest was re-pinned on 2026-12-01 (b7177418…) because new registered ops
changed the op list in the prompt — the text was not re-read line by line; an open agent learns only the owner's rows today:
learning an agent's own edits belongs to the skills track; `audit:a11y` stops at the lifeline `field-add` step after the merges.


integration commits). Authority: decisions.md Batch C `teach` > teach-verify.md (C1–C16) > teach-plan.md; ADR-0036 (autonomy first)
for who may call it.

## Context
Creators repeat the same few edits on many clips (trim the head, a look, a gain, a fade). Paste attributes copies END STATE of six
groups; templates are code-authored programs. Neither repeats "what I just did to this clip". Version 1 derives a lesson from the
owner's recent edits of one clip and applies it to other clips as ONE registered op (`apply_lesson`), one transaction, one undo.

## Decisions
1. ONE op, `apply_lesson {sourceClipId, targets, parts[{key, kind, steps}]}`; every step is a registered op whose clip is a `$slot`
   binding; bindings `$slot`, `$edge`, `$dur`, `$frames`, `$ref` only; unknown `$`-keys and literal clips are refused; at most
   2,000 op runs (targets × steps), 64 steps, 200 targets. No side table: the op's arguments carry everything (replay = commit).
2. THE LEARN TABLE (`packages/core/src/lessonContract.ts`): every registered op has exactly one row (`lessonContracts.test.ts`
   fails on a new op or argument key). 26 ops are read, 23 may be steps. Argument kinds: slot, value, duration/frames (rounded
   once at apply), trim edge (Δ from each op's own before state), position/words/measured (never carried), font (catalogue only),
   effect params classified per catalogue parameter (asset → not learned, measured → not learned, words dropped, frames → `$frames`).
3. Fold rules: `last`, `keys` (merging ops folded key by key), `sides` (animate_clip: an entrance and an exit fold; a side set again
   is a new step — renamed from `keys` at integration so the table says what the code does), `grade`, `edge` (Δs summed exactly),
   `effect`/`soundEffect` (each effect's life folded to its final state; at apply the FIRST life of a type updates the target's one
   effect of that type, later lives are added), `replay`. Speed folds as `last`: two speed changes are learned as the last one,
   which at 29.97 fps can give a length one frame different from the chain; the dialog says so when a ticked speed part came from
   two or more changes.
4. Parts apply in the fixed `LESSON_PART_ORDER` (speed, trim, transform, motion, look, effect, title, gain, fades, soundFx,
   transition, stabilise) through `inFixedOrder`, the helper paste attributes uses; each (target, part) pair is saved and put back
   exactly on refusal (`pairRun.ts`), and listed `skipped` with the op's own code.
5. THE WINDOW: newest first, at most the newest 400 rows read, pre-filtered on the small `ops` and `result` columns (the result
   column so the row that MADE the clip is seen); `changes` read only for rows that passed; at most 40 learning rows, 16 parts,
   64 steps. Only the owner's rows (`user:local`) are learned; undone rows never. It STOPS at an accepted proposal, a version
   restore, paste attributes, an earlier lesson, any internal op (template/planner/take/recipe run) and the clip's creation; a row
   that is both a creation and one of the others says the other (integration fix: a template-made clip said `created`). When the
   rows run out core says `history_start`; the route says `scan_limit` when its scan was cut at 400.
6. WHO (ADR-0036, gate A13): open mode (default) — the owner's window and every editing agent derive (REST, MCP `derive_lesson`)
   and apply (REST, the `apply_lesson` MCP op tool, nested lists); guarded mode — the owner's window only (403 `owner_required`
   for derive, 403 `lesson_owner_only` for apply on every path). A propose or observe credential is refused in both modes; no
   proposal is ever stored for a lesson. Refusal wording says guarded mode and the next step (open mode in Settings › Access, or
   the owner's window).
7. `apply_lesson` is excluded from the in-editor command-bar assistant's op list (prompt digest unchanged).

## Not built (version 1)
- Saved lessons / "skills": no store, no naming, no list, no sharing, no MCP list/plan/propose tools. A derived lesson exists only
  in the derive answer and in the `apply_lesson` arguments that a caller passes on. (Wave 8 track skills «מיומנויות» adds them as
  data on top of this ADR — a saved lesson plus a default choice of clips, replayed as one `apply_lesson`: core skillContract.ts.)
- An agent's OWN edits are not learned (the window learns `user:local` rows even when an open agent derives). Track skills adds
  `save_skill {clipId, edits:'mine'}`, which derives from the caller's own rows; `derive_lesson` itself is unchanged.
- Before/after stills, the command-bar intent, a shortcut, LUT by hash, `ripple_trim`, `set_audio_crossfade`.

## Verified (integration branch, this machine)
- `pnpm typecheck` clean; the track's unit tests (core lesson*, evals teach-*, server teachContracts + lessons, web teach) and the
  exhaustive tables named by the lead pass.
- `pnpm proof:teach` 14/14 in guarded mode and 14/14 with `PF_MODE=open` (evidence `docs/evidence/teach-proof.json`, one entry per
  mode). Check 6 compared frame 95 of the lesson's B with a hand-made twin: 172,800 bytes, 0 differ, in both modes (the check does
  not separately show that the look was drawn in both frames). Check 13 is one timing sample per run on a loaded 4-CPU machine.
- Check 14 (the seed of skills): over MCP, open mode — the built-in agent's derive_lesson then apply_lesson on two clips, one
  revision, 4 pairs, exact values, and its own MCP undo restores the document byte for byte; guarded — both refused, nothing changed.

## Not verified
- The 40-row window against the owner's real editing; the Hebrew read by a Hebrew speaker; real 29.97 vs 30 fps material; the
  dialog by hand on the owner's laptop; looks on a machine without a graphics adapter (check 6 got 200 here).
