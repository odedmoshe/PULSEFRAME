// W1 env (verify C10; enginesContracts.test.ts todo row "W1 env"): the minimal environment is built from nothing.
import { describe, expect, it } from 'vitest';
import { enginesEnv } from './env.ts';

const server = {
  PATH: '/usr/local/bin:/usr/bin', HOME: '/home/owner', PF_OWNER_TOKEN: 'secret-owner-token-123', PF_DATA_DIR: '/data', ANTHROPIC_API_KEY: 'sk-ant-xyz',
  HTTPS_PROXY: 'http://user:pass@proxy:3128', http_proxy: 'http://user:pass@proxy:3128', LD_PRELOAD: '/evil.so', SOME_TOOL_HOME: '/opt/tool', XDG_CACHE_HOME: '/home/owner/.cache',
};
describe('enginesEnv', () => {
  it('holds no PF_* name, no token value, no proxy credential; HOME and TMP inside the run folder; XDG_CACHE_HOME at the persistent cache', () => {
    const env = enginesEnv({ platform: 'linux', serverEnv: server, runDir: '/data/engines/runs/job_1', cacheDir: '/data/engines/cache/ffmpeg', engineDir: '/usr/bin', extraNames: ['SOME_TOOL_HOME', 'PF_OWNER_TOKEN', 'HTTPS_PROXY', 'http_proxy', 'PATH'] });
    expect(Object.keys(env).filter((k) => /^PF_/i.test(k))).toEqual([]);
    const values = Object.values(env).join('\n');
    for (const secret of ['secret-owner-token-123', 'sk-ant-xyz', 'user:pass', '/evil.so', '/home/owner']) expect(values).not.toContain(secret);
    expect(env).toEqual({
      PATH: '/usr/bin:/usr/local/bin', LANG: 'C.UTF-8',
      HOME: '/data/engines/runs/job_1/home', USERPROFILE: '/data/engines/runs/job_1/home',
      APPDATA: '/data/engines/runs/job_1/home/AppData/Roaming', LOCALAPPDATA: '/data/engines/runs/job_1/home/AppData/Local',
      TEMP: '/data/engines/runs/job_1/tmp', TMP: '/data/engines/runs/job_1/tmp', TMPDIR: '/data/engines/runs/job_1/tmp',
      XDG_CACHE_HOME: '/data/engines/cache/ffmpeg', SOME_TOOL_HOME: '/opt/tool',
    });
  });
  it('on Windows: the names a program needs, read case-insensitively; no LANG; the engine folder first on PATH', () => {
    const env = enginesEnv({ platform: 'win32', serverEnv: { Path: 'C:\\Windows\\system32;C:\\Windows', SYSTEMROOT: 'C:\\Windows', windir: 'C:\\Windows', ComSpec: 'C:\\Windows\\system32\\cmd.exe', PATHEXT: '.COM;.EXE', NUMBER_OF_PROCESSORS: '8', PROCESSOR_ARCHITECTURE: 'AMD64', OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\owner', PF_OWNER_TOKEN: 'x' },
      runDir: 'C:\\pf\\engines\\runs\\job_1', cacheDir: 'C:\\pf\\engines\\cache\\ffmpeg', engineDir: 'D:\\PULSEFRAME-Tools\\ffmpeg' });
    expect(env.PATH).toBe('D:\\PULSEFRAME-Tools\\ffmpeg;C:\\Windows\\system32;C:\\Windows');
    expect(env.SystemRoot).toBe('C:\\Windows');
    expect(env.COMSPEC).toBe('C:\\Windows\\system32\\cmd.exe');
    expect(env.USERPROFILE).toBe('C:\\pf\\engines\\runs\\job_1\\home');
    expect(env.TEMP).toBe('C:\\pf\\engines\\runs\\job_1\\tmp');
    expect(env.LANG).toBeUndefined();
    expect(Object.values(env)).not.toContain('C:\\Users\\owner');
    expect(Object.keys(env).some((k) => k.startsWith('PF_'))).toBe(false);
  });
});
