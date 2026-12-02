# ADR-0049 «הקלטה» capture: screen, camera and microphone recorded in the page, uploaded during the take

Status: **Accepted as built (integration, 2026-12-02; branch `wt/cap-int`). Run only in headless Linux Chromium with fake devices; never seen or heard; nothing checked on Windows.** Amends ADR-0023 (the import queue: an `adopt` entry and a recording branch). Cites ADR-0002 (credentials), ADR-0003 (exact time), ADR-0005 (one evaluator), ADR-0036 (open by default).

## Context
Creators record tutorials, reactions, talking heads and narration. Before this track they had to record in another program and import
the file. Version 1 records inside the editor's own page with the browser's capture APIs and puts the takes on the timeline as one
undoable step. A native capture helper (FFmpeg/WGC) would give exact timestamps and lower cost but needs an installer and a Windows
build; it is later. Everything here ran only in headless Linux Chromium with fake devices and labelled stand-ins: nobody has seen a
picture or heard a sound, and Linux headless Chromium is not the owner's Windows Chromium.

## Decision
- **Browser capture.** Screen: `getDisplayMedia` (picker every time; computer sound asked raw: echo cancellation, noise suppression and
  gain control off). Camera: `getUserMedia` with ideal-only constraints. Pictures: `MediaRecorder` in the first type of
  `video/webm;codecs=h264,opus` › vp9 › vp8 › `video/webm` the browser accepts; the RECORDED type is the recorder's own `mimeType`
  (Chromium may answer Matroska, then the file is `.mkv`). Microphone: the story recorder engine with `endOnHidden:false` (a covered
  window does not end a take; pagehide does), a block sink (`onBlock`, nothing accumulated, no 10-minute cap) and the worklet's
  first-sample frame. Streams open before the countdown; every recorder starts in one task after it.
- **Upload while recording (the protocol).** One durable job of type `recording` per take, on the main listener, authenticated like
  imports (ADR-0002):
  `POST /projects/:id/recordings` (edit; assertMayAct + assertUnrestricted) → `PUT /recordings/:rid/parts/:seq` (the next seq only,
  ≤ 32 MiB, one writer per take → 409 part_busy, a resend of the last seq with the same sha256 → 200 resent, other bytes → 409, written
  at the acknowledged offset and fsynced before the row counts it) → `POST …/alive` (every 30 s; body `{startOffsetUs}` optional: the
  page's measured offset so far, kept by the server) → `POST …/finish` (parts/bytes checked; a mismatch keeps the take as interrupted
  with `missing`; no part at all → 400 recording_empty, or 409 recording_parts_missing «nothing was kept» when the page counted parts the
  server never held) → `DELETE …/:rid` / `POST /jobs/:id/cancel` (part removed, nothing imported). Every route after create runs
  `assertMayHandleRecording` on the job: type, project edit right, unrestricted, and the same actor unless the owner or an open-mode
  agent acting for the owner. The upload cap (`uploadCapFor`, 2 GiB in `PF_MODE=guarded`) and free space (every 64 MiB) are checked
  during the take: at the cap or a full disk the server stops the take and keeps what arrived (stopped / 413 / 507), the page's finish
  then imports it. The page retries network errors, 5xx, 408/429, part_busy and 401 (the owner's page session lives in server memory:
  after a restart the owner signs in again and the take continues; the backlog bounds 128 MiB warn / 1 GiB stop guard the page's memory).
- **Restart (C7).** Open takes stay `running` at recovery with the idle limit (5 min) re-armed; a take with no part or heartbeat for the
  idle limit is imported as interrupted with what arrived and with the last startOffsetUs the page sent; no part → canceled.
- **Finish adopts, no second copy (C6, amends ADR-0023).** The part file is cut to the acknowledged bytes (voice: RIFF header patched in
  place, whole samples), hashed once in place, the hash written to the stage JSON, then `ImportQueue.adopt` renames it into the blob store
  and creates the import job in one synchronous step (idempotent per take). Orphan `rec_*.part` files of finished jobs are removed by the
  import queue's recovery. The voice's parts are raw 16-bit PCM behind a 44-byte placeholder header.
- **Exact time (ADR-0003).** Every screen and camera take is conformed to an exact constant rate with recipe `conform-rec-1`
  (the conform-1 filter chain at `-preset veryfast -crf 15`, its own name so reuse never hands back a copy at another rate): the screen
  at the panel's 30 or 60, the camera at the standard rate nearest its measured rate (a 20 fps fake camera became 24000/1001 here; a
  25 fps camera is never forced to 30). The page's wall time counts for progress and the 30-minute timeout floor only (`progressSeconds`);
  the asset's conform record keeps the original's probed duration and names the recipe. A `gridFit` reading per take is recorded in the
  import job's output (`recordingConform`) so the laptop wave decides whether an exact remux path is worth building. The conform
  estimate asked free is 2.5 × the take's bytes (C1); «מקום לכ־N דקות» before start is an estimate and never blocks.
- **Placement (`place_recording`, public op).** One transaction: the takes of a session at the playhead frame recorded at start; the
  take that started last has sourceIn 0, each earlier one (latest − own startOffsetUs) µs in, exact rationals at timescale 10⁶;
  durations floored to whole frames; the camera lane made right after the screen lane, so it sits directly above it and is drawn over it;
  with one screen and one camera the picture-in-picture layout of the interface language (`layout.pip-bottom-left` in Hebrew,
  `-right` in English). One Ctrl+Z removes every clip and lane; the assets stay. In `ASSISTANT_EXCLUDED_OPS` (no digest moved), LEARN
  `no('placement')`, fuzz rows behind `CAPTURE_OPS_BUILT` and v1Replay. The editor waits for every import job of the session — by the
  card list and by each job's row (the list leaves finished jobs out) — then commits once.
