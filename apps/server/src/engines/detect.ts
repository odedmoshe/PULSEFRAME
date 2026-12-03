/**
 * Finding the engines on this computer («מנועים», wave 8 engines W1; plan §3.4 as corrected by verify C5). Per descriptor
 * (packages/providers/src/engines.ts):
 * - `detect`: an ABSOLUTE path from the configured setting (yt-dlp: cfg.ytDlpPath, PF_YTDLP_PATH), else (Windows) the descriptor's
 *   default path when it exists, else the first hit of `which` / `where` (spawned with an argument array). The version comes from
 *   `versionArgs` matched by `versionRe`; the sha256 of the binary is cached by path + size + mtime (a binary replaced in place is read
 *   again). States: ready, not_installed (nothing found: `looksAt` says where the editor looked), not_working (found, but the version
 *   command failed or printed something else: the first line it printed is kept).
 * - FFmpeg also reports its licence from its own `-L` (first lines) and whether its `-h full` lists `-filter_complex_script` (6.x; when
 *   it does not, graph mode uses the 7.x `-/filter_complex <file>` form).
 * - `bundled` (the labelled stand-in «מנוע בדיקה — לא אמיתי»): registered only when cfg.enginesTest; run by the Python interpreter of
 *   cfg.toolsPython or python3/python on PATH.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { EngineInfo, EngineMode, EngineOutputKind, EngineState } from '@pulseframe/core';
import { engineDescriptors, type EngineDescriptor } from '@pulseframe/providers';
import type { Config } from '../config.ts';
import { PYTHON_WORKER_FLAGS } from '../pythonArgs.ts';

/** The labelled stand-in script, absolute (contract.ts ENGINE_STANDIN_SCRIPT). */
export const STANDIN_SCRIPT_PATH = path.resolve(import.meta.dirname, '../../../../packages/evals/fixtures/engines/standin.py');

/** Runs a program with an argument array (never a shell); injected in tests. */
export type EngineExec = (file: string, args: string[], timeoutMs: number) => Promise<{ code: number | null; stdout: string; stderr: string; error?: string }>;
export const defaultExec: EngineExec = (file, args, timeoutMs) => new Promise((resolve) => {
  execFile(file, args, { timeout: timeoutMs, maxBuffer: 4 << 20, windowsHide: true, shell: false }, (err, stdout, stderr) => {
    const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
    resolve({ code: e ? (typeof e.code === 'number' ? e.code : null) : 0, stdout: String(stdout), stderr: String(stderr), ...(e && typeof e.code !== 'number' ? { error: e.message } : {}) });
  });
});

export interface DetectedEngine {
  info: EngineInfo;
  descriptor: EngineDescriptor;
  /** the absolute program to spawn (ready / test_only only) */ program: string | null;
  /** arguments before the run's own (the stand-in: the Python flags and the script) */ prefixArgs: string[];
  /** sha256 of the binary that runs; null for the stand-in (contract: engineSha256 null) */ sha256: string | null;
  /** FFmpeg: 6 when its help lists -filter_complex_script, else 7 (engineGraphArgv's switch) */ graphMajor?: number;
}
interface CacheRow { key: string; sha256: string; version: string | null; problem?: string; licenceLines?: string[]; graphMajor?: number }

const firstLine = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0)?.slice(0, 300) ?? '';

export class EngineDetector {
  private cache = new Map<string, CacheRow>();
  constructor(private readonly o: { cfg: Pick<Config, 'ytDlpPath' | 'enginesTest' | 'toolsPython'>; exec?: EngineExec; platform?: NodeJS.Platform; standinScript?: string }) {}
  private get exec(): EngineExec { return this.o.exec ?? defaultExec; }
  private get platform(): NodeJS.Platform { return this.o.platform ?? process.platform; }

  descriptors(): readonly EngineDescriptor[] { return engineDescriptors({ test: !!this.o.cfg.enginesTest }); }

  async list(): Promise<EngineInfo[]> {
    const out: EngineInfo[] = [];
    for (const d of this.descriptors()) out.push((await this.detect(d)).info);
    return out;
  }
  async get(id: string): Promise<DetectedEngine | null> {
    const d = this.descriptors().find((x) => x.id === id);
    return d ? this.detect(d) : null;
  }

