/**
 * The visual lint of pnpm audit:a11y (visual audit 2026-12-02, lead decision V1): three checks that the contrast, name and focus
 * checks cannot see, run on every audited state of the same run.
 *   (a) reach: a control whose box lies outside the window with no scrolling container to bring it in, whose centre is cut off by a
 *       pane that does not scroll, or whose centre is covered by another element so a click there does not reach it.
 *   (b) latin: in Hebrew mode, visible interface text with Latin words that are not on the allow-list (product names, units, file
 *       types, codecs, key names). The person's own content is not interface text: whatever is written in dir="auto" (the editor's
 *       rule for user text, UX_REDESIGN §4.16), input values, clip labels and file names.
 *   (c) internal: in either language, visible text that looks like an internal marker (a phase or work-package number, «R§», a
 *       source file name, a raw snake_case code, a stored id such as user:local or prj_…, an unfilled {placeholder}, undefined/NaN).
 * Heuristic, like the rest of the audit. lintInPage runs in the page; ALLOW (below) is applied in Node by applyLintAllowList, and an
 * entry that matched nothing in a run is itself a finding, so an entry made for another agent's open item fails once it lands.
 */

export interface LintFinding { kind: 'outside' | 'cut' | 'covered' | 'latin' | 'internal'; el: string; text: string; detail?: string }

