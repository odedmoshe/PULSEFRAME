// W1 log and progress bookkeeping (contract.ts RULES "The log"): whole up to the limit, then head + a line with the count left out + tail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { EngineLog, lineSplitter, readProgressFile } from './run.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-run-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('EngineLog', () => {
  it('keeps the log whole up to logBytes', () => {
    const f = path.join(dir, 'whole.txt');
    const log = new EngineLog(f, { logBytes: 1000, logHeadBytes: 100, tailLines: 2 });
    for (let i = 0; i < 10; i++) log.line(`[out] line ${i}`);
    log.close();
    expect(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)).toHaveLength(10);
    expect(log.lastTail()).toEqual(['[out] line 8', '[out] line 9']);
  });
  it('beyond logBytes: the first lines up to logHeadBytes, how many bytes were left out, and the last lines; line breaks kept', () => {
    const f = path.join(dir, 'cut.txt');
    const log = new EngineLog(f, { logBytes: 200, logHeadBytes: 60, tailLines: 20 });
    for (let i = 0; i < 100; i++) log.line(`[err] line ${String(i).padStart(3, '0')}`); // 16 bytes a line, 1600 in all
    const size = log.close();
    const text = fs.readFileSync(f, 'utf8');
    expect(size).toBe(Buffer.byteLength(text));
    const lines = text.split('\n').filter(Boolean);
    expect(lines.slice(0, 3)).toEqual(['[err] line 000', '[err] line 001', '[err] line 002']);
    const marker = lines.find((l) => l.startsWith('[log] '))!;
    expect(marker).toMatch(/^\[log\] \d+ bytes left out here/);
    expect(lines.at(-1)).toBe('[err] line 099');
    const left = Number(/\[log\] (\d+) bytes/.exec(marker)![1]);
    const kept = lines.filter((l) => l !== marker).length * 15;
    expect(left + kept).toBe(1500);
    for (const l of lines) expect(l === marker || /^\[err\] line \d{3}$/.test(l)).toBe(true);
  });
});
describe('progress and lines', () => {
  it('reads the last block of FFmpeg\'s -progress file', () => {
    expect(readProgressFile('frame=10\nout_time_us=1000000\nprogress=continue\nframe=25\nout_time_us=2500000\nprogress=end\n')).toEqual({ frame: 25, outTimeSeconds: 2.5 });
  });
  it('splits on \\n, \\r\\n and a lone \\r (FFmpeg\'s stats), keeping a partial line until the end', () => {
    const got: string[] = [];
    const s = lineSplitter((l) => got.push(l));
    s.push(Buffer.from('a\r\nb\rc')); s.push(Buffer.from('d\n')); s.push(Buffer.from('tail'));
    s.end();
    expect(got).toEqual(['a', 'b', 'cd', 'tail']);
  });
});
