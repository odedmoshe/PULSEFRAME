/**
 * The minimal environment of an engine process («מנועים», wave 8 engines W1; contract.ts RULES, verify C10). Built from NOTHING: only
 * the names below, never `{ ...process.env }`. What this does not do: the engine still runs as the owner's user and could read files in
 * the data folder if its code goes looking (said in the ADR); the environment hides secrets from the environment, not from the disk.
 */
import path from 'node:path';

/** Windows names a program needs to start at all (contract.ts RULES). */
export const ENGINE_WINDOWS_NAMES = ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'] as const;
/** The names that point inside the run folder (or at the persistent cache), so nothing is written to the owner's profile. */
export const ENGINE_HOME_NAMES = ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP'] as const;

export interface EngineEnvOptions {
  platform: NodeJS.Platform;
  /** the server's own environment (read for PATH, the Windows names and the extra names only) */
  serverEnv: Readonly<Record<string, string | undefined>>;
  /** absolute run folder */ runDir: string;
  /** absolute `<enginesDir>/cache/<engine>` (fontconfig and other persistent caches, C10) */ cacheDir: string;
  /** the folder of the engine's binary, put first on PATH */ engineDir?: string;
  /** cfg.enginesExtraEnv: NAMES copied from the server's environment (config already drops PF_* names; dropped here too) */
  extraNames?: readonly string[];
}

/** Proxy variables can carry credentials (`http://user:pass@host`): never passed, even when named as extras. */
const NEVER = /^(PF_|HTTPS?_PROXY$|ALL_PROXY$|NO_PROXY$)/i;

export function enginesEnv(o: EngineEnvOptions): Record<string, string> {
  const win = o.platform === 'win32';
  const p = win ? path.win32 : path.posix;
  // On Windows variable names are case-insensitive: read them so.
  const get = (name: string): string | undefined => {
    if (!win) return o.serverEnv[name];
    const k = Object.keys(o.serverEnv).find((x) => x.toUpperCase() === name.toUpperCase());
    return k === undefined ? undefined : o.serverEnv[k];
  };
  const env: Record<string, string> = {};
  if (win) for (const n of ENGINE_WINDOWS_NAMES) { const v = get(n); if (v !== undefined) env[n] = v; }
  const sep = win ? ';' : ':';
  const sysPath = get('PATH') ?? '';
  env.PATH = [o.engineDir, ...sysPath.split(sep)].filter((x): x is string => !!x).filter((x, i, a) => a.indexOf(x) === i).join(sep);
  if (!win) env.LANG = 'C.UTF-8';
  const home = p.join(o.runDir, 'home');
  const tmp = p.join(o.runDir, 'tmp');
  env.HOME = home;
  env.USERPROFILE = home;
  env.APPDATA = p.join(home, 'AppData', 'Roaming');
  env.LOCALAPPDATA = p.join(home, 'AppData', 'Local');
  env.TEMP = tmp;
  env.TMP = tmp;
  if (!win) env.TMPDIR = tmp;
  env.XDG_CACHE_HOME = o.cacheDir;
  for (const n of o.extraNames ?? []) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) || NEVER.test(n) || n in env) continue;
    const v = get(n);
    if (v !== undefined) env[n] = v;
  }
  return env;
}
