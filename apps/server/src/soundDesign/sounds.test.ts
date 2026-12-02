/** The sample peak read from a PCM s16 WAV (sounds.ts wavPeak): both channels, any chunk order, silence and wrong formats said so. */
import { describe, expect, it } from 'vitest';
import { wavPeak } from './sounds.ts';

function wav(samples: number[], opts: { channels?: number; bits?: number; format?: number; extra?: Buffer } = {}): Buffer {
  const channels = opts.channels ?? 2, bits = opts.bits ?? 16;
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(s, 2 * i));
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(opts.format ?? 1, 0); fmt.writeUInt16LE(channels, 2); fmt.writeUInt32LE(48000, 4); fmt.writeUInt32LE(48000 * channels * 2, 8); fmt.writeUInt16LE(channels * 2, 12); fmt.writeUInt16LE(bits, 14);
  const chunk = (id: string, body: Buffer) => { const h = Buffer.alloc(8); h.write(id, 0, 'ascii'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), ...(opts.extra ? [chunk('LIST', opts.extra)] : []), chunk('data', data)]);
  const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

describe('wavPeak', () => {
  it('takes the largest |sample| over both channels (the right channel louder here), 20·log10(max/32768)', () => {
    const p = wavPeak(wav([100, -200, 50, 16384]));
    expect(p.max).toBe(16384);
    expect(p.peakDbfs).toBeCloseTo(20 * Math.log10(0.5), 12);
    expect([p.channels, p.sampleRate, p.frames]).toEqual([2, 48000, 2]);
  });
  it('a negative full-scale sample is 0 dBFS; an odd-length LIST chunk before data is skipped', () => {
    expect(wavPeak(wav([-32768, 0], { extra: Buffer.from('abc') })).peakDbfs).toBe(0);
  });
  it('silence is null, never a number', () => {
    expect(wavPeak(wav([0, 0, 0, 0])).peakDbfs).toBeNull();
  });
  it('refuses what it cannot read as PCM s16', () => {
    expect(() => wavPeak(wav([1, 2], { format: 3 }))).toThrow(/not PCM s16/);
    expect(() => wavPeak(wav([1, 2], { bits: 24 }))).toThrow(/not PCM s16/);
    expect(() => wavPeak(Buffer.from('not a wav file at all'))).toThrow(/RIFF/);
  });
});
