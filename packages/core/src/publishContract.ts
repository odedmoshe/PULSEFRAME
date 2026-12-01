/**
 * «פרסום» — sending a finished export out of the editor: YouTube (the owner's own channel, signed in through the owner's own
 * browser), a thumbnail (= the existing PNG export of a chosen frame), and a folder destination (wave 8 track `publish`, part B
 * of the lead's split of the sources plan). Pre-pass contract (lead): limits, the destinations' form fields and the facts each
 * one checks, the request and answer wire types, the API error and job failure tables (English here, Hebrew in
 * packages/i18n/src/publish.ts HE_PUBLISH), the term rows as read, and `validatePublish` — the ONE check the form, REST and MCP
 * call (complete: its rules are the destination's own, research C1). Imports only zod.
 *
 * Order of authority: the owner's decisions of 2026-11-26 (general-purpose editor; autonomy first, open by default) >
 * .artifacts/wave8/decisions.md «sources» B > sources-verify.md (C1, C2, C12, C13, C17; D5–D8) > sources-plan.md §3.3–3.4. So:
 * - Publishing changes nothing in the document: a published video is an outside fact recorded in the job row, not an op.
 * - Open mode: any credential that may edit the project (governance 'job') publishes when asked. A publish is outward and cannot
 *   be undone by the editor: the answer says so plainly (warning `publish_outward`) and continues. The visibility of an upload is
 *   PRIVATE unless the request names another (D5) — a default, said in the answer (`visibility_default_private`), not a gate.
 *   Guarded mode (the owner's switch): an agent is refused `publish_guarded` on the publish route only.
 * - Kept floors: the Google client and the sign-in token are typed / obtained in the owner's own session (the key floor, like a
 *   source key, FLOOR_SITES C9d); they never leave the server, never reach an agent, a job row, an answer or a log.
 * - Results are validated and never fabricated: a YouTube upload is `succeeded` only when the read-back (videos.list) returns the
 *   id with the sent title and privacy; a folder copy only when size and sha256 of every copy match.
 * - Validation issues are FACTS of the destination (lengths, bytes, a required answer, a file type), never policy.
 * NOT in version 1 (verify "Cut first", decisions B): the make_thumbnail op (C12), syntheticReport, the `license` field, the
 * step-by-step Google guide as its own page, playlists, captions upload, editing or removing a video after upload, other platforms.
 */
import { z } from 'zod';

/** The durable job of one publish. */
export const PUBLISH_JOB_TYPE = 'publish' as const;
/** Version 1 destinations (server descriptors in packages/providers/src/connectors/destinations.ts; ids equal, server test). */
export const PUBLISH_DESTINATIONS = ['youtube', 'folder'] as const;
export type PublishDestinationId = (typeof PUBLISH_DESTINATIONS)[number];
export const PUBLISH_VISIBILITIES = ['private', 'unlisted', 'public'] as const;
export type PublishVisibility = (typeof PUBLISH_VISIBILITIES)[number];
/** D5: a default, not a gate. */
export const DEFAULT_VISIBILITY: PublishVisibility = 'private';

/** Limits: the destinations' own numbers (research C1/C3, read 2026-11-26) and capacity, not policy. */
export const PUBLISH_LIMITS = {
  /** snippet.title: at most 100 characters, no '<' or '>' */ youtubeTitleChars: 100,
  /** snippet.description: at most 5000 bytes (UTF-8, counted with TextEncoder) */ youtubeDescriptionBytes: 5000,
  /** snippet.tags[]: 500 characters in total (how YouTube counts separators is a laptop check, P6) */ youtubeTagsChars: 500,
  /** videos.insert: files up to 256 GB (read as GiB here; the page writes "256GB") */ youtubeMaxBytes: 256 * 1024 ** 3,
  /** thumbnails.set: at most 50 MB (the smaller reading, 50,000,000 bytes, so nothing passes here that the API refuses) */ thumbnailMaxBytes: 50_000_000,
  /** YouTube Help: minimum width 640 px for videos (height for Shorts): checked on the long side */ thumbnailMinLongSide: 640,
  /** resumable upload: each PUT carries this many bytes (a multiple of 256 KiB, as the protocol asks) */ chunkBytes: 8 * 1024 ** 2,
  /** the loopback sign-in listener lives at most this long and closes after the first valid callback */ signInMs: 10 * 60_000,
  /** a Google app in "Testing" status gets a refresh token that expires after 7 days (research C1) */ testingExpiryDays: 7,
  /** the read-back (videos.list) is tried this many times, 2 s apart, before publish_unverified */ readBackTries: 3,
  /** a folder publish: the new folder's name (cleanFolderName) */ folderNameChars: 80,
  /** an answer of a publish tool (find_tools / call_tool budget of the in-editor agent) */ toolAnswerChars: 6000,
  /** the owner's text fields as sent (before the destination's own checks, so a too-long title is an ISSUE with its number, not a 400) */ metaTitleChars: 400, metaDescriptionChars: 20_000, metaTags: 200, metaTagChars: 200,
  /** a folder path as typed */ folderPathChars: 1024,
} as const;

