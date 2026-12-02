/**
 * Every site that reads, writes or copies a format override, or shifts clip keys (wave 8 subject; subject-verify C3/C4): each non-test line
 * under packages/core/src, packages/engine/src and apps/server/src that matches `.overrides`, `copyOverrides(` or `shiftKeyframes(`,
 * keyed by file and a snippet of the line (no line numbers). overrideSites.test.ts fails when a matching line appears that is not listed
 * (decide what format keys do there) or an entry matches no line any more (re-key or drop it). Once core SUBJECT_OPS_BUILT is true no
 * row may be `todo`: W1 makes each one true and sets `done` with the test that shows it.
 *
 * Rules (the verifier's table): shift = the same clip's start moved, shift its format keys by the same delta (shiftFormatKeys, the
 * shiftKeyframes rule); copy-shift = the right piece got a verbatim copy, then its keys shift; bake = sample the keys at the hold into the
 * static override and drop them (bakeFormatKeys); refuse = SUBJECT_REFUSALS.speedRefused when hasFormatKeys; verbatim = copied as is
 * (correct); drop = multicam applyLook drops them and reports FORMAT_KEYS_DROPPED; not-healable = healing two segments is refused when
 * either has format keys; no-carry = an angle's look does not carry them, `dropped` names them; kept = the op leaves keys alone (C4/C5);
 * projection = variants.ts (lead-built); contract = subjectContract.ts; owner = the format keys' own op, helpers and validation (W1); words = about wording/hidden/keep only, keys untouched;
 * n/a = not a format override.
 */
export type OverrideSiteRule = 'shift' | 'copy-shift' | 'bake' | 'refuse' | 'verbatim' | 'drop' | 'not-healable' | 'no-carry' | 'kept' | 'projection' | 'contract' | 'owner' | 'words' | 'n/a';
export interface OverrideSite { file: string; snippet: string; rule: OverrideSiteRule; status: 'done' | 'todo'; note: string }

