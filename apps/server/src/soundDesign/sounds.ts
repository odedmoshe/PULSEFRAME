/**
 * «הצעות סאונד» — the ten sounds as this server process renders them (wave 8 sounddesign, W2; contract.ts, verify C3 and C6).
 *
 * Each sound is rendered through sfx.ts `renderSfx` on the PREVIEW lane (the same queue, cache key and bit-exact ffmpeg line as makeSfx's
 * 'add' lane, so the bytes are the ones a placement stores). From those bytes: the content hash (`sha256:<hex>`, the format makeSfx and
 * the booth's x-pf-content-sha256 use) and the SAMPLE peak — stereo 48 kHz s16, the largest |sample| over both channels,
 * 20·log10(max/32768) dBFS; null for a silent file. It is a sample peak, not a true peak, and it is a fact of this machine's ffmpeg
 * build: another build may differ in the last bits, so nothing here claims the same peak elsewhere (C6). Measured once per process
 * (the recipe and the build do not change while it runs); a failure is not remembered, so the next call tries again.
 */
import { createHash } from 'node:crypto';
import { SOUND_DESIGN_SOUNDS, type SoundDesignSfxId } from '@pulseframe/core';
import { renderSfx, SFX, synth as defaultSynth, type SfxDef, type Synth } from '../sfx.ts';
import { ApiError } from '../store.ts';

export interface MeasuredSound { sfxId: SoundDesignSfxId; def: SfxDef; contentSha256: string; peakDbfs: number | null; samples: number }
export type SoundMeasure = { ok: true; sfxId: SoundDesignSfxId; def: SfxDef | undefined; sound: MeasuredSound } | { ok: false; sfxId: SoundDesignSfxId; def: SfxDef | undefined; error: { code: string; message: string } };

/** The canonical content hash of bytes, as makeSfx writes it. */
export const contentSha256 = (bytes: Buffer): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/**
 * The sample peak of a PCM s16le WAV in dBFS (max |s| over every channel; 20·log10(max/32768)); null when every sample is 0. Reads the
 * RIFF chunks (fmt must say PCM, 16 bits); throws on anything else, so a wrong file is never measured as if it were right.
 */
export function wavPeak(bytes: Buffer): { peakDbfs: number | null; max: number; channels: number; sampleRate: number; frames: number } {
  if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a RIFF/WAVE file');
  let at = 12, fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString('ascii', at, at + 4), size = bytes.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') {
      let format = bytes.readUInt16LE(body);
      if (format === 0xfffe && size >= 26) format = bytes.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE: the sub-format's first two bytes
      fmt = { format, channels: bytes.readUInt16LE(body + 2), sampleRate: bytes.readUInt32LE(body + 4), bits: bytes.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV data chunk before its fmt chunk');
      if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`WAV is not PCM s16 (format ${fmt.format}, ${fmt.bits} bits)`);
      const end = Math.min(bytes.length, body + size);
      let max = 0;
      for (let i = body; i + 1 < end; i += 2) { const s = bytes.readInt16LE(i); const a = s < 0 ? -s : s; if (a > max) max = a; }
      const frames = Math.floor((end - body) / (2 * Math.max(1, fmt.channels)));
      return { peakDbfs: max === 0 ? null : 20 * Math.log10(max / 32768), max, channels: fmt.channels, sampleRate: fmt.sampleRate, frames };
    }
    at = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

/** Measures the ten sounds on this process's own render; cached per measurer (one per runtime, one runtime per process). */
export function createSoundMeasurer(tmpDir: () => string, queue: Synth = defaultSynth) {
  const done = new Map<SoundDesignSfxId, MeasuredSound>();
  async function one(sfxId: SoundDesignSfxId): Promise<SoundMeasure> {
    const hit = done.get(sfxId);
    if (hit) return { ok: true, sfxId, def: hit.def, sound: hit };
    const def = SFX.find((s) => s.id === sfxId);
    if (!def) return { ok: false, sfxId, def, error: { code: 'not_found', message: `sound effect "${sfxId}" does not exist in this build` } };
    try {
      const bytes = await renderSfx(tmpDir(), def, queue, 'preview');
      const p = wavPeak(bytes);
      const sound: MeasuredSound = { sfxId, def, contentSha256: contentSha256(bytes), peakDbfs: p.peakDbfs, samples: p.frames };
      done.set(sfxId, sound);
      return { ok: true, sfxId, def, sound };
    } catch (e) {
      // sfx.ts's own refusal (sfx_unavailable when ffmpeg cannot start, sfx_unsupported, sfx_timeout, synthesis_busy …): passed on as it is
      if (e instanceof ApiError) return { ok: false, sfxId, def, error: { code: e.code, message: e.message } };
      return { ok: false, sfxId, def, error: { code: 'sfx_render_failed', message: e instanceof Error ? e.message : String(e) } };
    }
  }
  return {
    one,
    /** the ten, in SOUND_DESIGN_SOUNDS order; rendered one after another (the shared queue bounds ffmpeg runs anyway) */
    async all(): Promise<SoundMeasure[]> {
      const out: SoundMeasure[] = [];
      for (const s of SOUND_DESIGN_SOUNDS) out.push(await one(s.id));
      return out;
    },
    /** TEST: forget what was measured (a test that replaces the synth runner) */
    forget: () => done.clear(),
  };
}
export type SoundMeasurer = ReturnType<typeof createSoundMeasurer>;