// ---------------------------------------------------------------- the destinations' forms (data: the web, REST and MCP read them)
/**
 * One field of a destination's form. The form is rendered from these generically (W3 PublishStep.tsx); validatePublish reads the
 * same rows. Kinds are named so that no site branches on a `'text'` kind (packages/evals/src/drawnSites.test.ts watches those).
 */
export type PublishField =
  | { id: 'title'; kind: 'line'; maxChars: number; forbid?: string; required: boolean }
  | { id: 'description'; kind: 'paragraph'; maxUtf8Bytes?: number }
  | { id: 'tags'; kind: 'tags'; maxTotalChars: number }
  | { id: 'visibility'; kind: 'choice'; values: readonly PublishVisibility[]; default: PublishVisibility }
  | { id: 'publishAt'; kind: 'datetime'; onlyWhen: { field: 'visibility'; equals: 'private' } }
  | { id: 'madeForKids'; kind: 'yesno'; required: boolean }
  | { id: 'syntheticMedia'; kind: 'yesno'; required: boolean; note: string };
export type PublishFieldId = PublishField['id'];
export interface PublishThumbnailRules { types: readonly ('image/png' | 'image/jpeg')[]; maxBytes: number; minLongSide: number; ratios: readonly ('16:9' | '9:16')[] }
export interface PublishDestinationRules {
  id: PublishDestinationId;
  name: { he: string; en: string };
  /** export formats (ExportOptions.format) the destination takes; null = any finished export file */
  accepts: { formats: readonly string[] | null; maxBytes: number | null };
  fields: readonly PublishField[];
  /** absent = the destination takes no thumbnail of its own (a folder copies the PNG beside the film when one is given) */
  thumbnail: PublishThumbnailRules | null;
  /** PUBLISH_TERMS ids the card and the answer show */
  terms: readonly string[];
}
export const PUBLISH_RULES: Readonly<Record<PublishDestinationId, PublishDestinationRules>> = {
  youtube: {
    id: 'youtube', name: { he: 'YouTube', en: 'YouTube' },
    accepts: { formats: ['mp4-h264-aac', 'webm-vp9-opus'], maxBytes: PUBLISH_LIMITS.youtubeMaxBytes },
    fields: [
      { id: 'title', kind: 'line', maxChars: PUBLISH_LIMITS.youtubeTitleChars, forbid: '<>', required: true },
      { id: 'description', kind: 'paragraph', maxUtf8Bytes: PUBLISH_LIMITS.youtubeDescriptionBytes },
      { id: 'tags', kind: 'tags', maxTotalChars: PUBLISH_LIMITS.youtubeTagsChars },
      { id: 'visibility', kind: 'choice', values: PUBLISH_VISIBILITIES, default: DEFAULT_VISIBILITY },
      { id: 'publishAt', kind: 'datetime', onlyWhen: { field: 'visibility', equals: 'private' } },
      // D6 / Q2: Studio requires the answer; whether the API does is unknown (laptop check P5). It is the destination's own field.
      { id: 'madeForKids', kind: 'yesno', required: true },
      // verify "Cut first" 6: the yes/no stays, unset, with the sentence of the tool radar (no report suggests an answer in version 1)
      { id: 'syntheticMedia', kind: 'yesno', required: false, note: 'youtube.synthetic_disclosure' },
    ],
    thumbnail: { types: ['image/png', 'image/jpeg'], maxBytes: PUBLISH_LIMITS.thumbnailMaxBytes, minLongSide: PUBLISH_LIMITS.thumbnailMinLongSide, ratios: ['16:9', '9:16'] },
    terms: ['youtube.unverified_not_private', 'youtube.testing_expiry', 'youtube.quota', 'youtube.publish_at', 'youtube.thumbnail_verified', 'youtube.synthetic_disclosure', 'youtube.api_terms_unread'],
  },
  folder: {
    id: 'folder', name: { he: 'תיקייה', en: 'Folder' },
    accepts: { formats: null, maxBytes: null },
    fields: [
      // the title becomes the new folder's name (cleanFolderName) and the description file's name
      { id: 'title', kind: 'line', maxChars: PUBLISH_LIMITS.folderNameChars, required: true },
      { id: 'description', kind: 'paragraph' },
    ],
    thumbnail: null,
    terms: [],
  },
};