  /** `which` / `where` through spawn with an argument array; the first absolute hit. */
  async onPath(command: string): Promise<string | null> {
    const win = this.platform === 'win32';
    const r = await this.exec(win ? 'where' : 'which', [command], 10_000);
    if (r.code !== 0) return null;
    const hits = r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && (win ? path.win32.isAbsolute(l) : path.posix.isAbsolute(l)));
    return (win ? hits.find((h) => /\.exe$/i.test(h)) : undefined) ?? hits[0] ?? null;
  }

  private async locate(d: EngineDescriptor & { install: { kind: 'detect' } }): Promise<{ path: string | null; looksAt: string }> {
    const configured = d.install.configKey === 'PF_YTDLP_PATH' ? this.o.cfg.ytDlpPath ?? null : null;
    if (configured) return { path: configured, looksAt: `${d.install.configKey}=${configured}` };
    if (this.platform === 'win32' && d.install.defaultWindowsPath && fs.existsSync(d.install.defaultWindowsPath)) return { path: d.install.defaultWindowsPath, looksAt: d.install.defaultWindowsPath };
    const looksAt = [d.install.configKey ? `${d.install.configKey} (not set)` : null, this.platform === 'win32' ? d.install.defaultWindowsPath : null, `PATH (${d.install.commands.join(', ')})`].filter(Boolean).join('; ');
    for (const c of d.install.commands) { const p = await this.onPath(c); if (p) return { path: p, looksAt }; }
    return { path: null, looksAt };
  }

  private base(d: EngineDescriptor, state: EngineState, extra: Partial<EngineInfo> = {}): EngineInfo {
    return {
      id: d.id, title: d.title, state,
      licence: { name: d.licence.name, url: d.licence.url, readAt: d.licence.readAt, note: d.licence.note },
      modes: d.modes as EngineMode[], outputs: d.outputs as EngineOutputKind[], ...extra,
    };
  }

  async detect(d: EngineDescriptor): Promise<DetectedEngine> {
    const none = (info: EngineInfo): DetectedEngine => ({ info, descriptor: d, program: null, prefixArgs: [], sha256: null });
    if (d.install.kind === 'none') return none(this.base(d, 'planned'));
    if (d.install.kind === 'bundled') {
      const script = this.o.standinScript ?? STANDIN_SCRIPT_PATH;
      const python = this.o.cfg.toolsPython ?? (await this.onPath('python3')) ?? (await this.onPath('python'));
      if (!python || !fs.existsSync(script)) return none(this.base(d, 'not_installed', { looksAt: `${python ?? 'python3 / python on PATH'}; ${script}` }));
      return { info: this.base(d, 'test_only', { path: python, looksAt: script }), descriptor: d, program: python, prefixArgs: [...PYTHON_WORKER_FLAGS, script], sha256: null };
    }
    const install = d.install;
    const where = await this.locate(d as EngineDescriptor & { install: { kind: 'detect' } });
    if (!where.path) return none(this.base(d, 'not_installed', { looksAt: where.looksAt }));
    let st: fs.Stats;
    try { st = fs.statSync(where.path); } catch { return none(this.base(d, 'not_installed', { looksAt: where.looksAt, path: where.path })); }
    if (!st.isFile()) return none(this.base(d, 'not_working', { looksAt: where.looksAt, path: where.path, problem: 'the path is not a file' }));
    const key = `${where.path}|${st.size}|${st.mtimeMs}`;
    let row = this.cache.get(d.id);
    if (!row || row.key !== key) {
      const h = createHash('sha256');
      await pipeline(fs.createReadStream(where.path), h);
      row = { key, sha256: `sha256:${h.digest('hex')}`, version: null };
      const r = await this.exec(where.path, install.versionArgs, 15_000);
      const printed = `${r.stdout}\n${r.stderr}`;
      const m = new RegExp(install.versionRe, 'm').exec(r.stdout) ?? new RegExp(install.versionRe, 'm').exec(r.stderr);
      if (r.code === 0 && m?.[1]) row.version = m[1];
      else row.problem = firstLine(printed) || r.error || `exit code ${r.code}`;
      if (d.id === 'ffmpeg' && row.version) {
        const lic = await this.exec(where.path, ['-hide_banner', '-L'], 15_000);
        row.licenceLines = `${lic.stdout}\n${lic.stderr}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 4);
        const help = await this.exec(where.path, ['-hide_banner', '-h', 'full'], 30_000);
        row.graphMajor = /^-filter_complex_script\b/m.test(help.stdout) ? 6 : 7;
      }
      this.cache.set(d.id, row);
    }
    if (!row.version) return none(this.base(d, 'not_working', { looksAt: where.looksAt, path: where.path, sha256: row.sha256, problem: row.problem ?? 'no version printed' }));
    const info = this.base(d, 'ready', { looksAt: where.looksAt, path: where.path, version: row.version, sha256: row.sha256 });
    if (row.licenceLines?.length) info.licence = { ...info.licence, readAt: `\`ffmpeg -L\` of this build: ${row.licenceLines.join(' ')}`.slice(0, 600) };
    return { info, descriptor: d, program: where.path, prefixArgs: [], sha256: row.sha256, ...(row.graphMajor ? { graphMajor: row.graphMajor } : {}) };
  }
}
