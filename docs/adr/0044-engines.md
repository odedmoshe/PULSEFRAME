# ADR-0044 — Engines: model-written commands run as durable jobs (amends ADR-0007)

Status: accepted as built (engines round 1, integrated 2026-12-01 on branch `wt/eng-int`; from `engines-adr-draft.md`). The lead files
it as `docs/adr/0039-engines.md`.

## Context
ADR-0007: provider results enter via durable jobs, are validated before success, never fabricated; no route accepts a raw workflow graph
for execution. The owner's decisions of 2026-11-26 (autonomy first, open by default; ADR-0036) and decisions.md «engines» ask for
full-access tools the editor runs for the owner or an agent: FFmpeg first, later Manim, Blender and Remotion's renderer. Video-site
link import (yt-dlp) moved here from the sources track as the first external program.

## Decision
- Reviewed descriptors stay the shape for providers we ship. Model-written code, graphs and command lines run as `engine.run` jobs
  (apps/server/src/engines/): their own folder under `<dataDir>/engines/runs/<jobId>/` (on the data drive; a run folder on another
  drive copies while hashing, EXDEV), relative paths, inputs COPIED, a minimal environment built from nothing (no PF_* name, no token;
  extra names only from `PF_ENGINES_EXTRA_ENV`), spawned by the absolute path detect found, a time limit, a process-tree kill (POSIX the
  group; Windows `taskkill /PID /T /F`), pid + start time recorded before the first output, a full log (header with the argv after
  substitution and the env names) stored as a blob. No approval step. ADR-0007's "no raw workflow graph" stays for ComfyUI capabilities;
  an engine's graph runs in a separate program, in its own folder, and its result is validated like any import.
- The runner is the ONE place that stores the script, the argument template (before substitution) and every text input as blobs at
  submit; the job row and the asset's `provenance.engine` record name them by sha256. The routes check facts (unknown engine 404, a
  mode the engine does not offer, an input not in the project, a font not in the catalogue, a placeholder naming nothing — W1's
  `substituteArgs`) as 422 `engine_bad_request` with every problem listed; the text scan (`scanScript`) only warns, with offsets.
- Modes in round 1: FFmpeg `argv` and `graph` (input k → `[k:v]`/`[k:a]`, an output pad `[name]` → the declared output), `script` proven
  with a labelled stand-in (registered only with `PF_ENGINES_TEST=1`). Three built-in recipes: `engines.waveform` (showwaves, transparent
  VP9), `engines.ass` (`ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts`, catalogue font staged, Heebo by default),
  `engines.denoise` (hqdn3d copy, sound copied).
- Facts fail a run (`ENGINE_JOB_FAILURES`: exit code, output missing / unreadable / fully transparent, frames, alpha, length, conform,
  time limit, restart, cancel); everything else is a warning with its numbers (`ENGINE_WARNINGS`: black, silent, flash, extra files,
  scan, path, waited, conformed, site terms, link unchecked). On the wire `why` is the row's CODE (`engine_exit`, `engine_waited`) in
  the report, the 202 and apply answers, MCP and the result card — not the table key (made clips still send keys; one spelling per
  track, said here).
- A run's output `meta` is `{ ext, mime, checks, describe, conform? }` (describe = what describeMedia read; checks = measured numbers);
  the result card reads exactly these.
- Results enter through `apply_engine_result` (one transaction, undoable, committed as the credential) via the one shared apply body
  (core mediaApply.ts) that made clips use: place (a video with its sound), replace a file wherever the output can serve it (a linked
  sound clip follows when the output has sound, else it is unlinked and named: `engine_sound_unlinked`), replace one clip, or library
  only. `then` on a run is applied by the routes' watcher when the job succeeds, as the submitter, against the document at finish;
  its outcome is `report.autoApply` (the web keeps polling while it is `waiting`). Re-make from the Inspector = GET the asset's recipe,
  edit, run with `then.replaceAssetId`.
- One "made from" helper (madeFrom.ts) carries licence duties, the non-commercial mark, credits and the archive rule through engine
  inputs (proof check 14).
- Link import: the yt-dlp engine runs only the server's fixed command (core `YTDLP_ARGV`, no run_engine mode), detected at a configured
  path (`PF_YTDLP_PATH`; the editor installs nothing in round 1). The route checks the page address with the sources policy (loopback,
  link-local, the machine's own addresses refused: `engine_link_address`; a home-network address warns `link_private_network`). The
  runner watches `out/` and kills the tree at the download limit, then LETS GO OF THE COMPUTE LANE and hands the file to the link
  importer (engines/link.ts) inside the job: the import queue copies it into storage (and may convert it, taking the lane itself)
  before the run folder is removed. The file gets a source record (provider `link`, `link.via: 'downloader'`, tool + version,
  extractor, the site's licence field quoted, licence `unknown`), no engine record; a YouTube record names the `SOURCE_TERMS` row
  `youtube.download` (the terms quoted with link and date) and the result warns `engine_site_terms`; the import continues.
- Guarded mode closes run, link and apply to agents (`engines_guarded`, read through `actsAsOwner`); open mode (default) runs them
  freely with a log. Reading a run is for whoever acts as the owner or the submitter (`engine_not_yours` otherwise). «להציג לפני הרצה»,
  when it comes, is an owner brake read through `ownerKeeps`, never a floor. Capacity only: 429 `engine_busy`.
- The in-editor agent finds the engine tools through `find_tools` by their first sentence; `view_engine_run` answers the report plus
  ONE log page (default: the end of the log, the last lines within 4,000 characters; `logFrom`/`logLines` page it) and the stills at a
  quarter size, under 6,000 characters on a 32 MB log. Nothing in this track calls a model.
- The project event stream's `engine.run` job events carry projectId, actor, run name and engine (never the script, inputs or command),
  so the web's «הרצות אחרונות» lists runs an agent started.

## What this does NOT do (said in Settings too)
- An engine runs as the owner's Windows user: the minimal environment hides secrets from the environment, not from the disk.
- A crashed server's engine processes are killed best-effort on Windows (`taskkill /T` misses grandchildren whose parent already died;
  recovery kills a recorded pid only when its start time matches). Not run on Windows yet (laptop rows L1–L3).
- yt-dlp makes its own requests; the editor checks only the address it was given (`engine_link_unchecked`). Not run here: no yt-dlp on
  this machine (proof check 22 skipped).
- `autoApply` lives in the server process: after a restart a waiting `then` is not applied; the result waits in its run.
- Not in round 1: the Python venv installer and its engines, `scenes`/`cuts`/`captions`/`lut` result types, an install tool or route.

## Evidence (one sample each, this Linux machine, FFmpeg 6.1.1)
`pnpm proof:engines` 22 passed, check 22 skipped (no PF_YTDLP_PATH); `docs/evidence/engines-proof.json` and the stills of checks 2 and 4.