// ---------------------------------------------------------------- term rows (as read, with the date; nothing paraphrased as a conclusion)
/**
 * Sentences of YouTube's pages the connect card, the form and the answer show beside the destination, with link and the day read
 * (research C1, read 2026-11-26). `kind: 'summary'` marks a row that is the tool radar's own summary of a page, not a quotation;
 * `kind: 'not_read'` says plainly that a page was not read. `he` is a translation, marked as one.
 */
export interface PublishTermRow { destination: PublishDestinationId; kind: 'quote' | 'summary' | 'not_read'; quote: string; url: string; readOn: string | null; he: string; en: string }
export const PUBLISH_TERMS: Readonly<Record<string, PublishTermRow>> = {
  'youtube.unverified_not_private': { destination: 'youtube', kind: 'quote', quote: 'Videos uploaded from unverified API projects are not restricted to private viewing mode.', url: 'https://developers.google.com/youtube/v3/docs/videos/insert', readOn: '2026-11-26',
    he: '«סרטונים שהועלו מפרויקטי API שלא עברו אימות אינם מוגבלים לצפייה פרטית» (תרגום). הנראות היא מה שבחרתם בטופס.', en: 'YouTube\'s page, quoted. The visibility is what you chose in the form.' },
  'youtube.testing_expiry': { destination: 'youtube', kind: 'quote', quote: 'expiring in 7 days', url: 'https://developers.google.com/identity/protocols/oauth2', readOn: '2026-11-26',
    he: 'כל עוד האפליקציה שלכם ב־Google במצב «Testing», ההתחברות פגה אחרי 7 ימים (תרגום של כלל Google). אז מתחברים שוב.', en: 'While your Google app is in "Testing", the sign-in expires after 7 days (Google\'s rule). Then sign in again.' },
  'youtube.quota': { destination: 'youtube', kind: 'quote', quote: 'Projects that enable the YouTube Data API have a default quota allocation of 100 search.list calls, 100 videos.insert calls, and 10,000 units per day combined for all other endpoints', url: 'https://developers.google.com/youtube/v3/determine_quota_cost', readOn: '2026-11-26',
    he: 'פרויקט ב־Google מקבל כברירת מחדל 100 העלאות ביום; המכסה מתאפסת בחצות לפי שעון האוקיינוס השקט (תרגום).', en: 'A Google project gets 100 uploads a day by default; the quota resets at midnight Pacific Time.' },
  'youtube.publish_at': { destination: 'youtube', kind: 'quote', quote: 'can be set only if the privacy status of the video is private', url: 'https://developers.google.com/youtube/v3/docs/videos', readOn: '2026-11-26',
    he: 'תזמון אפשר רק לסרטון פרטי; בזמן שנקבע YouTube הופכת אותו לציבורי (תרגום). זמן שכבר עבר מפרסם מיד.', en: 'A schedule needs a private video; at that time YouTube makes it public. A time already past publishes at once.' },
  'youtube.thumbnail_verified': { destination: 'youtube', kind: 'quote', quote: 'upload your own if your account is verified', url: 'https://support.google.com/youtube/answer/72431', readOn: '2026-11-26',
    he: 'תמונה ממוזערת משלכם עולה רק בערוץ שעבר אימות טלפוני ב־YouTube (תרגום). בלי זה הסרטון עולה בלי התמונה, והתשובה אומרת זאת.', en: 'A custom thumbnail needs a channel verified by phone at YouTube. Without it the video goes up without the picture, and the answer says so.' },
  'youtube.synthetic_disclosure': { destination: 'youtube', kind: 'summary', quote: 'YouTube asks creators to disclose AI-generated or altered content that seems realistic, at upload', url: 'https://support.google.com/youtube/answer/14328491', readOn: '2026-11-26',
    he: 'YouTube מבקשת לסמן בהעלאה תוכן שנוצר או שונה בבינה מלאכותית ונראה מציאותי (סיכום של הדף, לא ציטוט). ההחלטה שלכם; העורך לא קובע מה נראה מציאותי.', en: 'YouTube asks that realistic AI-made or altered content be marked at upload (a summary of the page, not a quotation). The decision is yours; the editor does not judge what looks realistic.' },
  'youtube.api_terms_unread': { destination: 'youtube', kind: 'not_read', quote: 'The YouTube API Services Terms of Service and Developer Policies were not read for this track.', url: 'https://developers.google.com/youtube/terms/api-services-terms-of-service', readOn: null,
    he: 'תנאי השימוש של YouTube API Services לא נקראו כאן. קראו אותם בעצמכם בקישור.', en: 'The YouTube API Services terms were not read here. Read them yourself at the link.' },
};

