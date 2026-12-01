/**
 * «מה יש בקליפ» — validating a describer's reply (wave 8 `understand`; plan §3.4 "Validation", verify C12). BUILDER W2. Pure; nothing
 * is repaired or translated:
 * - the reply parses as ONE JSON object (one ``` fenced block is unwrapped, nothing else); unknown keys → invalid_reply
 *   (DescribeReplySchema is strict); at least one caption;
 * - captionHe / tagsHe are kept only when they hold a Hebrew letter (else dropped, never translated); lengths cut to
 *   UNDERSTAND_LIMITS (a string over a limit is cut at a word boundary, an array to its first items); empty strings dropped;
 * - finish 'length' → reply_cut (no retry in v1: the reply limit is already 800, decision 4); 'refusal' → refused;
 * - the result is a described NoteSpan's fields, or the failure reason. A failed span is stored failed — never filled in.
 * A reply longer than UNDERSTAND_LIMITS.replyMaxChars is not read (invalid_reply).
 */
import { DescribeReplySchema, UNDERSTAND_LIMITS, type NoteFailure, type NoteSpan } from './understandContract.ts';

export type DescribeFields = Pick<NoteSpan, 'caption' | 'tags' | 'text' | 'size'>;

const HEBREW_LETTER = /[א-ת]/;
/** The text cut to `max` characters at the last whitespace inside the limit (a hard cut when there is none); trimmed. */
export function cutAtWord(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const sp = head.search(/\s\S*$/);
  return (sp > 0 ? head.slice(0, sp) : head).trim();
}
/** One fenced block (```json … ``` or ``` … ```) around the whole reply is unwrapped; nothing else is touched. */
function unfence(raw: string): string {
  const t = raw.trim();
  const m = /^```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/.exec(t);
  return m ? m[1]!.trim() : t;
}
const cleanList = (xs: readonly string[] | undefined, maxChars: number, maxItems: number, keep: (s: string) => boolean = () => true): string[] =>
  (xs ?? []).map((x) => cutAtWord(x, maxChars)).filter((x) => x.length > 0 && keep(x)).slice(0, maxItems);

export function validateDescribeReply(raw: string | null, finish: 'tool' | 'stop' | 'length' | 'refusal' | 'other'): { ok: true; fields: DescribeFields } | { ok: false; why: NoteFailure } {
  if (finish === 'refusal') return { ok: false, why: 'refused' };
  if (finish === 'length') return { ok: false, why: 'reply_cut' };
  if (raw === null || raw.length > UNDERSTAND_LIMITS.replyMaxChars) return { ok: false, why: 'invalid_reply' };
  let json: unknown;
  try { json = JSON.parse(unfence(raw)); } catch { return { ok: false, why: 'invalid_reply' }; }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return { ok: false, why: 'invalid_reply' };
  const r = DescribeReplySchema.safeParse(json);
  if (!r.success) return { ok: false, why: 'invalid_reply' };
  const L = UNDERSTAND_LIMITS;
  const he = r.data.captionHe ? cutAtWord(r.data.captionHe, L.captionChars) : '';
  const en = r.data.captionEn ? cutAtWord(r.data.captionEn, L.captionChars) : '';
  const caption = { ...(he && HEBREW_LETTER.test(he) ? { he } : {}), ...(en ? { en } : {}) };
  if (!caption.he && !caption.en) return { ok: false, why: 'invalid_reply' };
  const tagsHe = cleanList(r.data.tagsHe, L.tagChars, L.tags, (x) => HEBREW_LETTER.test(x));
  const tagsEn = cleanList(r.data.tagsEn, L.tagChars, L.tags);
  const text = cleanList(r.data.onScreenText, L.textChars, L.textItems);
  return {
    ok: true,
    fields: {
      caption,
      ...(tagsHe.length || tagsEn.length ? { tags: { he: tagsHe, en: tagsEn } } : {}),
      ...(text.length ? { text } : {}),
      ...(r.data.shotSize ? { size: r.data.shotSize } : {}),
    },
  };
}
