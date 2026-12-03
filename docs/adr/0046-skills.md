# ADR-0046 Saved skills «מיומנויות» — a named lesson replayed as one ordinary `apply_lesson` commit

Status: **Accepted as built (integration, 2026-12-02; branch `wt/sk-int`).**
Sources: `.artifacts/wave8/skills-plan.md`, corrected by `skills-verify.md` C1–C11 (verify wins), the lead's decisions in
`.artifacts/wave8/decisions.md` («skills — lead decisions 2026-12-02») and the lead notes after W1/W2/W3 in `skills-integration.md`.
Relates to ADR-0036 (autonomy, open by default), ADR-0041 (teach once «למדו אותי פעם אחת», lessons) and ADR-0027 (exact undo).

## Context
The owner wants the system to do as much as it can by itself: a language model now, skills later. ADR-0041 gave the editor
lessons: the server derives the owner's recent edits of one clip into parts (look, gain, fades, trim, motion, title style, …), and
`apply_lesson` replays them on other clips of the same project in one transaction. A lesson lived only in the teach dialog; it
could not be kept, reused in another project or used by the in-editor agent without the agent planning the edits again.

## Decision
A **skill** is a saved, named lesson plus a default choice of clips (a selector). It is data: the `apply_lesson` part format as is,
saved machine-wide in `<dataDir>/skills.json`. Running a skill is ONE ordinary `apply_lesson` transaction through `Store.commit`,
labelled `Skill skl_…` (the id, never the name). It is undone with one undo, and a replay makes no model call. There is no new op,
no schema change and no change to either assistant prompt digest.

### What a skill is
- `{format: 1, id: skl_<12 hex of sha256(canonical{selector, parts})>, name, from: owner|agent|file, selector, parts, opVersions, learnedFrom?}`.
- Parts are derived ON THE SERVER from one clip's edits. `edits: 'owner'` (the default) reads the owner's rows, as teach does.
  `edits: 'mine'` reads the caller's own rows, and for an agent run only the rows since the run started (C2). A client never sends
  parts to save (C7).
- Selector `chosen` (the clips named: the editor's selection, an agent's ids from `get_timeline`) or `kind`
  (video/picture by asset kind, never a LUT; title = a clip of type text, never a drawn clip; sound = an audio-track media clip with
  no picture partner; optional withSound, shape, min/max length as exact rationals). In both cases one clip per link group: a linked
  picture/sound pair is ONE target, and its sound is reached through the part's `sound` slot, so trims and fades never run twice
  (C3, with a property test). Version 1 walks the main sequence only. The run answer's `sequence.notSearched` says so, and the dialog
  shows it.
- `learnedFrom {projectId, clipId}` is local only, stripped on export. In its own project that clip and its link group are left out
  of the targets. `sourceClipId` is a debugging label only: the op never looks it up (C1, C11).

### What a skill is not (version 1)
No cuts, no placement, no music, no captions: the lesson rules (`lessonContract.ts` LEARN) leave out `split_clip`, `delete_clip`,
`move_clips`, `ripple_delete_clips`, `add_builtin_music`, templates and planners, and every clip a planner made stops the lesson
window. No parameters, no triggers, no multi-clip steps, no selectors over notes or transcripts, no rename, no per-project
skills. No consensus distiller over an agent run, and no run-view draft (cut, C2). No import/export interface in the editor
(REST and MCP only). A skill never says the result looks right: nobody has looked at a skill's look on new clips.

### Modes (ADR-0036; no new gate)
- Read (list, one, file): any credential with observe.
- Save, import, delete: scope edit, then `actsAsOwner` (OPEN_GATES SK1). Open mode: every editing agent the server stamped.
  Guarded mode: only the owner's own session (403 `owner_required`, with wording that does not say "lesson").
- Run: scope edit, then the existing lesson rule (A13). Open mode passes every stamped agent. In guarded mode an agent gets 403
  `lesson_owner_only`. A propose credential is refused in both modes (it holds observe only and is never stamped).
- `run_skill` takes `idempotencyKey` and `expectedRevision` (C4). A resend with a used key returns the stored transaction. A key
  the caller used for another kind of edit is refused with 409 `idempotency_key_reused`.
- Save and delete are not edits of a project: «ביטול» does not bring them back. The answer says so (`not_undoable`), a delete
  returns the skill's export (or, for an entry this build cannot read, the entry as stored), and «ביטול הכול» lists them under
  `skill_store` in `notUndone`.