// ---------------------------------------------------------------- the request, its facts and the check
/** The owner's (or an agent's) answers in the form. Wide caps here; the destination's own numbers are checked by validatePublish. */
export const PublishMetaSchema = z.object({
  title: z.string().max(PUBLISH_LIMITS.metaTitleChars),
  description: z.string().max(PUBLISH_LIMITS.metaDescriptionChars).optional(),
  tags: z.array(z.string().max(PUBLISH_LIMITS.metaTagChars)).max(PUBLISH_LIMITS.metaTags).optional(),
  /** absent = DEFAULT_VISIBILITY ('private'), said in the answer (D5) */
  visibility: z.enum(PUBLISH_VISIBILITIES).optional(),
  /** ISO 8601 with a zone ('Z' or ±hh:mm); only with private (YouTube's own rule) */
  publishAt: z.string().max(40).optional(),
  /** YouTube's selfDeclaredMadeForKids; required for YouTube (D6) */
  madeForKids: z.boolean().optional(),
  /** YouTube's containsSyntheticMedia; optional, never suggested by the editor in version 1 */
  syntheticMedia: z.boolean().optional(),
}).strict();
export type PublishMeta = z.infer<typeof PublishMetaSchema>;
/** POST /api/v1/projects/:id/publish (edit). The thumbnail is a finished PNG or JPEG export job of the same project (C12). */
export const PublishBodySchema = z.object({
  destination: z.enum(PUBLISH_DESTINATIONS),
  exportJobId: z.string().min(1).max(64),
  meta: PublishMetaSchema,
  thumbnail: z.object({ exportJobId: z.string().min(1).max(64) }).strict().optional(),
  idempotencyKey: z.string().min(1).max(200).optional(),
}).strict();
export type PublishBody = z.infer<typeof PublishBodySchema>;
/** POST /api/v1/projects/:id/publish/plan (observe): what a publish would send, prefilled, with its issues. POST keeps text out of URLs. */
export const PublishPlanBodySchema = z.object({
  destination: z.enum(PUBLISH_DESTINATIONS),
  exportJobId: z.string().min(1).max(64),
  meta: PublishMetaSchema.partial().optional(),
  thumbnail: z.object({ exportJobId: z.string().min(1).max(64) }).strict().optional(),
  /** the language of the prefilled credit lines (export.ts exportLicence stores Hebrew; English is rebuilt from its lines, C13) */
  lang: z.enum(['he', 'en']).optional(),
}).strict();
export type PublishPlanBody = z.infer<typeof PublishPlanBodySchema>;

/** Facts of the export file the server resolved (export.ts output; exportFile.ts exportFilePath). */
export interface PublishFileFacts { format: string; mimeType: string; bytes: number }
/** Facts of the thumbnail export (a finished png/jpeg export job's output). */
export interface PublishThumbFacts { mimeType: string; bytes: number; width: number; height: number }

export const PUBLISH_ISSUE_CODES = [
  'title_missing', 'title_too_long', 'title_forbidden_chars', 'description_too_long', 'tags_too_long',
  'publish_at_needs_private', 'publish_at_invalid', 'made_for_kids_missing',
  'format_not_accepted', 'file_too_large', 'thumbnail_type', 'thumbnail_too_large', 'thumbnail_too_small',
] as const;
export type PublishIssueCode = (typeof PUBLISH_ISSUE_CODES)[number];
/** A fact of the destination the request does not meet: the publish is not started (422 publish_invalid lists them). */
export interface PublishIssue { code: PublishIssueCode; field: PublishFieldId | 'file' | 'thumbnail'; numbers: Record<string, number>; message: string }
export const PUBLISH_WARNING_CODES = [
  /** always: the file leaves the editor; the editor cannot undo it */ 'publish_outward',
  /** the request named no visibility: private was used (D5) */ 'visibility_default_private',
  /** publishAt already passed: YouTube publishes at once */ 'publish_at_past',
  /** the thumbnail is not 16:9 or 9:16 (within 1%) */ 'thumbnail_ratio',
  /** syntheticMedia was not answered: YouTube's request is quoted (term youtube.synthetic_disclosure) */ 'synthetic_unanswered',
  /** a result: the video is up, the channel may not set custom thumbnails (403); partial success said as such */ 'thumbnail_not_set',
  /** a result: the thumbnail upload failed for another reason (status in numbers); the video is up */ 'thumbnail_failed',
] as const;
export type PublishWarningCode = (typeof PUBLISH_WARNING_CODES)[number];
export interface PublishWarning { code: PublishWarningCode; numbers?: Record<string, number>; termIds: string[]; message: string }

