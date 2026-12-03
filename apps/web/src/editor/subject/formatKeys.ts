/**
 * The pure parts of editing a format's position keys in the editor (wave 8 subject, verifier C6 and C11b). A format's keys are stored per
 * property as the WHOLE list (set_variant_keyframes replaces a property's list), clip-local and frame-aligned. Nothing here touches the
 * store or the network; Editor.setTransformForView, FormatKeysList and the tests use it.
 */
import * as T from '@pulseframe/time';
import { FORMAT_KEY_PROPS, FORMAT_KEYS_KEPT_ON_MEDIA, type FormatKeyframes, type FormatKeyProp, type Keyframe, type OpCall } from '@pulseframe/core';

export const isFormatKeyProp = (p: string): p is FormatKeyProp => (FORMAT_KEY_PROPS as readonly string[]).includes(p);

/** The list with a linear key at `local` holding `value`: a key already at that time is replaced, the rest keep their place and easing. */
export function withKeyAt(list: readonly Keyframe[], local: T.RationalTime, value: number): Keyframe[] {
  const out = list.filter((k) => T.cmp(k.time, local) !== 0);
  out.push({ time: local, value, easing: 'linear' } as Keyframe);
  return out.sort((a, b) => T.cmp(a.time, b.time));
}

/**
 * C6. A write of `values` at the playhead in a format view. A property the format keys (x, y, scale with a non-empty list) gets ONE
 * set_variant_keyframes carrying that property's whole list with a key at `local`; every other property stays a set_variant_override.
 * `local` is clip-local and frame-aligned (the playhead is a frame time). Returns [] when there is nothing to write.
 */
export function formatWriteOps(args: { variantId: string; clipId: string; keys: FormatKeyframes | undefined; local: T.RationalTime; values: Record<string, number> }): OpCall[] {
  const { variantId, clipId, keys, local, values } = args;
  const keyed: Record<string, Keyframe[]> = {};
  const fixed: Record<string, number> = {};
  for (const [p, v] of Object.entries(values)) {
    const list = isFormatKeyProp(p) ? keys?.[p] : undefined;
    if (list && list.length) keyed[p] = withKeyAt(list, local, v);
    else fixed[p] = v;
  }
  const ops: OpCall[] = [];
  if (Object.keys(fixed).length) ops.push({ op: 'set_variant_override', args: { variantId, clipId, transform: fixed } });
  if (Object.keys(keyed).length) ops.push({ op: 'set_variant_keyframes', args: { variantId, clipId, keys: keyed } });
  return ops;
}

/** One row of the inspector list: a property and the key's index in that property's list. */
export interface FormatKeyRow { prop: FormatKeyProp; index: number; key: Keyframe }
export function formatKeyRows(keys: FormatKeyframes | undefined): FormatKeyRow[] {
  const rows: FormatKeyRow[] = [];
  for (const prop of FORMAT_KEY_PROPS) (keys?.[prop] ?? []).forEach((key, index) => rows.push({ prop, index, key }));
  return rows;
}
export const formatKeyTotal = (keys: FormatKeyframes | undefined): number => formatKeyRows(keys).length;

/** C11b. Delete one key: that property's whole list minus the key (an empty list becomes null, which clears the property). */
export function deleteKeyOps(variantId: string, clipId: string, keys: FormatKeyframes | undefined, prop: FormatKeyProp, index: number): OpCall[] {
  const list = keys?.[prop];
  if (!list || index < 0 || index >= list.length) return [];
  const rest = list.filter((_, i) => i !== index);
  return [{ op: 'set_variant_keyframes', args: { variantId, clipId, keys: { [prop]: rest.length ? rest : null } } }];
}
/** C11b. «ביטול העקיבה»: every key of the clip in this format (keys: null). */
export const clearKeysOps = (variantId: string, clipId: string): OpCall[] => [{ op: 'set_variant_keyframes', args: { variantId, clipId, keys: null } }];

/**
 * C4 at the call site: replace_clip_media keeps a clip's format keys and its output carries the warning FORMAT_KEYS_KEPT_ON_MEDIA
 * (`warnings: [{ code: 'format_keys_kept', clipIds }]`). This turns a commit's results into the notice the editor shows (warn and
 * continue: nothing is undone or asked), or null when no result carries it.
 */
export function keptKeysNotice(results: readonly { op: string; output?: Record<string, unknown> }[] | undefined, t: (key: string) => string): { kind: 'info'; title: string } | null {
  for (const r of results ?? []) {
    const ws = r.output?.warnings;
    if (r.op === 'replace_clip_media' && Array.isArray(ws) && ws.some((w) => (w as { code?: unknown })?.code === FORMAT_KEYS_KEPT_ON_MEDIA)) return { kind: 'info', title: t(`subject.warn.${FORMAT_KEYS_KEPT_ON_MEDIA}`) };
  }
  return null;
}