export const OVERRIDE_SITES: readonly OverrideSite[] = [
  // ---- ops.ts: the copy sites of verifier C3
  { file: 'packages/core/src/ops.ts', snippet: 'if (k > 0) { copyOverrides(d, clip.id, p.id); created.push(p.id); }', rule: 'refuse', status: 'done', note: 'speed_ramp (first of the two identical lines): refuse speedRefused when hasFormatKeys, as master keys are refused (:936)' },
  { file: 'packages/core/src/ops.ts', snippet: 'if (k > 0) { copyOverrides(d, clip.id, p.id); created.push(p.id); }', rule: 'refuse', status: 'done', note: 'speed curve (second identical line): refuse speedRefused when hasFormatKeys, as master keys are refused (:1024)' },
  { file: 'packages/core/src/ops.ts', snippet: 'shiftKeyframes(clip, delta, d.settings.frameRate); // the animation stays attached to the content', rule: 'shift', status: 'done', note: 'trim start (ripple_trim reaches it through trim_clip): shiftFormatKeys(d, clip.id, delta) on the next line (property test)' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, clip.id, right.id);', rule: 'copy-shift', status: 'done', note: 'split right half (first of four identical lines): copy, then shiftFormatKeys(right, left)' },
  { file: 'packages/core/src/ops.ts', snippet: 'shiftKeyframes(right, left, d.settings.frameRate);', rule: 'copy-shift', status: 'done', note: 'split right half: shift beside it' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, clip.id, right.id);', rule: 'copy-shift', status: 'done', note: 'freeze, crossing clips right half: copy, then shift' },
  { file: 'packages/core/src/ops.ts', snippet: 'shiftKeyframes(right, left, d.settings.frameRate);', rule: 'copy-shift', status: 'done', note: 'freeze, crossing clips right half: shift beside it' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, src.id, held.id);', rule: 'bake', status: 'done', note: 'freeze, the held clip: bakeFormatKeys(d, src.id, held.id, local), as transformAt(src, a.at) bakes the master keys' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, f.clip.id, copy.id);', rule: 'verbatim', status: 'done', note: 'duplicate_clips: the copy is the same clip at another time, clip-local keys stay right' },
  { file: 'packages/core/src/ops.ts', snippet: 'function copyOverrides(d: ProjectDocument, fromClipId: string, toClipId: string) {', rule: 'verbatim', status: 'done', note: 'the helper copies the whole override, keys included; each caller decides the shift' },
  { file: 'packages/core/src/ops.ts', snippet: 'if (v.overrides[fromClipId]) v.overrides[toClipId] = structuredClone(v.overrides[fromClipId]!);', rule: 'verbatim', status: 'done', note: 'the helper body (structuredClone carries keyframes)' },
  { file: 'packages/core/src/ops.ts', snippet: 'const cur = v.overrides[a.clipId] ?? {};', rule: 'kept', status: 'done', note: 'set_variant_override: spreads cur, keys kept (C5; core subjectContracts.test.ts)' },
  { file: 'packages/core/src/ops.ts', snippet: 'if (Object.keys(next).length === 0) delete v.overrides[a.clipId]; else v.overrides[a.clipId] = next;', rule: 'kept', status: 'done', note: 'set_variant_override: an override holding only keys survives transform null' },
  { file: 'packages/core/src/ops.ts', snippet: "summary: `Format ${v.name}: ${v.overrides[a.clipId] ?", rule: 'kept', status: 'done', note: 'set_variant_override output (the override with its keys)' },
  { file: 'packages/core/src/ops.ts', snippet: 'for (const [id, ov] of Object.entries(v.overrides)) {', rule: 'words', status: 'done', note: 'attach_translation: removes only text, keeps the rest' },
  { file: 'packages/core/src/ops.ts', snippet: 'if (Object.keys(rest).length) v.overrides[id] = rest; else delete v.overrides[id];', rule: 'words', status: 'done', note: 'attach_translation: keys are in rest' },
  { file: 'packages/core/src/ops.ts', snippet: 'v.overrides[id] = { ...v.overrides[id], text };', rule: 'words', status: 'done', note: 'attach_translation cue text: spread keeps keys' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, clip.id, right.id);', rule: 'copy-shift', status: 'done', note: 'cut_range right piece: copy, then shift' },
  { file: 'packages/core/src/ops.ts', snippet: 'shiftKeyframes(right, delta, d.settings.frameRate);', rule: 'copy-shift', status: 'done', note: 'cut_range right piece: shift beside it' },
  { file: 'packages/core/src/ops.ts', snippet: 'copyOverrides(d, clip.id, right.id);', rule: 'copy-shift', status: 'done', note: 'insert_gap (openGap) right piece: copy, then shift' },
  { file: 'packages/core/src/ops.ts', snippet: 'shiftKeyframes(right, delta, d.settings.frameRate);', rule: 'copy-shift', status: 'done', note: 'insert_gap (openGap) right piece: shift beside it' },
  { file: 'packages/core/src/animation.ts', snippet: 'export function shiftKeyframes(clip: Clip, delta: T.RationalTime, rate: T.Rate): void {', rule: 'n/a', status: 'done', note: 'the master helper; shiftFormatKeys is the format twin, called beside each call above' },
  { file: 'packages/core/src/ops.ts', snippet: 'const formats = Object.values(d.variants ?? {}).filter((v) => Object.hasOwn(v.overrides, next.id)', rule: 'words', status: 'done', note: 'merge_cues (audit D6): reads which formats had wording of their own for the second cue, to name them in the warning; keys untouched (cues have none)' },
  // ---- multicam (verifier C3)
  { file: 'packages/core/src/multicamOps.ts', snippet: 'const ov = own(v.overrides, clip.id), next = look?.variantTransforms', rule: 'drop', status: 'done', note: 'applyLook: drop the format keys of the segment and report dropped {what: FORMAT_KEYS_DROPPED} (the plan said carry: wrong)' },
  { file: 'packages/core/src/multicamOps.ts', snippet: 'if (next) { if (ov) ov.transform = structuredClone(next); else v.overrides[clip.id] =', rule: 'drop', status: 'done', note: 'applyLook: the new framing replaces the transform; keys dropped above' },
  { file: 'packages/core/src/multicamOps.ts', snippet: 'else if (ov) { delete ov.transform; if (!Object.keys(ov).some(', rule: 'drop', status: 'done', note: 'applyLook: an override that held only keys is removed once they are dropped' },
  { file: 'packages/core/src/multicamOps.ts', snippet: 'v: Object.values(d.variants ?? {}).map((v) => own(v.overrides, c.id) ?? null) });', rule: 'not-healable', status: 'done', note: 'healable: false when hasFormatKeys of either segment, as with master c.keyframes (canonical equality alone would merge two halves whose keys differ in time base)' },
  { file: 'packages/core/src/multicamOps.ts', snippet: 'if (Object.hasOwn(v.overrides, cur.id)) delete v.overrides[cur.id];', rule: 'not-healable', status: 'done', note: 'heal deletes the merged segment\'s override; only reached through healable (made false above)' },
  { file: 'packages/core/src/multicam.ts', snippet: 'const ov = Object.hasOwn(v.overrides, clip.id) ? v.overrides[clip.id] : undefined; if (ov?.transform', rule: 'no-carry', status: 'done', note: 'lookOfClip: variantTransforms carry the static transform only; add dropped \'variant_keyframes\' when the clip has format keys' },
  // ---- the format keys' own op, helpers and validation (W1)
  { file: 'packages/core/src/subjectKeys.ts', snippet: 'const kf = own(v.overrides, clipId)?.keyframes;', rule: 'owner', status: 'done', note: 'shiftFormatKeys: the shiftKeyframes rule on every format (subjectCopies.property.test.ts)' },
  { file: 'packages/core/src/subjectKeys.ts', snippet: 'const src = own(v.overrides, fromClipId);', rule: 'owner', status: 'done', note: 'bakeFormatKeys reads the source format keys' },
  { file: 'packages/core/src/subjectKeys.ts', snippet: 'const to = own(v.overrides, toClipId) ?? (v.overrides[toClipId] = structuredClone(src));', rule: 'owner', status: 'done', note: 'bakeFormatKeys writes the held clip\'s static override, keys dropped' },
  { file: 'packages/core/src/subjectOps.ts', snippet: 'const cur = own(v.overrides, a.clipId);', rule: 'owner', status: 'done', note: 'set_variant_keyframes: spreads cur, so transform, hidden, text and keep stay (subjectOps.test.ts)' },
  { file: 'packages/core/src/subjectOps.ts', snippet: 'if (Object.keys(next).length === 0) delete v.overrides[a.clipId]; else v.overrides[a.clipId] = next;', rule: 'owner', status: 'done', note: 'set_variant_keyframes: an override left empty is deleted' },
  { file: 'packages/core/src/subjectReframe.ts', snippet: 'const stored = Object.hasOwn(variant.overrides, clip.id) ? variant.overrides[clip.id] : undefined;', rule: 'owner', status: 'done', note: 'the planner (W2) reads the format\'s stored keys to count the cap without counting replaced keys twice and to key an unmoving axis when keys exist (subjectReframe.test.ts); it writes only through the ops it returns' },
  { file: 'packages/core/src/validate.ts', snippet: 'for (const [clipId, ov] of Object.entries(va.overrides)) if (ov.keyframes) for (const i of formatKeyIssues(', rule: 'owner', status: 'done', note: 'the format-keys rule: pictures only, the master keys\' rules; an override whose clip is gone keeps its keys' },
  // ---- other copies and readers
  { file: 'packages/core/src/recipes.ts', snippet: 'v.overrides[copy.id] = structuredClone(v.overrides[clip.id]!);', rule: 'verbatim', status: 'done', note: 'portrait blur backdrop: same timing as the original, keys stay right; replace_clip_asset after it keeps them (C4)' },
  { file: 'packages/core/src/cameraPath.ts', snippet: 'const ov = Object.hasOwn(v.overrides, media.id) ? v.overrides[media.id] : undefined;', rule: 'kept', status: 'done', note: 'perform camera linked_formats warning: a format whose x, y and scale are fixed by format keys (or static values) is shielded too — count keys as fixing' },
  { file: 'packages/core/src/variants.ts', snippet: 'track.clips = track.clips.filter((c) => !v.overrides[c.id]?.hidden);', rule: 'projection', status: 'done', note: 'hidden' },
  { file: 'packages/core/src/variants.ts', snippet: 'const ov = v.overrides[c.id];', rule: 'projection', status: 'done', note: 'format keys applied (lead pre-pass, subjectContracts.test.ts)' },
  { file: 'packages/core/src/subjectContract.ts', snippet: 'for (const ov of Object.values(v.overrides)) if (ov.keyframes)', rule: 'contract', status: 'done', note: 'formatKeyCount' },
  { file: 'packages/core/src/subjectContract.ts', snippet: 'const ov = Object.hasOwn(v.overrides, clipId) ? v.overrides[clipId] : undefined;', rule: 'contract', status: 'done', note: 'hasFormatKeys' },
  { file: 'packages/core/src/audience.ts', snippet: 'const overrides = v.overrides ?? {};', rule: 'words', status: 'done', note: 'audience rules read keep and textStyle; transforms and keys untouched' },
  { file: 'packages/core/src/audienceValidate.ts', snippet: 'for (const [clipId, ov] of Object.entries(v.overrides)) {', rule: 'words', status: 'done', note: 'keep rules' },
  { file: 'packages/core/src/audienceOps.ts', snippet: 'const cur = v.overrides[a.clipId] ?? {};', rule: 'kept', status: 'done', note: 'set_audience_keep spreads cur' },
  { file: 'packages/core/src/audienceOps.ts', snippet: 'if (Object.keys(next).length) v.overrides[a.clipId] = next; else delete v.overrides[a.clipId];', rule: 'kept', status: 'done', note: 'set_audience_keep' },
  { file: 'packages/core/src/lifeOps.ts', snippet: 'Object.hasOwn(v.overrides, clip.id) && v.overrides[clip.id]!.text !== undefined', rule: 'words', status: 'done', note: 'title fields in format wording' },
  { file: 'packages/core/src/lifeOps.ts', snippet: 'if (text === w.variant.overrides[clip.id]!.text) continue;', rule: 'words', status: 'done', note: 'title fields' },
  { file: 'packages/core/src/lifeOps.ts', snippet: 'w.variant.overrides[clip.id]!.text = text;', rule: 'words', status: 'done', note: 'title fields' },
  { file: 'packages/core/src/findReplace.ts', snippet: 'if (viewed?.overrides[c.id]?.text !== undefined) continue;', rule: 'words', status: 'done', note: 'find and replace' },
  { file: 'packages/core/src/findReplace.ts', snippet: 'for (const clipId of Object.keys(v.overrides).sort()) {', rule: 'words', status: 'done', note: 'find and replace' },
  { file: 'packages/core/src/findReplace.ts', snippet: 'const text = v.overrides[clipId]!.text;', rule: 'words', status: 'done', note: 'find and replace' },
  { file: 'packages/core/src/fields.ts', snippet: 'for (const [clipId, ov] of Object.entries(v.overrides)) if (ov.text !== undefined && namesPerson(', rule: 'words', status: 'done', note: 'people fields' },
  { file: 'packages/core/src/fields.ts', snippet: 'for (const [clipId, ov] of Object.entries(v.overrides)) if (ov.text !== undefined && titles.has(', rule: 'words', status: 'done', note: 'age words' },
  { file: 'packages/core/src/fields.ts', snippet: 'const ov = Object.hasOwn(v.overrides, clipId) ? v.overrides[clipId] : undefined;', rule: 'words', status: 'done', note: 'format wording of a title' },
  { file: 'packages/core/src/fields.ts', snippet: 'delete source.variants[variantId]!.overrides[clipId]!.hidden;', rule: 'words', status: 'done', note: 'a projection clone for wording' },
  { file: 'packages/core/src/fields.ts', snippet: 'for (const [clipId, ov] of Object.entries(v.overrides)) {', rule: 'words', status: 'done', note: 'format wording' },
  { file: 'packages/core/src/lineage.ts', snippet: "Object.hasOwn(v.overrides, c.id) ? v.overrides[c.id]!.text : undefined;", rule: 'words', status: 'done', note: 'caption wording' },
  { file: 'packages/core/src/craftOps.ts', snippet: 'Object.hasOwn(v.overrides, at.clipId) ? v.overrides[at.clipId]!.text : undefined', rule: 'words', status: 'done', note: 'replace text' },
  { file: 'packages/core/src/queries.ts', snippet: 'overrides: Object.values(v.overrides).filter(hasFormatOverride).length,', rule: 'n/a', status: 'done', note: 'summary count: a clip with format keys counts as adjusted (correct)' },
  { file: 'apps/server/src/peoplePrivacy.ts', snippet: 'for (const [clipId, ov] of Object.entries(v.overrides)) if (ov.text !== undefined && holdsPeopleField(', rule: 'words', status: 'done', note: 'people fields' },
  { file: 'apps/server/src/peoplePrivacy.ts', snippet: 'const ov = out.variants[variantId]?.overrides[clipId];', rule: 'words', status: 'done', note: 'family-free archive: text and hidden only' },
];

/**
 * Sites the walk cannot see (no override or shift in their lines) that the verifier named. Each is checked by a test in the file named
 * in `test` once SUBJECT_OPS_BUILT (W1).
 */
export const NAMED_SITES: readonly { op: string; rule: string; status: 'done' | 'todo'; test: string }[] = [
  { op: 'replace_clip_asset', rule: 'kept (C4): time-preserving, the same frames; the portrait blur relies on it', status: 'done', test: 'packages/core/src/subjectCopies.property.test.ts' },
  { op: 'replace_clip_media', rule: 'kept (C4) with the warning FORMAT_KEYS_KEPT_ON_MEDIA', status: 'done', test: 'packages/core/src/subjectCopies.property.test.ts' },
  { op: 'slip_clip / set_clip_speed / set_clip_reverse / set_clip_speed_ramp', rule: 'kept, as master keys (ops.ts:847-875, 1289-1312); the interface says the path no longer follows (subject.speedNote)', status: 'done', test: 'packages/core/src/subjectCopies.property.test.ts' },
  { op: 'apply_sequence_plan / attach_translation (new) / templates / own templates / lessons / audiences', rule: 'new ids without copied overrides: nothing to do', status: 'done', test: '—' },
];