const PUBLISH_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const ISSUE_MESSAGES: Record<PublishIssueCode, (n: Record<string, number>) => string> = {
  title_missing: () => 'the title is empty',
  title_too_long: (n) => `the title has ${n.chars} characters; the destination takes at most ${n.max}`,
  title_forbidden_chars: () => 'the title contains < or >, which YouTube does not take in a title',
  description_too_long: (n) => `the description is ${n.bytes} bytes; YouTube takes at most ${n.max}`,
  tags_too_long: (n) => `the tags have ${n.chars} characters together; YouTube takes at most ${n.max}`,
  publish_at_needs_private: () => 'a schedule (publishAt) needs the visibility private (YouTube\'s rule)',
  publish_at_invalid: () => 'publishAt is not a date and time with a zone (for example 2026-12-24T18:00:00+02:00)',
  made_for_kids_missing: () => 'YouTube asks whether the video is made for kids, and there is no answer',
  format_not_accepted: (n) => `this export format is not one the destination takes (it takes ${n.accepted} formats)`,
  file_too_large: (n) => `the file is ${n.bytes} bytes; the destination takes at most ${n.max}`,
  thumbnail_type: () => 'the thumbnail is not a PNG or JPEG picture',
  thumbnail_too_large: (n) => `the thumbnail is ${n.bytes} bytes; YouTube takes at most ${n.max}`,
  thumbnail_too_small: (n) => `the thumbnail's long side is ${n.px} pixels; YouTube asks for at least ${n.min}`,
};
const WARNING_MESSAGES: Record<PublishWarningCode, (n: Record<string, number>) => string> = {
  publish_outward: () => 'publishing sends the file outside the editor, and the editor cannot undo it',
  visibility_default_private: () => 'no visibility was named, so the video is private',
  publish_at_past: () => 'the scheduled time has passed, so YouTube publishes at once',
  thumbnail_ratio: () => 'the thumbnail is not 16:9 or 9:16; YouTube may show it cropped',
  synthetic_unanswered: () => 'YouTube asks that realistic content made or altered with AI be marked; there is no answer',
  thumbnail_not_set: () => 'the video is up; YouTube did not take the custom thumbnail (the channel may need phone verification)',
  thumbnail_failed: (n) => `the video is up; the thumbnail upload failed (status ${n.status})`,
};
const issue = (code: PublishIssueCode, field: PublishIssue['field'], numbers: Record<string, number> = {}): PublishIssue => ({ code, field, numbers, message: ISSUE_MESSAGES[code](numbers) });
/** A warning with its English message (the Hebrew is packages/i18n/src/publish.ts `publish.warn.<code>`). */
export const publishWarning = (code: PublishWarningCode, numbers: Record<string, number> = {}, termIds: string[] = []): PublishWarning => ({ code, ...(Object.keys(numbers).length ? { numbers } : {}), termIds, message: WARNING_MESSAGES[code](numbers) });
const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;
const chars = (s: string): number => [...s].length;

/** The meta as it will be sent: trimmed title, the default visibility filled in (D5), empty tags dropped. Pure. */
export function resolvePublishMeta(meta: PublishMeta): PublishMeta & { visibility: PublishVisibility } {
  const tags = (meta.tags ?? []).map((t) => t.trim()).filter((t) => t.length > 0);
  return { ...meta, title: meta.title.trim(), visibility: meta.visibility ?? DEFAULT_VISIBILITY, ...(meta.tags ? { tags } : {}) };
}

/**
 * THE check of a publish (the form, REST, MCP and the job's `validating` stage call it): `issues` are facts of the destination
 * (the publish is not started while any remains), `warnings` are said and the publish continues. Reads PUBLISH_RULES only. Pure;
 * `nowMs` is passed in (the past-schedule warning). `file`/`thumb` null = not resolved yet (the form before an export is chosen).
 */
