/**
 * The engine registry of «מנועים» (wave 8 engines, round 1; core engineContract.ts). A NEW registry beside the capability registry, not a
 * third provider kind in DescriptorSchema: capabilities are reviewed code with qualification flags; an engine runs code nobody reviewed,
 * so those flags would be false forever (plan §3.1). Lead pre-pass; rows are data. This package does not depend on @pulseframe/core:
 * the mode and output names are repeated here and apps/server/src/enginesContracts.test.ts checks they are the core lists.
 *
 * Round 1 rows: `ffmpeg` (built: the program the server already uses, found by its absolute path), `yt-dlp` (built: DETECTED at a
 * configured path, PF_YTDLP_PATH, default under D:\PULSEFRAME-Tools on the owner's laptop; the laptop helper fetches it and records its
 * hash; no in-editor install), `test.stand-in` (test-only, labelled «מנוע בדיקה — לא אמיתי», registered only when PF_ENGINES_TEST=1),
 * and planned rows (no licence claimed: each is read at its source by the builder of its round).
 * Licences: FFmpeg's depends on the build — the detected binary's own `ffmpeg -L` is shown (here, 2026-11-26: "GNU General Public License
 * … version 2 … or (at your option) any later version", Ubuntu build 6.1.1-3ubuntu5); yt-dlp: Unlicense, read at
 * https://raw.githubusercontent.com/yt-dlp/yt-dlp/master/LICENSE on 2026-11-26 (sources-research.md B1). Engines are separate programs
 * (GPL / AGPL tools only this way).
 */
export type EngineDescriptorState = 'built' | 'planned' | 'test-only';
export type EngineDescriptorMode = 'argv' | 'graph' | 'script';
export type EngineDescriptorOutput = 'video' | 'audio' | 'image' | 'json';
export interface EngineDescriptor {
  id: string; version: string;
  title: { he: string; en: string }; description: { he: string; en: string };
  state: EngineDescriptorState;
  licence: { name: string; url: string; readAt: string | null; separateProgram: true; note: { he: string; en: string } };
  /**
   * How the editor finds it. `detect`: an absolute path from the configured setting (`configKey`), else the first of `commands` found on
   * PATH (where/which); version from `versionArgs`, matched by `versionRe` (first group); sha256 of the binary cached by path+size+mtime.
   * `bundled`: the labelled stand-in script shipped with the tests. Planned rows: `none` (designed in their round).
   */
  install: { kind: 'detect'; commands: string[]; versionArgs: string[]; versionRe: string; configKey?: string; defaultWindowsPath?: string }
         | { kind: 'bundled'; script: string }
         | { kind: 'none' };
  /** modes a run request may use; an empty list means the engine is run only by the editor's own fixed command (yt-dlp: the link import) */
  modes: EngineDescriptorMode[];
  scriptExt: string | null;
  outputs: EngineDescriptorOutput[];
  defaultSeconds: number;
  gpu: 'none' | 'optional' | 'needs';
  hebrew: 'unverified' | 'checked-here';
  /** English notes for agents, served in the MCP resource pulseframe://engines/contract */
  authoring: string;
}