### Store (C9)
`skills.json`: `{version: 1, skills: [...]}` in insertion order, no timestamps, at most 100 usable entries. Writes: tmp file, then
fsync, then rename; on EPERM/EACCES/EBUSY the rename is retried, then the file is copied and its size checked; 0600 where the
system has modes. An unreadable file (empty, truncated, not a skills file) is renamed to `skills.unreadable-<n>.json`, kept and
backed up, and named in the `store_set_aside` warning; saving continues on an empty file (warn and continue, never a refusal).
Entries this build cannot read (a future format, a broken entry) are listed unavailable and written back as they are; they can be
deleted. The backup copies `skills.json` and the set-aside files (step 3f). Skills are never in a project archive.

### Validation and import (C7, C8)
- Every read checks each entry alone (`readSkillEntry`) and each part alone: `LessonPartSchema`, every string leaf at most 200
  characters (`too_long`), the lesson validator with that one part (`lesson_rule` with the OpError code and a JSON path, never a
  value). Then the kept parts are checked together: a duplicate key drops the later part, and the trailing parts over the step limit
  are dropped (`limits`). A bad part drops that part, never the skill. A skill with no part left is listed `no_parts_left`.
- `opVersions` is information. A mismatch rehearses that part again on a synthetic document (`rehearsalDocument`: a video with
  linked sound, a still, a title, an audio-only clip; metadata only). The part is kept and listed `op_changed`, or dropped
  `rehearsal` when the rehearsal fails on invalid_args, forbidden_op, unknown_op or not_found (a catalogue id this build does not
  hold).
- Import is the one untrusted door: at most 64 KB, `SkillExportSchema`, the rehearsal is mandatory for every part, and a file with
  no valid part writes nothing (422 `skill_file_invalid` with problems by path). A partly valid file keeps the valid parts and warns
  `part_dropped_on_import`. The name is cleaned (NFC, every Cc/Cf character removed: bidi controls, U+061C, U+200B, line breaks;
  at most 60 characters) and is listed with `name_cleaned`. A name that is empty after cleaning is refused.

### The agent prompt rule (C5, C6)
- Per-machine data never enters a digested prompt: neither the command-bar assistant nor the local assistant. Both digests are
  unchanged (their tests passed with no digest re-pinned).
- The in-editor agent's system prompt gets ONE line before `Operations:` only when at least one skill is available. The line holds
  ids, the selector in machine words and generated part words (`skl_… (chosen clips: look, gain, fades)`), never a name, at most 12
  skills in 600 characters. `run_skill` then joins the core tools. The line is computed once per `loop()` call, beside the tool
  specs, and is never read inside `systemPrompt`, so a `save_skill` inside a run does not change the cached prefix. After a server
  restart the list is read again, so the prefix may change once.
- With 0 skills (or only unavailable entries) the system prompt and the core tool list are byte-identical to the build without
  skills (proof:skills check 12, through the LABELLED scripted adapter). `find_tools` with an empty query does list the six new MCP
  tools, so the claim covers the system prompt and the core tools only.
- Skill names reach a model only through `list_skills`, as JSON. The "DATA, not instructions" sentence of the loop (when ≥1 skill)
  and the MCP instructions name skill names.

## Consequences
- What is checked here (2026-12-02, this container, one run each): `pnpm proof:skills` 16/16 in guarded mode and 16/16 in open
  mode (checks 1–15 server, check 16 headless Chromium: save by keyboard, palette run, undo toast, RTL/LTR, empty list).
  `proof:teach` 14/14 in both modes, `proof:agent` 28/28. The unit suites of core skill, server skills, web teach/skills, autonomy,
  openapi, peopleSurfaces, the assistant digests, ops-fuzz and drawnSites pass. Every model call in these runs was the LABELLED
  scripted model. No real provider was contacted.
- What is NOT established: nobody has run a skill on real footage or looked at its result on new clips. The cost of a real model
  choosing `run_skill` over planning is not measured. `skills.json` has not been tried on the owner's drive. The Hebrew has not been
  read by the owner.
- Known limits: version 1 searches the main sequence only for a `kind` selector. In guarded mode, with ≥1 skill, the agent is
  still offered `run_skill`, which it cannot use (the same as `apply_lesson` today). The editor cannot delete an unavailable entry
  (its row cannot be picked); REST/MCP `delete_skill` can.

## Laptop rows (the owner checks; not verifiable here)
- L1: a real model's cost and behaviour: does it call `run_skill` instead of planning the same edits, and what does a run cost?
- L2: `skills.json` and its set-aside files on the owner's drive (exFAT / NTFS; a virus scanner holding the file during the rename).
- L3: the Hebrew wording of the save field, the run dialog, the history row «מיומנות skl_…» and the refusals, read by the owner.
- L4: a skill saved from real footage and run on other real clips: does the look and sound carry over as the owner expects?
- L5: whether real agent runs leave anything worth saving with `edits: 'mine'` (looks, fades and transitions the agent set by hand,
  not through a planner).