export function validatePublish(destination: PublishDestinationId, meta: PublishMeta, file: PublishFileFacts | null, thumb: PublishThumbFacts | null, nowMs: number): { meta: PublishMeta & { visibility: PublishVisibility }; issues: PublishIssue[]; warnings: PublishWarning[] } {
  const rules = PUBLISH_RULES[destination];
  const m = resolvePublishMeta(meta);
  const issues: PublishIssue[] = [];
  const warnings: PublishWarning[] = [publishWarning('publish_outward', {}, destination === 'youtube' ? ['youtube.unverified_not_private'] : [])];
  if (meta.visibility === undefined && rules.fields.some((f) => f.id === 'visibility')) warnings.push(publishWarning('visibility_default_private'));
  for (const f of rules.fields) {
    switch (f.kind) {
      case 'line': {
        const n = chars(m.title);
        if (f.required && n === 0) issues.push(issue('title_missing', 'title'));
        if (n > f.maxChars) issues.push(issue('title_too_long', 'title', { chars: n, max: f.maxChars }));
        if (f.forbid && [...f.forbid].some((c) => m.title.includes(c))) issues.push(issue('title_forbidden_chars', 'title'));
        break;
      }
      case 'paragraph': {
        const b = utf8Bytes(m.description ?? '');
        if (f.maxUtf8Bytes !== undefined && b > f.maxUtf8Bytes) issues.push(issue('description_too_long', 'description', { bytes: b, max: f.maxUtf8Bytes }));
        break;
      }
      case 'tags': {
        const n = (m.tags ?? []).reduce((a, t) => a + chars(t), 0);
        if (n > f.maxTotalChars) issues.push(issue('tags_too_long', 'tags', { chars: n, max: f.maxTotalChars }));
        break;
      }
      case 'choice': break; // the schema already holds the value to the list
      case 'datetime': {
        if (m.publishAt === undefined) break;
        const t = Date.parse(m.publishAt);
        if (!PUBLISH_AT_RE.test(m.publishAt) || !Number.isFinite(t)) { issues.push(issue('publish_at_invalid', 'publishAt')); break; }
        if (m.visibility !== f.onlyWhen.equals) issues.push(issue('publish_at_needs_private', 'publishAt'));
        else if (t <= nowMs) warnings.push(publishWarning('publish_at_past', {}, ['youtube.publish_at']));
        break;
      }
      case 'yesno': {
        const v = f.id === 'madeForKids' ? m.madeForKids : m.syntheticMedia;
        if (v !== undefined) break;
        if (f.id === 'madeForKids' && f.required) issues.push(issue('made_for_kids_missing', 'madeForKids'));
        if (f.id === 'syntheticMedia') warnings.push(publishWarning('synthetic_unanswered', {}, [f.note]));
        break;
      }
    }
  }
  if (file) {
    if (rules.accepts.formats && !rules.accepts.formats.includes(file.format)) issues.push(issue('format_not_accepted', 'file', { accepted: rules.accepts.formats.length }));
    if (rules.accepts.maxBytes !== null && file.bytes > rules.accepts.maxBytes) issues.push(issue('file_too_large', 'file', { bytes: file.bytes, max: rules.accepts.maxBytes }));
  }
  if (thumb && rules.thumbnail) {
    const t = rules.thumbnail;
    if (!(t.types as readonly string[]).includes(thumb.mimeType)) issues.push(issue('thumbnail_type', 'thumbnail'));
    if (thumb.bytes > t.maxBytes) issues.push(issue('thumbnail_too_large', 'thumbnail', { bytes: thumb.bytes, max: t.maxBytes }));
    const long = Math.max(thumb.width, thumb.height);
    if (long < t.minLongSide) issues.push(issue('thumbnail_too_small', 'thumbnail', { px: long, min: t.minLongSide }));
    const r = thumb.height > 0 ? thumb.width / thumb.height : 0;
    if (!t.ratios.some((x) => Math.abs(r - (x === '16:9' ? 16 / 9 : 9 / 16)) / (x === '16:9' ? 16 / 9 : 9 / 16) <= 0.01)) warnings.push(publishWarning('thumbnail_ratio'));
  }
  return { meta: m, issues, warnings };
}

/** Windows' reserved device names (a folder named so cannot be made there). */
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/**
 * The folder destination's new folder name (verify C17a): the title without path separators, control and bidi characters or the
 * characters Windows refuses (< > : " / \ | ? *), trailing dots and spaces removed, a reserved device name prefixed with '_',
 * '.' / '..' / empty → 'untitled', cut to PUBLISH_LIMITS.folderNameChars code points; then a space and the date (YYYY-MM-DD). The
 * server makes it with a non-recursive mkdir and adds ' (2)', ' (3)' … on a clash: nothing is ever overwritten. Pure.
 */
