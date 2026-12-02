/**
 * «הקלטה» — the voice part file (wave 8 capture, verify C6): raw 16-bit little-endian mono PCM parts appended after a 44-byte
 * RIFF/WAVE header that is written as a placeholder when the take opens and patched (pwrite at offset 0) when it finishes or is
 * recovered, after the data was cut to an even byte count (whole samples). Pure Node; no copy of the take is ever made.
 */
import fs from 'node:fs';
import { RECORDING_LIMITS } from '@pulseframe/core';

const HEADER = RECORDING_LIMITS.wavHeaderBytes;
const BITS = RECORDING_LIMITS.voiceBitsPerSample;

/** The canonical 44-byte PCM WAVE header for `dataBytes` of 16-bit samples. Sizes above 4 GiB − 1 are clamped (RIFF's limit). */
export function wavHeader(dataBytes: number, sampleRate: number, channels = 1): Buffer {
  if (!Number.isSafeInteger(dataBytes) || dataBytes < 0) throw new RangeError(`wavHeader: ${dataBytes} is not a byte count`);
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0) throw new RangeError(`wavHeader: ${sampleRate} is not a sample rate`);
  const b = Buffer.alloc(HEADER);
  const blockAlign = channels * (BITS / 8);
  const clamp = (n: number) => Math.min(0xffffffff, n);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(clamp(36 + dataBytes), 4);
  b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(sampleRate, 24);
  b.writeUInt32LE(sampleRate * blockAlign, 28);
  b.writeUInt16LE(blockAlign, 32);
  b.writeUInt16LE(BITS, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(clamp(dataBytes), 40);
  return b;
}

/**
 * Cuts the voice part file to whole samples (an even data byte count) and writes the header for what is there, in place. Returns the
 * file's final size. A file shorter than its header gets the header and no data.
 */
export function patchWavFile(file: string, sampleRate: number, channels = 1): number {
  const fd = fs.openSync(file, 'r+');
  try {
    const size = fs.fstatSync(fd).size;
    let data = Math.max(0, size - HEADER);
    data -= data % (channels * (BITS / 8));
    if (size !== HEADER + data) fs.ftruncateSync(fd, HEADER + data);
    fs.writeSync(fd, wavHeader(data, sampleRate, channels), 0, HEADER, 0);
    fs.fsyncSync(fd);
    return HEADER + data;
  } finally { fs.closeSync(fd); }
}