/** Runs in the page. `lang` is the interface language of the run. */
export function lintInPage(lang: string) {
  const vw = innerWidth, vh = innerHeight;
  const out: { kind: string; el: string; text: string; detail?: string }[] = [];
  const name = (el: Element) => { const t = (el as HTMLElement).dataset?.testid; const c = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : ''; return `${el.tagName.toLowerCase()}${t ? `[data-testid=${t}]` : ''}${c ? `.${c}` : ''}`; };
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    for (let p: Element | null = el; p; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; }
    return !el.closest('[inert], [aria-hidden=true], [hidden], details:not([open]) > :not(summary), .pf-sr, .sr-only');
  };
  const scrolls = (p: Element) => { const cs = getComputedStyle(p); return /(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1); };
  const clips = (p: Element) => { const cs = getComputedStyle(p); return /(hidden|clip)/.test(cs.overflowX + cs.overflowY); };
  const label = (el: Element) => ((el.getAttribute('aria-label') ?? el.textContent ?? '') as string).replace(/\s+/g, ' ').trim().slice(0, 60);

  // (a) reach. While a modal is open (aria-modal) only the topmost one is checked: the page behind it is meant to be out of reach.
  const modals = [...document.querySelectorAll('[aria-modal=true]')].filter(shown);
  const scope: ParentNode = modals.at(-1) ?? document;
  for (const el of scope.querySelectorAll('button, a[href], select, textarea, input:not([type=hidden]):not([type=file]), [role=tab], [role=button], [role=slider]')) {
    if (!shown(el) || (el as HTMLButtonElement).disabled) continue;
    // the canvas handles of a selected clip are cut at the edge of the viewer on purpose, with stand-ins at the edge for the handles
    // outside it (interactions.css .ch-clip); a menu that is open lies over what is under it on purpose
    if (el.closest('.ch-clip')) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    // reached when a click at its centre, or a quarter in from either side, lands on it (or on its own label); a control partly under a
    // thin line or a corner of another layer is still usable
    const reaches = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
      const hit = document.elementFromPoint(x, y);
      if (!hit) return false;
      if (hit === el || el.contains(hit) || hit.contains(el)) return true;
      const lab = hit.closest('label'); if (lab && (lab.contains(el) || (lab as HTMLLabelElement).htmlFor === el.id)) return true;
      // a tooltip or toast lying over a control for a moment is not a layout defect; nor is an open menu or list over what is under it
      // a popover that is open on purpose lies over what is under it: a non-modal dialog (the find panel), a summary's popover
      if (hit.closest('[role=tooltip], .pf-tip, [role=status], .pf-toast, [data-testid^=toast], [role=menu], [role=listbox], [role=dialog]:not([aria-modal=true]), [data-popover], .rc-popover')) return true;
      // under a sticky header of the scrolling area it sits in (the timeline's ruler): scrolled out of view, reachable by scrolling
      for (let q: Element | null = hit; q && q !== document.body; q = q.parentElement) if (getComputedStyle(q).position === 'sticky' && q.parentElement && (q.parentElement.contains(el))) return true;
      return false;
    };
    // a lane clip carries its volume line across its middle: a quarter from its top or bottom is still the clip
    if ([[cx, cy], [r.left + r.width / 4, cy], [r.right - r.width / 4, cy], [cx, r.top + r.height / 4], [cx, r.bottom - r.height / 4]].some(([x, y]) => reaches(x!, y!))) continue;
    let viaScroll = false, cutBy: Element | null = null;
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const q = p.getBoundingClientRect();
      const centreOut = cx < q.left - 1 || cx > q.right + 1 || cy < q.top - 1 || cy > q.bottom + 1;
      if (scrolls(p)) { if (centreOut) viaScroll = true; continue; }
      if (centreOut && clips(p)) { cutBy = p; break; }
    }
    if (viaScroll) continue;
    if (cutBy) { out.push({ kind: 'cut', el: name(el), text: label(el), detail: `centre outside ${name(cutBy)}` }); continue; }
    if (cx < 0 || cy < 0 || cx > vw || cy > vh) { out.push({ kind: 'outside', el: name(el), text: label(el), detail: `[${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}] in ${vw}×${vh}` }); continue; }
    const hit = document.elementFromPoint(cx, cy);
    out.push({ kind: 'covered', el: name(el), text: label(el), detail: `click at its centre reaches ${hit ? name(hit) : 'nothing'}` });
  }

  // (b) and (c) text
  // text marked as being in another language than the interface's (a quoted licence, a name) is content, not interface wording
  const userContent = `[dir=auto], bdi:not([dir=ltr]):not([dir=rtl]), pre, q, blockquote, [lang]:not([lang="${lang}"]):not(html), [data-system-detail], .pf-fp-name, .pf-fp-pair-face, input, textarea, select, option, canvas, svg, code, kbd, .clip, .clip-label, [contenteditable=true], [data-user-content]`;
  const words = /[A-Za-z][A-Za-z0-9+.#'’_/:-]*/g;
  const internal: [RegExp, string][] = [
    [/\bR§|§\s?\d/, 'section marker'], [/\b(?:phase|wave)\s?\d+[a-z]?\b/i, 'phase or wave number'], [/\bW[1-9]\b|\bADR-\d+/, 'work-package or ADR number'],
    [/\b[\w-]+\.(?:tsx?|mts|css)\b/, 'source file name'], [/\b[a-z]+(?:_[a-z0-9]+)+\b/, 'snake_case code'],
    [/\b(?:user|agent|server|phone):[a-z][\w-]*/, 'actor id'], [/\b(?:prj|ast|clp|seq|var|job|drop|trk|grant|cap)_[A-Za-z0-9]{6,}\b/, 'stored id'],
    [/\{[a-zA-Z]\w*\}/, 'unfilled placeholder'], [/\bundefined\b|\bNaN\b|\[object Object\]/, 'leaked value'],
  ];
  const seen = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t.length < 2) continue;
    const el = n.parentElement!;
    if (el.closest('script, style, noscript')) continue;
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    if (el.closest(userContent)) continue;
    const key = `${name(el)}|${t}`; if (seen.has(key)) continue; seen.add(key);
    for (const [re, what] of internal) if (re.test(t)) { out.push({ kind: 'internal', el: name(el), text: t.slice(0, 120), detail: what }); break; }
    if (lang === 'he') {
      const latin = (t.match(words) ?? []).filter((w) => w.length >= 2);
      if (latin.length) out.push({ kind: 'latin', el: name(el), text: t.slice(0, 120), detail: latin.join(' ') });
    }
  }
  return out;
}

/**
 * Latin words that may stand in Hebrew interface text: product, service and font names, units, file types and codecs, key names,
 * standards. Lower-cased; a word with a trailing digit run or a dotted extension is checked on its letters.
 */
export const LATIN_ALLOWED = new Set(`
pulseframe comfyui youtube pixabay openverse wikimedia commons chrome chromium edge firefox premiere resolve davinci final cut pro otio opentimelineio xml fcpxml edl aaf
ffmpeg ffprobe python whisper faster-whisper claude gpt chatgpt anthropic openai gemini google dropbox whatsapp tiktok reels shorts instagram facebook windows macos linux nvidia cuda nvenc amd intel
llama llama.cpp ollama lm studio onnx onnxruntime yt-dlp libass hqdn3d mediapipe rife realesrgan real-esrgan demucs rnnoise vosk piper kokoro coqui bark sd sdxl flux wan ltx hunyuan
heebo rubik assistant frank ruhl libre secular one alef varela round ibm plex sans hebrew mono karantina natural earth openstreetmap osm
fps db dbfs lufs lu bpm hz khz ms kb mb gb tb px pt cm mm in a4 a5 ai hdr sdr rgb rgba hex srgb rec bt rec709 bt709 p3 dci 4k 8k hd uhd fhd qhd
mp4 mov mkv webm avi m4v mp3 m4a aac wav flac ogg opus png jpg jpeg webp gif heic heif tif tiff bmp svg srt vtt ass ssa sfz cube lut json csv txt pdf zip tar ics
h264 h.264 h265 h.265 hevc av1 vp8 vp9 prores dnxhd dnxhr pcm yuv yuv420p
en he english chat completions pageup pagedown arrowup arrowdown arrowleft arrowright ctrl shift alt enter esc escape space home end tab del delete pgup pgdn backspace cmd option fn ins insert
otf ttf woff woff2 ofl cc by by-sa by-nc cc0 mit apache bsd gpl lgpl url http https api mcp rest sse id qr pin wi-fi wifi lan usb nas ssd hdd cpu gpu ram
`.split(/\s+/).filter(Boolean));

