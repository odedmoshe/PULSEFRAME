/**
 * One scrubber for text that tools and the system wrote (ffmpeg and ffprobe stderr, yt-dlp, engines, file-system errors) before it
 * reaches an API error, a job row (and so the event stream and MCP), a derivative row or an engine log download (whole-system audit
 * 2026-12-02, round 2). Absolute paths of this machine become placeholders: the data folder `<data>`, the library folder
 * `<library>`, the system temp folder `<tmp>`, the user's home `<home>`. On Windows a path is matched whatever its letter case and
 * slash direction (D:\PULSEFRAME-Tools\app\.data, d:/pulseframe-tools/APP/.data, \\?\D:\…). The file NAME after the folder is kept
 * (a blob is named by its hash; a library file by what the owner called it), so the message still says which file.
 *
 * The roots come from the running server (setScrubRoots in index.ts; read at every call, so a library folder chosen in Settings
 * counts at once). Longest root first, so the data folder inside the home folder reads `<data>`, not `<home>/…`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ScrubRoots { data?: string | null; library?: readonly (string | null | undefined)[]; tmp?: string | null; home?: string | null }
let current: () => ScrubRoots = () => ({ tmp: os.tmpdir(), home: os.homedir() });
/** Set by startServer; tests pass their own. */
export function setScrubRoots(get: () => ScrubRoots): void { current = get; cached = null; }
/** The scrubber of the running server's roots, built again at most every 2 s (a job's stage is written often; a library folder chosen in Settings counts within 2 s). */
let cached: { at: number; fn: (text: string) => string } | null = null;
const currentScrubber = () => {
  const t = Date.now();
  if (!cached || t - cached.at > 2000) cached = { at: t, fn: scrubberOf(current()) };
  return cached.fn;
};
/** The library folder in force for a data folder (PF_LIBRARY_DIR wins, else the Settings file library.json), or null. */
export function libraryRootOf(dataDir: string, envRoot: string | null | undefined): string | null {
  if (envRoot) return envRoot;
  try { const j = JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8')) as { root?: unknown }; return typeof j.root === 'string' ? j.root : null; } catch { return null; }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isWindowsForm = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p) || p.includes('\\');
/** A pattern for one root: POSIX as written; a Windows form in any letter case and either slash, with an optional \\?\ prefix. */
function rootPattern(root: string): { re: RegExp; len: number } | null {
  const r = root.replace(/[\\/]+$/, '');
  if (r.length < 2) return null; // never '/' or a bare drive
  const end = '(?=[\\\\/]|$|[^A-Za-z0-9._~-])';
  // and at the start of one: never inside a longer path or right after a placeholder (`<data>/tmp` is not the system /tmp)
  const start = '(?<![A-Za-z0-9._~>\\\\/-])';
  if (isWindowsForm(r)) {
    const segs = r.split(/[\\/]+/).filter(Boolean).map(esc);
    return { re: new RegExp(`${start}(?:\\\\\\\\\\?\\\\)?${segs.join('[\\\\/]+')}${end}`, 'gi'), len: r.length };
  }
  return { re: new RegExp(`${start}${esc(r)}${end}`, 'g'), len: r.length };
}

/** A scrubber for these roots (patterns built once). */
export function scrubberOf(roots: ScrubRoots): (text: string) => string {
  const list: { placeholder: string; root: string }[] = [];
  const add = (placeholder: string, p: string | null | undefined) => {
    if (!p) return;
    list.push({ placeholder, root: p });
    // a POSIX-looking root on Windows is still matched with backslashes; a resolved real path may differ from the configured one
    try { const real = fs.realpathSync.native(p); if (real !== p) list.push({ placeholder, root: real }); } catch { /* not there */ }
  };
  add('<data>', roots.data);
  for (const l of roots.library ?? []) add('<library>', l);
  add('<tmp>', roots.tmp);
  add('<home>', roots.home);
  const pats = list.map((x) => ({ ...x, p: rootPattern(x.root) })).filter((x) => x.p).sort((a, b) => b.p!.len - a.p!.len);
  return (text) => {
    if (!text) return text;
    let out = text;
    for (const x of pats) out = out.replace(x.p!.re, x.placeholder);
    return out;
  };
}
/** `text` with the roots replaced (see the header). */
export const scrubPaths = (text: string, roots?: ScrubRoots): string => (roots ? scrubberOf(roots) : currentScrubber())(text);

/** Every string inside `v` scrubbed (objects and arrays copied, other values as they are). */
export function scrubDeep<T>(v: T, roots?: ScrubRoots): T {
  const scrub = roots ? scrubberOf(roots) : currentScrubber();
  const walk = (x: unknown, depth: number): unknown => {
    if (typeof x === 'string') return scrub(x);
    if (depth > 20 || x === null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map((y) => walk(y, depth + 1));
    return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, y]) => [k, walk(y, depth + 1)]));
  };
  return walk(v, 0) as T;
}