- **startOffsetUs** of a take = its start minus the session's earliest start on the performance clock, rounded once to µs: a picture
  take's start is its MediaRecorder `start` event time; the voice's is the performance time of its first sample, from the worklet's
  context frame through `getOutputTimestamp` less the context's stated output latencies and the track's stated latency. Labelled «as
  the recording page reported». Measurements, with an unknown pipeline term (see proof check 5 below).
- **Voice-over.** `prepareCapture()` opens the player's audio context at the document's rate BEFORE the microphone opens in it; the
  microphone records in that context (`sharedContext`, never closed by the recorder); the take starts with playback from the playhead;
  K (the session's integer origin) is read after the session's ready; m0 = the context frame of the first sample of the first block after
  that; any seek, pause, loop or end of sequence ends the take. Anchor = (m0 − R − K)/sr exact, where R = round((outputLatency +
  baseLatency + track latency) · sr) — **"latency per the browser" means exactly these three figures as the browser states them**; the
  track figure is a configured number (0.01 here), none of them includes the resampler/FIFO when the device rate differs from the
  context's, so the line reads «עיכוב לפי הדפדפן (לא נמדד)» and is never a measurement. Start = the first frame at or after max(0, anchor),
  sourceIn = start − anchor (core `voiceOverFromAnchor`, one rule for the engine and the editor). The film is normal or muted on the
  session's master gain only (re-applied per session; the document never changes). The partial worklet block at the end of a take
  stopped by «עצירה» is flushed into it. The button is disabled with its reason in an empty project (nothing to play).
- **Modes.** Open (default): any credential that may edit a project records into it and handles its own takes; an open-mode agent acting
  for the owner may handle anyone's take. Guarded: the 2 GiB upload cap holds during the take; per-job actor checks as above. No new gate.

## What an agent can and cannot do
Can: list, place, re-place and cancel takes (`place_recording` is a registered public op, therefore an MCP tool; cancel_job dispatches a
recording job); post bytes to the recording routes like any upload (recorded with its actor, `importedBy`); run every existing tool on the
resulting assets. Cannot: start a capture — no REST or MCP route opens a screen, camera or microphone; the screen picker asks a person
every time, and camera/microphone need a person's grant once per origin (C11).

## Cut or not built in version 1
Pause/resume; the latency measurement run (stated latency only); «שקט יותר»; the agent `request_recording` tool; cursor log and
auto-zoom; teleprompter; region capture; the native helper; the exact remux path (only the `gridFit` reading exists); an NVENC conform
recipe; a server-side "placing" stage (placement is client-side after the imports finish). The latency of the screen/camera pipeline
before a recorder's first frame is not measured anywhere.

## Evidence (one sample each, build container, 4 shared CPUs, load 4–12)
`proof:capture` evidence run 11/12 (checks 1–4, 6, 7, 10, 11, 15, 16, 17 pass; 7 after the 401 fix, with the owner signing in again).
Check 5 (two-recorder sync on stand-ins, ±67 ms) is unsettled: nine runs gave 9 and 38 ms (pass), 251, 271, 287 and 292 ms (fail), and
three voice files with the first mark missing (fail); its control with startOffsetUs zeroed missed by 699–742 ms every time it could be
read, so the check can fail. Instrument readings: the screen recorder's start event within 3 ms of its real `start()`; the stand-in
microphone's path 8–23 ms; the contexts' stated output latency 0.03 s and base 0.01 s. The error (bimodal, ~250–290 ms when it occurs)
sits between the voice's first-sample time and what the voice file holds, or between the start event and the screen file's first
frame; audio drop-outs under load are a candidate. Not established; CL11 is the question on real devices.

## Laptop rows the owner would check on Windows (BLOCKERS CL1–CL14)
| Row | What to check |
|---|---|
| CL1 | The Windows picker offers system audio for a whole screen and a tab; `computerSound` is true only when ticked; the bar says so when not. |
| CL2 | Whether the cursor is drawn in a screen take. |
| CL3 | Delivered frame rate at 60 asked (duplicate frames in the conformed copy). |
| CL4 | CPU and memory at 0, 10, 20, 40 min of a 1080p30 screen + camera + mic take. |
| CL5 | Parts keep flowing with the editor covered or in the background for 10 min (the take does not end on a covered window). |
| CL6 | Which type was chosen (`chrome://media-internals`) and whether hardware H.264 was used. |
| CL7 | Stated latency vs a clap: a voice-over with speakers and with a Bluetooth headset, the clap's place vs the film by ear. |
| CL8 | `conform-rec-1` wall time for 10 and 40 min takes, and the `gridFit` readings of screen and camera takes. |
| CL9 | The adopt rename on the data drive (and whether `PF_DATA_DIR` is on the exFAT drive). |
| CL10 | Kill Chromium or pull the power mid-take; what was kept (interrupted, offset kept). |
| CL11 | A clap in front of camera and mic: frame vs waveform by eye (the check 5 question on real devices). |
| CL12 | Windows camera privacy off → the busy/blocked sentence; no camera → the no-device sentence. |
| CL13 | Whether the editor's own playback leaks into computer sound. |
| CL14 | The owner looks at the picture-in-picture window and listens to a placed voice-over; labelled unseen/unheard until then. |