export const ENGINE_DESCRIPTORS: readonly EngineDescriptor[] = [
  {
    id: 'ffmpeg', version: '1.0.0', state: 'built',
    title: { he: 'FFmpeg', en: 'FFmpeg' },
    description: { he: 'תוכנה לעיבוד וידאו, צליל ותמונות: פילטרים, קידוד, גלי קול, כתוביות מעוצבות ועוד', en: 'A program that processes video, sound and pictures: filters, encoding, waveforms, styled captions and more' },
    licence: { name: 'LGPL-2.1-or-later or GPL-2.0-or-later, by build (the detected binary\'s own `ffmpeg -L`)', url: 'https://ffmpeg.org/legal.html', readAt: '2026-11-26: `ffmpeg -L` of the build here (6.1.1-3ubuntu5) says GPL version 2 or any later version; the laptop build is read by detect',
      separateProgram: true, note: { he: 'תוכנה נפרדת; הרישיון תלוי בגרסה שהותקנה ומוצג כפי שהיא מדפיסה אותו', en: 'A separate program; its licence depends on the installed build and is shown as the build prints it' } },
    install: { kind: 'detect', commands: ['ffmpeg'], versionArgs: ['-hide_banner', '-version'], versionRe: '^ffmpeg version (\\S+)' },
    modes: ['argv', 'graph'], scriptExt: 'txt', outputs: ['video', 'audio', 'image', 'json'], defaultSeconds: 1_800, gpu: 'none', hebrew: 'unverified',
    authoring: 'argv: the whole command after `ffmpeg` with {in:name} {out:name} placeholders (paths relative to the run folder). graph: only the -filter_complex graph; media input k (in the order of `inputs`, text and font inputs skipped) is [k:v] / [k:a]; label each output pad [<output name>]. Fonts staged into fonts/ (ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts). Transparent video: VP9 yuva420p WebM.',
  },
  {
    id: 'yt-dlp', version: '1.0.0', state: 'built',
    title: { he: 'yt-dlp', en: 'yt-dlp' },
    description: { he: 'הורדה מאתרי וידאו לפי כתובת של דף, לייבוא לפרויקט', en: 'Downloads from video sites by the address of a page, to import into the project' },
    licence: { name: 'Unlicense', url: 'https://raw.githubusercontent.com/yt-dlp/yt-dlp/master/LICENSE', readAt: '2026-11-26 (sources-research.md B1; version 2026.11.23 on PyPI that day)',
      separateProgram: true, note: { he: 'תוכנה נפרדת בתיקיית הכלים. לאתרים יש תנאי שימוש משלהם להורדות', en: 'A separate program in the tools folder. Sites have their own terms of use for downloads' } },
    install: { kind: 'detect', commands: ['yt-dlp'], versionArgs: ['--version'], versionRe: '^(\\d{4}\\.\\d{2}\\.\\d{2}(?:\\.\\d+)?)', configKey: 'PF_YTDLP_PATH', defaultWindowsPath: 'D:\\PULSEFRAME-Tools\\yt-dlp\\yt-dlp.exe' },
    modes: [], scriptExt: null, outputs: ['video', 'audio'], defaultSeconds: 3_600, gpu: 'none', hebrew: 'unverified',
    authoring: 'Not run with run_engine: use import_video_link (POST …/engines/link) with the page address; the editor builds the command (core YTDLP_ARGV: --use-extractors default,-generic, no playlists, the download limit) and imports the file with its source record. YouTube needs a JavaScript runtime beside yt-dlp (deno by default): an honest failure when absent.',
  },
  {
    id: 'test.stand-in', version: '1.0.0', state: 'test-only',
    title: { he: 'מנוע בדיקה — לא אמיתי', en: 'Test engine — not real' },
    description: { he: 'סקריפט בדיקה שמדמה מנוע (כותב פלטים, ישן, מפעיל תהליך נכד). רשום רק בבדיקות', en: 'A test script that stands in for an engine (writes outputs, sleeps, starts a grandchild). Registered only in tests' },
    licence: { name: 'part of this repository', url: 'packages/evals/fixtures/engines/standin.py', readAt: null, separateProgram: true, note: { he: 'לבדיקות בלבד', en: 'Tests only' } },
    install: { kind: 'bundled', script: 'packages/evals/fixtures/engines/standin.py' },
    modes: ['script'], scriptExt: 'json', outputs: ['video', 'audio', 'image', 'json'], defaultSeconds: 60, gpu: 'none', hebrew: 'unverified',
    authoring: 'Test only (PF_ENGINES_TEST=1). The script is a JSON list of actions the stand-in performs (write an output, write junk, sleep, spawn a grandchild, print its environment, overwrite its input).',
  },
  ...(['manim', 'blender', 'remotion', 'hyperframes'] as const).map((id): EngineDescriptor => ({
    id, version: '0.0.0', state: 'planned',
    title: { he: { manim: 'Manim', blender: 'Blender', remotion: 'Remotion', hyperframes: 'HyperFrames' }[id], en: { manim: 'Manim', blender: 'Blender', remotion: 'Remotion', hyperframes: 'HyperFrames' }[id] },
    description: { he: 'בגרסה הבאה', en: 'In the next version' },
    licence: { name: 'not read yet', url: '', readAt: null, separateProgram: true, note: { he: 'הרישיון ייקרא במקור כשהמנוע ייבנה', en: 'The licence is read at its source when the engine is built' } },
    install: { kind: 'none' }, modes: [], scriptExt: null, outputs: [], defaultSeconds: 1_800, gpu: id === 'blender' ? 'optional' : 'none', hebrew: 'unverified',
    authoring: 'Planned (round 2: the installer, then Manim → Blender → Remotion\'s renderer pointed at the editor\'s own Chromium; HyperFrames compositions rendered by their own program).',
  })),
];
/** The rows a server registers: the stand-in only when PF_ENGINES_TEST=1 (the caller passes the flag; never read here). */
export const engineDescriptors = (opts: { test: boolean }): readonly EngineDescriptor[] => ENGINE_DESCRIPTORS.filter((d) => d.state !== 'test-only' || opts.test);
export const engineDescriptor = (id: string, opts: { test: boolean }): EngineDescriptor | undefined => engineDescriptors(opts).find((d) => d.id === id);
