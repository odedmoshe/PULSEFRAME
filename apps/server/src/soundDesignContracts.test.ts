/**
 * Lead contracts of «הצעות סאונד» on the server (wave 8 sounddesign): the ten sounds exist in SFX with the pinned seconds and category
 * (D1), the booth registers them as used by sound suggestions (verify C13), the heard rule (C3: restart, another ffmpeg line, a missing
 * `played`, `skip`), and the builders' todo rows.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { SOUND_DESIGN_SOUNDS, BoothItemSchema } from '@pulseframe/core';
import { SFX } from './sfx.ts';
import { autoUsedSfx, boothItems } from './booth/registry.ts';

const env = { ffmpegLine: 'ffmpeg version 6.1.1-3ubuntu5 Copyright (c) 2000-2023 the FFmpeg developers', picturesRgba: `sha256:${'c'.repeat(64)}` };

describe('the ten sounds (D1)', () => {
  it('each id is in SFX with the pinned seconds and category', () => {
    for (const s of SOUND_DESIGN_SOUNDS) {
      const d = SFX.find((x) => x.id === s.id);
      expect(d, s.id).toBeDefined();
      expect([d!.seconds, d!.category], s.id).toEqual([T.toSeconds(s.seconds), s.category]);
      expect(T.lte(s.peakAt, s.seconds), s.id).toBe(true);
    }
  });
});

describe('booth: the ten sounds are used by sound suggestions (C13)', () => {
  it('autoUsedSfx holds the ten with sounddesign; their items are in more.auto-sounds with usedBy naming sounddesign and still parse', () => {
    const auto = autoUsedSfx();
    const items = new Map(boothItems(env).map((i) => [i.id, i]));
    for (const s of SOUND_DESIGN_SOUNDS) {
      expect([...(auto.get(s.id) ?? [])], s.id).toContain('sounddesign');
      const it = items.get(`sfx:${s.id}`)!;
      expect(it.group, s.id).toBe('more.auto-sounds');
      expect(it.usedBy, s.id).toContain('sounddesign');
      expect(BoothItemSchema.safeParse(it).success, s.id).toBe(true);
    }
  });
});
