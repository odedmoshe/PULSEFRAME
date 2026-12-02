/**
 * The second guard of verifier C3 (W1 owns this file after the pre-pass): a pure property over random keyed clips at five frame rates —
 * for split, insert_gap, cut_range and freeze outside the hold, the projected transformAt of every format at every unchanged timeline frame
 * is equal before and after. Plus the rows of overrideSites.allow.ts that are not shifts (bake, refuse, drop, not-healable, no-carry) and
 * the NAMED_SITES (replace_clip_asset / replace_clip_media keep the keys, the media warning; slip / speed / reverse leave them).
 */
import { describe, it } from 'vitest';

describe('format keys survive every copy (C3/C4; W1)', () => {
  it.todo('property: split at a random frame inside a keyed clip — every format\'s projected transformAt is unchanged at every frame of both pieces (5 rates, random keys incl. outside the clip, bezier and smooth easings)');
  it.todo('property: insert_gap through a keyed clip — unchanged at every frame before the gap and shifted exactly after it');
  it.todo('property: cut_range through a keyed clip — unchanged before the cut, shifted after it');
  it.todo('property: freeze_frame — unchanged outside the hold; the held clip shows the sampled value, as a static override, with no keys (bake)');
  it.todo('trim start (and ripple_trim through trim_clip): the projected framing at every remaining frame is unchanged');
  it.todo('speed_ramp and the speed curve refuse speedRefused when any format holds keys for the clip; nothing changes');
  it.todo('multicam: switch_angles / set_angle_look drop a segment\'s format keys and report dropped variant_keyframes; healing refuses to merge keyed segments; lookOfClip does not carry them and names them in dropped');
  it.todo('replace_clip_asset keeps the format keys (the portrait blur keeps subject and backdrop together in every format); replace_clip_media keeps them and warns format_keys_kept');
  it.todo('slip, speed, reverse and set_clip_speed_ramp leave format keys exactly as master keys are left');
  it.todo('duplicate_clips and the portrait blur backdrop copy the keys verbatim; one undo of each is exact');
});