export function cleanFolderName(title: string, date: string): string {
  let s = String(title ?? '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  s = [...s].slice(0, PUBLISH_LIMITS.folderNameChars).join('').replace(/[. ]+$/g, '');
  if (s === '' || s === '.' || s === '..') s = 'untitled';
  if (RESERVED_NAMES.test(s.split('.')[0] ?? '')) s = `_${s}`;
  return `${s} ${date}`;
}

// ---------------------------------------------------------------- answers and job rows
/** The durable job's input (store.ts job row). NEVER a token, a client secret or the upload session address (a 0600 file). */
export interface PublishJobInput {
  destination: PublishDestinationId;
  exportJobId: string;
  thumbnailExportJobId?: string;
  /** resolved (resolvePublishMeta): what is sent */ meta: PublishMeta & { visibility: PublishVisibility };
  idempotencyKey?: string;
  /** the grant the job was started under */ grantId?: string;
}
export const PUBLISH_JOB_STAGES = ['validating', 'uploading', 'copying', 'thumbnail', 'verifying', 'done'] as const;
export type PublishJobStage = (typeof PUBLISH_JOB_STAGES)[number];
/**
 * The job's stage JSON. `remoteId` is written the moment the final PUT answers (verify C17d): recovery with a session file always
 * asks `Content-Range: bytes * /LEN` first, takes the id from a 200/201, and never opens a second session.
 */
export interface PublishJobProgress { stage: PublishJobStage; bytes: number; total: number | null; remoteId: string | null }
export type PublishResult =
  | { destination: 'youtube'; remoteId: string; url: string; visibility: PublishVisibility; publishAt: string | null; thumbnail: 'set' | 'not_set' | 'failed' | 'none'; warnings: PublishWarning[] }
  | { destination: 'folder'; folderName: string; files: { name: string; bytes: number; sha256: string }[]; warnings: PublishWarning[] };
/** 202 of POST …/publish. */
export interface PublishStartAnswer { jobId: string; warnings: PublishWarning[] }
/** POST …/publish/plan: the prefilled meta (title from the project name, description = owner text + the export's credit lines, private), its issues and warnings. */
export interface PublishPlan {
  destination: PublishDestinationId;
  meta: PublishMeta & { visibility: PublishVisibility };
  issues: PublishIssue[]; warnings: PublishWarning[];
  /** the form to show (PUBLISH_RULES[destination].fields) */ fields: readonly PublishField[];
  /** how a thumbnail is made: export_project {format:'png', frame} of the frame wanted (C12); null for a folder */ thumbnailHint: string | null;
  terms: string[];
  /** the destination's state now; a publish to a destination that is not ready fails destination_not_connected */ state: DestinationState['state'];
  /**
   * Present only when the plan's description was shortened to keep the answer under PUBLISH_LIMITS.toolAnswerChars: `chars` is the
   * full description's length, `shown` what this answer carries, `note` says so. The job sends what the start request carries,
   * never this cut preview.
   */
  descriptionCut?: PublishDescriptionCut;
}
export interface PublishDescriptionCut { chars: number; shown: number; note: string }
/** GET /api/v1/publish/destinations: every destination with its state (never a token or a secret). */
export interface DestinationState {
  destination: PublishDestinationId;
  /** ready; needs_client (YouTube: no Google client stored); needs_sign_in (no token, or it expired); needs_folder; not_built */
  state: 'ready' | 'needs_client' | 'needs_sign_in' | 'needs_folder' | 'not_built';
  clientSet?: boolean;
  signedInAt?: string | null;
  /** signedInAt + 7 days, an ESTIMATE from Google's Testing rule (the app may be in production): labelled in the card */ signInExpiresEstimate?: string | null;
  /** the folder destination's folder (the owner's or an agent's own choice; shown back to whoever may set it) */ folder?: string | null;
}
export interface PublishSettings { folder: string | null }
/** PUT /api/v1/publish/settings (edit; guarded mode: whoever acts as the owner, D7). null forgets the folder. */
export const PublishSettingsBodySchema = z.object({ folder: z.string().min(1).max(PUBLISH_LIMITS.folderPathChars).nullable() }).strict();
/** PUT /api/v1/publish/youtube/client (the owner's own session only): the Desktop-app OAuth client the owner made in Google Cloud. */
export const YoutubeClientBodySchema = z.object({
  clientId: z.string().min(10).max(200).regex(/^[A-Za-z0-9._-]+$/),
  clientSecret: z.string().min(8).max(200).regex(/^[\x21-\x7e]+$/),
}).strict();
export type YoutubeClientBody = z.infer<typeof YoutubeClientBodySchema>;
/** POST /api/v1/publish/youtube/sign-in (the owner's own session only): open this URL in the owner's own browser. */
export interface SignInStart { authorizeUrl: string; listensUntil: string }

// ---------------------------------------------------------------- REST errors and job failures (English; Hebrew in HE_PUBLISH)
export const PUBLISH_API = {
  notBuilt: { status: 501, code: 'publish_not_built', message: 'publishing is not built in this version yet', hint: 'Nothing was sent. Update the editor and try again.' },
  destinationUnknown: { status: 404, code: 'destination_unknown', message: 'no such destination', hint: 'GET /api/v1/publish/destinations lists them (youtube, folder).' },
  ownerRequired: { status: 403, code: 'owner_required', message: 'the Google client and the YouTube sign-in are set from the owner\'s own editor window', hint: 'Open the editor as the owner and connect YouTube in Settings › «חיבורים».' },
  guarded: { status: 403, code: 'publish_guarded', message: 'in guarded mode, publishing is done from the owner\'s own session', hint: 'Ask the owner to publish, or the owner switches the server to open mode in Settings › Access.' },
  invalid: { status: 422, code: 'publish_invalid', message: 'the publish does not meet the destination\'s own rules', hint: 'Fix the fields named in details.issues and send it again (plan_publish shows them first).' },
  notAnExport: { status: 400, code: 'not_an_export', message: 'this job is not a finished export of this project', hint: 'Export the film first (export_project) and pass that job\'s id.' },
  exportNotFinished: { status: 409, code: 'export_not_finished', message: 'the export has not finished', hint: 'Wait for the export (get_job), then publish.' },
  exportFileGone: { status: 404, code: 'export_file_gone', message: 'the exported file is no longer on this computer', hint: 'Export again, then publish the new file.' },
  notConnected: { status: 409, code: 'destination_not_connected', message: 'this destination is not connected', hint: 'The owner connects YouTube (or sets the folder) in Settings › «חיבורים».' },
  folderInvalid: { status: 400, code: 'folder_invalid', message: 'the folder is not a full path to an existing folder this computer can write to', hint: 'Type the full path of an existing folder.' },
  folderInsideData: { status: 400, code: 'folder_inside_data', message: 'the folder is inside the editor\'s own data folder', hint: 'Choose a folder outside the data folder (the editor manages that one itself).' },
  badClient: { status: 400, code: 'invalid_credentials', message: 'what was typed is not the form of a Google OAuth client', hint: 'Paste the client ID and the client secret of a "Desktop app" client exactly as Google Cloud shows them.' },
} as const;
export type PublishApiKey = keyof typeof PUBLISH_API;
export interface PublishRow<A extends unknown[]> { code: string; why: string; message: (...a: A) => string; hint: string }
const row = <A extends unknown[]>(code: string, why: string, message: (...a: A) => string, hint: string): PublishRow<A> => ({ code, why, message, hint });
/** Why a publish job fails (facts; each with its next step). An upload whose read-back failed is `publish_unverified`: the video MAY exist. */
export const PUBLISH_JOB_FAILURES = {
  exportFileGone: row('export_file_gone', 'export_file_gone', () => 'the exported file is no longer on this computer', 'Export again and publish the new file.'),
  notConnected: row('destination_not_connected', 'destination_not_connected', () => 'the destination was disconnected', 'Connect it again in Settings › «חיבורים».'),
  signedOut: row('destination_signed_out', 'destination_signed_out', () => 'the YouTube sign-in expired or was withdrawn', 'Sign in again in Settings › «חיבורים», then retry the publish.'),
  quota: row('destination_quota', 'destination_quota', () => 'the daily upload limit of this Google project is reached', 'Retry after midnight Pacific Time, or ask Google for more quota.'),
  rejected: row('destination_rejected', 'destination_rejected', (status: number, reason: string) => `YouTube refused the upload (status ${status}: ${reason})`, 'Read the reason, fix the file or the fields, and publish again.'),
  unreachable: row('destination_unreachable', 'destination_unreachable', () => 'YouTube could not be reached', 'Retry when the connection is back; the upload continues where it stopped.'),
  stalled: row('upload_stalled', 'upload_stalled', (seconds: number) => `no bytes were taken for ${seconds} seconds`, 'Retry the publish; it continues where it stopped.'),
  unverified: row('publish_unverified', 'publish_unverified', (id: string) => `the upload ended but YouTube did not show video ${id} with the title and visibility sent`, 'Look in YouTube Studio before publishing again: the video may exist.'),
  folderMissing: row('folder_missing', 'folder_missing', () => 'the destination folder is no longer there', 'Set the folder again in Settings › «חיבורים».'),
  folderNotWritable: row('folder_not_writable', 'folder_not_writable', () => 'the destination folder cannot be written to', 'Choose a folder this computer can write to.'),
  diskFull: row('folder_disk_full', 'folder_disk_full', () => 'the destination drive ran out of room', 'Free space there, then publish again.'),
  copyMismatch: row('copy_mismatch', 'copy_mismatch', (name: string) => `the copy of ${name} does not match the original`, 'Publish again; check the destination drive.'),
  canceled: row('canceled', 'canceled', () => 'the publish was stopped', 'Publish again when you want it; an upload already finished stays on YouTube.'),
} as const;
export type PublishJobFailure = keyof typeof PUBLISH_JOB_FAILURES;

/** Whether each part is built (flipped by the builders and the integrator). `validate` is the pre-pass's own, complete. */
export const PUBLISH_BUILT = { validate: true, server: true, youtube: true, folder: true, ui: true } as const;
export class PublishNotBuiltError extends Error {
  readonly code = 'publish_not_built' as const;
  constructor(readonly fn: string) { super(`${fn}: publishing is not built in this build yet`); }
}