export interface LintAllow { state: RegExp; kind: LintFinding['kind']; text: RegExp; detail?: RegExp; owner: string; since: string; why: string }

/**
 * Reviewed exceptions. An entry names who owns the open item and when it was added; an entry that matches nothing in a run is a
 * finding of its own ("allow-list entry no longer needed"), so it is removed when its owner's work lands.
 */
export const LINT_ALLOW: LintAllow[] = [
  { state: /^send-/, kind: 'latin', text: /minFrames|brightestCell|limitLinear|drawnFrames/, owner: 'J5 journeys agent (export checks being translated: send/ChecksResult.tsx)', since: '2026-12-02', why: 'the export check card prints the check\'s raw measurement keys; J5 owns that file in this wave and words them; this entry fails once their wording lands' },
  { state: /^capture-countdown$/, kind: 'covered', text: /./, detail: /capture-countdown/, owner: 'capture (wave 8): by design', since: '2026-12-02', why: 'the 3-2-1 countdown before a recording lies over the whole window on purpose for three seconds (Escape cancels it); nothing under it is meant to be used then' },
  { state: /./, kind: 'covered', text: /./, detail: /marker-(label|color|remove)|marker-bar/, owner: 'lead (timeline: marker card over the top lane, the proof-migration report)', since: '2026-12-02', why: 'the marker card floats over the start of the top lane while the playhead rests on a marker; open product item, a fix changes proof:phase3 and proof:editor-interactions marker steps' },
];

/** A token that names a file, a path, a web address or an environment variable (setup instructions name them as they are). */
const technical = (raw: string) => { const w = raw.replace(/[.,:;)!?]+$/, ''); return /^#[0-9a-f]{3,8}$/i.test(w) || (/^[0-9a-f]{6}$/i.test(w) && /\d/.test(w)) || /[/\\]/.test(w) || /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(w) || /^[\w-]+\.(?:[a-z0-9]{2,5})$/i.test(w) || /^(https?|www)\b/i.test(w) || /^[\w-]+(\.[\w-]+)+$/.test(w); };
const latinWordsLeft = (detail: string) => detail.split(' ').filter(Boolean).filter((w) => !technical(w)).flatMap((w) => w.split('+')).map((w) => w.replace(/^[(«"']+|[.,:;)!?»"']+$/g, '')).filter((w) => w.length >= 2).filter((w) => { const k = w.toLowerCase().replace(/[’']s$/, '').replace(/[.,:;)]+$/, ''); return !(LATIN_ALLOWED.has(k) || LATIN_ALLOWED.has(k.replace(/\d+$/, '')) || /^[a-z]{1,3}\d+[a-z0-9]*$/i.test(k) && /\d/.test(k)); });

/** Drops the allowed Latin words and the allow-listed findings; returns what is left and marks the entries that were used. */
export function applyLintAllowList(state: string, found: LintFinding[], used: Set<number>): LintFinding[] {
  const left: LintFinding[] = [];
  for (const f of found) {
    let g = f;
    if (f.kind === 'latin') { const rest = latinWordsLeft(f.detail ?? ''); if (!rest.length) continue; g = { ...f, detail: rest.join(' ') }; }
    const i = LINT_ALLOW.findIndex((a) => a.kind === g.kind && a.state.test(state) && a.text.test(g.text) && (!a.detail || a.detail.test(g.detail ?? '')));
    if (i >= 0) { used.add(i); continue; }
    left.push(g);
  }
  return left;
}

/** The allow-list entries that matched nothing in this run (each is a finding). */
export const unusedAllowEntries = (used: Set<number>) => LINT_ALLOW.filter((_, i) => !used.has(i)).map((a) => ({ kind: 'stale-allow', owner: a.owner, since: a.since, state: a.state.source, text: a.text.source }));
