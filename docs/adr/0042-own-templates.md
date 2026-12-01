# ADR-0042: «שמירת הסרט כתבנית» — a finished edit saved as the owner's own template

Status: **Accepted (lead, 2026-12-01); integrated and merged.** On the integration branch, one run each: `pnpm proof:owntemplate`
20/20 (K20 is the agent path in both modes), `proof:templates` 147/147, `proof:musicfit` 23/23, `proof:editor-interactions` 154/154,
`audit:testids` PASS; the three own-template a11y states measured alone with no findings. After the merge to the main branch only
typecheck and the unit tests were rerun. Synthetic fixtures only: nobody has looked at or listened to a film made from a saved template.

## Context
Creators who edit one film by hand often want the next film to have the same rhythm and look with other material. The template
planner (ADR-0016, ADR-0022) already places pictures on a beat grid, titles, looks, transitions and shot effects as one undoable
`apply_template` transaction. This track saves a film the owner edited as a definition the same planner reads, so no new op, no
document field and no schema version are needed. Plan: `.artifacts/wave8/owntemplate-plan.md`; corrections C1–C13:
`owntemplate-verify.md` (wins over the plan).

## Decisions
1. **Capture by whitelist** (`packages/core/src/ownTemplate.ts`, `ownTemplateKeys.ts`). Every key of the media, title, style,
   animation, adjustment, effect, transition and track schemas is classified kept or not kept; a key added later fails
   `ownTemplateContracts.test.ts` until classified. Capture reads each kept key by name and never spreads an object.
2. **Rhythm on an exact axis.** One followable music clip at speed 1 → beats axis (positions in 1/192 beat from a bar start, each with
   the smallest denominator of `TICK_DENOMS` that lands on the same frame; no tolerance). Otherwise frames axis with the reason
   (`music_none`, `music_many`, `music_speed`). A gap after a shot is added to that shot (`gap_closed`), so later shots keep their place.
3. **The planner's own branch** (`ownTemplatePlan.ts`, gated on `d.own`, before any span is scaled; C4): the first picture starts at
   the anchor (C3); a music file is entered at its first bar start + time(lead); built-in music keeps the phase within one beat
   (version 1); without music a steady grid at the film's tempo folded by octaves into 60–180 (C11). Times only through
   `T.add`/`T.sub`/`T.rt` and `Grid.timeAt` (C12). Built-in plans are unchanged: both goldens (36, 96) are byte-identical.
4. **Storage**: `<dataDir>/own-templates.json` (≤ 50 templates, ≤ 256 KB each, no timestamps), atomic write, re-scanned on every read
   (an entry that fails is listed unavailable, never planned); backed up by `pnpm backup` (C1); never in a project archive.
5. **Who**: preview, save and delete need a reader acting as the owner (`actsAsOwner`: the owner's own session, or in open mode an
   editing agent, ADR-0036 gate A17); observer and propose credentials are refused 403. Every reader may list and plan / apply in edit
   mode. With «להשאיר את הטקסט» the titles' words reach only a reader acting as the owner: the gallery, `catalog().templates` (REST,
   MCP `list_catalog`, `pulseframe://catalog`), plan steps, created titles and music fit's re-made titles all read role words otherwise.
6. **Save is checked against the preview**: both carry `expectedRevision`; save captures again and answers 409 `stale_revision` with
   the lists made anew (C6). Ops are counted at save: 409 `too_many_operations` with the numbers (C8).
7. **A template that is not on this computer** (deleted, or an archive opened elsewhere): plan, apply, regenerate and music fit answer
   404 «התבנית הזו לא שמורה במחשב הזה; ביטול הפעולה עובד וכל קטע נשאר לעריכה» (C10). Films made from it keep working and undo works.

## What is kept
Shots (count, order, exact length on the axis, video / picture), shot effects with static params (number, boolean, enum member,
#hex), transitions (type, length up to 2 s, sync, velocity, colour), titles (own from/to on the axis, place, style keys
`OWN_TEXT_STYLE_KEYS` with fonts only from the catalogue, letter animation, live tokens of `FIELD_NAMES`; the words only with
«להשאיר את הטקסט»), looks (effects, the planner's fade shape, own from/to), the built-in music's style (synth only), the tempo.

## What is not kept (code in «מה לא נשמר», with times)
Pictures and placement: `gap_closed` (kept, the gap added to the shot before), `transform`, `camera_move`, `blend`, `follow`,
`source_window`, `speed`, `freeze`, `reverse`, `mask`, `redact`, `multicam`, `stabilise`, `impact`, `depth` (living pictures:
the depth and the `depth.living` effect, once per shot), `subject`, `other_pictures`, `drawn` (ink and trip maps, any kind).
Effects and transitions: `lut`, `effect_text_param`, `effect_keyframes`, `effect_modulate`, `effect_disabled`, `curves` (the grade is
kept without its curves), `transition_seed`, `transition_long` (kept at 2 s). Titles: `person_field`, `credits_card`, `title_effects`,
`title_motion`, `title_transform`, `title_place`, `font_family`, `behind`, `captions`, `caption_style`. Looks: `opacity_keys`,
`look_mask`. Sound: `own_sound`, `music_file` (a music file with measured beats, or the rhythm's file; the built-in synth music gets
no row: its style is carried), `recorded_music`, `element`, `sfx`. Rhythm: `cuts_close` (the later cut of a pair closer than the
flash gap), `cut_rounded`, `outside_beats`. Project: `other_sequences`.
Made clips (`provenance.made`) become a video slot like any video; nothing of the page or its values is copied; a transparent made
clip used as new material fills a slot and keeps its own alpha (the template adds no blend and removes none). Source files
(`provenance.source`) are never copied; the credit duty belongs to the material the template is applied with.
Refusals at save: `nothing_to_save`, `too_many_slots` (> 120), `too_many_items` (> 80 titles or > 16 looks), `too_many_operations`
(> 2000), `own_template_too_large`, `already_saved`, `too_many_templates`, `stale_revision`, `privacy_scan_failed`.

## Cut from version 1
Camera-move recognition; title effects and title motion; graphic elements and sound effects; rename; the Hebrew-date deny pattern;
the transition seed; export / import of a template file; showing the kept-word matches in the dialog (the preview answer carries no
kept-word list; the string `owntemplate.keptWordMatches` exists and is unused).

## Verified (on this machine, synthetic fixtures, one run each)
`pnpm typecheck`; the track's unit tests (core capture / scan / plan / property / contracts / reader, server routes on the real core,
web logic and contract, wording, drawn sites, grade-curve copies); `pnpm proof:owntemplate` K1–K20 (K20: the agent path in guarded
and open mode through REST and MCP); `pnpm proof:templates`, `pnpm proof:musicfit`; `pnpm proof:editor-interactions` own-template
rows (keyboard path, the dialog's requests, 409 stale with the remade lists); `audit:a11y` own-template states; `audit:testids`.
(See the integration report for the exact counts of each run.)

## Not verified
Nobody has looked at or listened to a film made from a saved template. The commit time of a 120-shot apply (~1000 inner ops) was
not measured. The laptop items of the plan (L1–L7: a real family film, Windows file modes, a large real library, a restore on
another machine) cannot be checked here.
