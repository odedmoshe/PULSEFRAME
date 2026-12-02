/**
 * One rule for every file or folder name the product builds from words people typed (titles, clip and project names, skill
 * names): the publish track's cleanFolderName rules, shared (whole-system audit 2026-12-02, round 2). The owner works on Windows,
 * where a name with < > : " / \ | ? *, a control character, a trailing dot or space, or a device name (CON, NUL, COM1 …, also
 * with an extension: CON.png) cannot be created or opens the device instead. Hebrew, other scripts and emoji are KEPT: a name is
 * made safe, not made ASCII. Pure.
 */

/** Windows' reserved device names, compared with the part before the first dot (Microsoft "Naming Files", incl. COM0, superscripts, CONIN$). */
export const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;
/** C0 and C1 controls, DEL, the Arabic letter mark, LRM/RLM, the bidi embeddings, overrides and isolates (they reorder a name on screen). */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** The characters Windows refuses in a name (the path separators among them). */
export const WINDOWS_REFUSED_CHARS = /[<>:"/\\|?*]/g;

export interface SafeNameOptions {
  /** at most this many code points (cut at a character boundary: an emoji or a letter with its marks is never split); default 120 */
  maxChars?: number;
  /** what a refused character becomes; default '_' */
  replaceWith?: string;
  /** the name when nothing is left; default 'untitled' */
  fallback?: string;
}

/** Cut to at most `max` code points without splitting a user-perceived character. */
function cutGraphemes(s: string, max: number): string {
  if ([...s].length <= max) return s;
  let out = '', n = 0;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)) {
    const len = [...segment].length;
    if (n + len > max) break;
    out += segment; n += len;
  }
  return out;
}

/** A name (no extension) safe as a Windows file or folder name; see the header. */
export function safeNameStem(text: string, o: SafeNameOptions = {}): string {
  let s = String(text ?? '').normalize('NFC').replace(LONE_SURROGATE, '�').replace(INVISIBLE, '')
    .replace(WINDOWS_REFUSED_CHARS, o.replaceWith ?? '_').replace(/\s+/g, ' ').trim();
  s = cutGraphemes(s, o.maxChars ?? 120).replace(/[. ]+$/u, '');
  if (s === '' || /^\.+$/.test(s)) s = o.fallback ?? 'untitled';
  if (WINDOWS_RESERVED_NAME.test((s.split('.')[0] ?? '').trimEnd())) s = `_${s}`;
  return s;
}

/** `stem` made safe plus `ext` (with its dot, e.g. '.png'; itself made of safe characters by the caller). The whole stays a safe name. */
export function safeFileName(stem: string, ext: string, o: SafeNameOptions = {}): string {
  return `${safeNameStem(stem, o)}${ext}`;
}
