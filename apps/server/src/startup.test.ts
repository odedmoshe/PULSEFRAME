/** main.ts edges (startup.ts): the Windows shutdown signals, a port in use said in words, one close for many signals. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXIT_START_REFUSED, onceClose, shutdownSignals, startFailureMessage } from './startup.ts';

describe('start-up and shutdown edges', () => {
  it('Windows closes the server on Ctrl+C, a closed console window (SIGHUP) and Ctrl+Break (SIGBREAK)', () => {
    expect(shutdownSignals('win32')).toEqual(['SIGINT', 'SIGHUP', 'SIGBREAK']);
    expect(shutdownSignals('linux')).toEqual(['SIGINT', 'SIGTERM', 'SIGHUP']);
  });
  it('a port in use is said in Hebrew and English with the way out; other errors are left to the stack', () => {
    const m = startFailureMessage(Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }), 8787)!;
    expect(m).toContain('הפורט 8787 כבר תפוס');
    expect(m).toContain('Port 8787 is already in use');
    expect(m).toContain('PF_PORT');
    expect(startFailureMessage(new Error('boom'), 8787)).toBeNull();
  });
  it('closes once however many signals arrive', async () => {
    let closes = 0; const exits: number[] = [];
    const h = onceClose(async () => { closes++; }, (c) => exits.push(c));
    h(); h(); h();
    await new Promise((r) => setTimeout(r, 10));
    expect(closes).toBe(1);
    expect(exits).toEqual([0]);
  });
  it('start-pulseframe.cmd checks Node 22.12+, pnpm and ffmpeg first, goes on when git pull fails, and keeps CRLF', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const text = fs.readFileSync(path.join(root, 'start-pulseframe.cmd'), 'latin1');
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    const lines = text.split('\r\n');
    const at = (start: string) => lines.findIndex((l) => l.startsWith(start));
    expect(at('where node ')).toBeGreaterThan(0);
    expect(at('where pnpm ')).toBeGreaterThan(0);
    expect(at('where ffmpeg ')).toBeGreaterThan(0);
    expect(at('where node ')).toBeLessThan(at('call git pull'));
    expect(lines[at('call git pull')]).not.toContain('goto failed');
    // the version test itself, run against stand-in versions
    const js = /^node -e "(.*)" \|\|/.exec(lines[at('node -e ')]!)![1]!;
    const verdict = (v: string) => { let code = -1; new Function('process', js)({ versions: { node: v }, exit: (c: number) => { code = c; } }); return code; };
    expect([verdict('22.11.0'), verdict('22.12.0'), verdict('22.17.1'), verdict('24.1.0'), verdict('20.18.0')]).toEqual([1, 0, 0, 0, 1]);
  });
  it('start-pulseframe.cmd restarts after an unexpected stop, at most 3 times, never after a clean close, Ctrl+C or a refused start', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const text = fs.readFileSync(path.join(root, 'start-pulseframe.cmd'), 'latin1');
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    expect(/^[\x09\x0d\x0a\x20-\x7e]*$/.test(text)).toBe(true); // ASCII only, as the rest of the script (no code page question)
    const lines = text.split('\r\n');
    const run = lines.indexOf(':run'), start = lines.indexOf('call pnpm start');
    expect(run).toBeGreaterThan(0);
    expect(lines.indexOf('set "PF_RESTARTS=0"')).toBe(run - 1);
    expect(start).toBeGreaterThan(run);
    const after = lines.slice(start + 1, lines.indexOf('goto run'));
    expect(after[0]).toBe('set "PF_EXIT=%ERRORLEVEL%"');
    expect(after).toContain('if "%PF_EXIT%"=="0" goto done');
    expect(after).toContain(`if "%PF_EXIT%"=="${EXIT_START_REFUSED}" goto failed`);
    expect(after).toContain('if "%PF_EXIT%"=="130" goto done');
    expect(after).toContain('if "%PF_EXIT%"=="-1073741510" goto done'); // 0xC000013A, STATUS_CONTROL_C_EXIT
    expect(after).toContain('if %PF_RESTARTS% GTR 3 goto failed');
    expect(after.some((l) => /^echo The editor stopped unexpectedly/.test(l))).toBe(true);
    expect(after).toContain('set "PF_OPEN_BROWSER=0"');
  });
});
