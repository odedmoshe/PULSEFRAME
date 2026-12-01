/**
 * «פרסום» core contract (publishContract.ts): validatePublish — THE check the form, REST and MCP share — on the cases of the plan's
 * proof check 15 (sources-plan.md §5) and the destination's own numbers (research C1); cleanFolderName (verify C17a); the tables.
 */
import { describe, expect, it } from 'vitest';
import { cleanFolderName, PUBLISH_API, PUBLISH_DESTINATIONS, PUBLISH_JOB_FAILURES, PUBLISH_RULES, PUBLISH_TERMS, PUBLISH_WARNING_CODES, PublishBodySchema, resolvePublishMeta, validatePublish, type PublishMeta } from './publishContract.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const MP4 = { format: 'mp4-h264-aac', mimeType: 'video/mp4', bytes: 1_000_000 };
const ok: PublishMeta = { title: 'A walk by the sea', description: 'Filmed on Sunday.', tags: ['sea', 'walk'], visibility: 'unlisted', madeForKids: false, syntheticMedia: false };
const codes = (m: PublishMeta, file = MP4, thumb: Parameters<typeof validatePublish>[3] = null) => validatePublish('youtube', m, file, thumb, NOW).issues.map((i) => i.code);

describe('validatePublish (YouTube)', () => {
  it('a valid request has no issues; the outward warning is always there', () => {
    const r = validatePublish('youtube', ok, MP4, null, NOW);
    expect(r.issues).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual(['publish_outward']);
  });
  it('the plan\'s cases: a 101-character title, a 5001-byte Hebrew description, publishAt with public', () => {
    expect(codes({ ...ok, title: 'א'.repeat(101) })).toEqual(['title_too_long']);
    expect(validatePublish('youtube', { ...ok, title: 'א'.repeat(101) }, MP4, null, NOW).issues[0]!.numbers).toEqual({ chars: 101, max: 100 });
    expect(codes({ ...ok, title: 'א'.repeat(100) })).toEqual([]);
    const he = 'ש'.repeat(2500) + 'a'; // 2 bytes each + 1 = 5001 bytes, 2501 characters
    expect(codes({ ...ok, description: he })).toEqual(['description_too_long']);
    expect(codes({ ...ok, description: 'ש'.repeat(2500) })).toEqual([]);
    expect(codes({ ...ok, visibility: 'public', publishAt: '2026-12-24T18:00:00+02:00' })).toEqual(['publish_at_needs_private']);
  });
  it('the other facts: empty title (after trimming), < or >, tags over 500 characters, a time without a zone, no made-for-kids answer', () => {
    expect(codes({ ...ok, title: '   ' })).toEqual(['title_missing']);
    expect(codes({ ...ok, title: 'a <b>' })).toEqual(['title_forbidden_chars']);
    expect(codes({ ...ok, tags: ['x'.repeat(250), 'y'.repeat(251)] })).toEqual(['tags_too_long']);
    expect(codes({ ...ok, tags: ['x'.repeat(250), 'y'.repeat(250)] })).toEqual([]);
    expect(codes({ ...ok, visibility: 'private', publishAt: '2026-12-24T18:00' })).toEqual(['publish_at_invalid']);
    const { madeForKids: _m, ...noKids } = ok;
    expect(codes(noKids)).toEqual(['made_for_kids_missing']);
  });
  it('warnings, never refusals: no visibility → private and said; a past schedule; syntheticMedia unanswered', () => {
    const { visibility: _v, syntheticMedia: _s, ...bare } = ok;
    const r = validatePublish('youtube', { ...bare, publishAt: '2026-11-30T10:00:00Z' }, MP4, null, NOW);
    expect(r.meta.visibility).toBe('private');
    expect(r.issues).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual(['publish_outward', 'visibility_default_private', 'publish_at_past', 'synthetic_unanswered']);
    expect(r.warnings.find((w) => w.code === 'synthetic_unanswered')!.termIds).toEqual(['youtube.synthetic_disclosure']);
  });
  it('the file and the thumbnail: format, bytes, picture type, the long side, the ratio (a warning)', () => {
    expect(codes(ok, { format: 'gif', mimeType: 'image/gif', bytes: 10 })).toEqual(['format_not_accepted']);
    expect(codes(ok, { ...MP4, bytes: 257 * 1024 ** 3 })).toEqual(['file_too_large']);
    expect(codes(ok, MP4, { mimeType: 'image/gif', bytes: 10, width: 1920, height: 1080 })).toEqual(['thumbnail_type']);
    expect(codes(ok, MP4, { mimeType: 'image/png', bytes: 50_000_001, width: 1920, height: 1080 })).toEqual(['thumbnail_too_large']);
    expect(codes(ok, MP4, { mimeType: 'image/png', bytes: 10, width: 480, height: 270 })).toEqual(['thumbnail_too_small']);
    expect(codes(ok, MP4, { mimeType: 'image/png', bytes: 10, width: 1080, height: 1920 })).toEqual([]);
    expect(validatePublish('youtube', ok, MP4, { mimeType: 'image/png', bytes: 10, width: 1000, height: 1000 }, NOW).warnings.map((w) => w.code)).toContain('thumbnail_ratio');
  });
});

describe('validatePublish (folder) and the tables', () => {
  it('a folder takes any export file and needs only a title; no visibility warning', () => {
    const r = validatePublish('folder', { title: 'Holiday' }, { format: 'gif', mimeType: 'image/gif', bytes: 5 }, null, NOW);
    expect(r.issues).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual(['publish_outward']);
    expect(validatePublish('folder', { title: '' }, null, null, NOW).issues.map((i) => i.code)).toEqual(['title_missing']);
  });
  it('resolvePublishMeta trims the title, drops empty tags and fills the private default', () => {
    expect(resolvePublishMeta({ title: '  x ', tags: [' a ', '', '  '] })).toEqual({ title: 'x', tags: ['a'], visibility: 'private' });
  });
  it('cleanFolderName (C17a): separators, Windows characters, reserved names, trailing dots, dot names, the cut', () => {
    expect(cleanFolderName('Trip / to: "Eilat"?', '2026-12-01')).toBe('Trip to Eilat 2026-12-01');
    expect(cleanFolderName('..', '2026-12-01')).toBe('untitled 2026-12-01');
    expect(cleanFolderName('CON', '2026-12-01')).toBe('_CON 2026-12-01');
    expect(cleanFolderName('lpt1.txt', '2026-12-01')).toBe('_lpt1.txt 2026-12-01');
    expect(cleanFolderName('end...  ', '2026-12-01')).toBe('end 2026-12-01');
    expect(cleanFolderName('a‮b\u0007c', '2026-12-01')).toBe('abc 2026-12-01');
    expect([...cleanFolderName('ש'.repeat(200), 'D')].length).toBe(82);
  });
  it('every destination has rules; every term a field or a destination names exists; rows have next steps', () => {
    expect(Object.keys(PUBLISH_RULES).sort()).toEqual([...PUBLISH_DESTINATIONS].sort());
    for (const r of Object.values(PUBLISH_RULES)) for (const t of r.terms) expect(PUBLISH_TERMS[t], t).toBeDefined();
    for (const row of Object.values(PUBLISH_TERMS)) { if (row.kind !== 'not_read') expect(row.readOn).toBe('2026-11-26'); expect(row.url).toMatch(/^https:\/\//); }
    for (const r of [...Object.values(PUBLISH_API), ...Object.values(PUBLISH_JOB_FAILURES)]) expect(r.hint.length).toBeGreaterThan(10);
    expect(PUBLISH_WARNING_CODES).toContain('publish_outward');
  });
  it('the publish body is strict: a raw upload address or a token cannot ride along', () => {
    expect(PublishBodySchema.safeParse({ destination: 'youtube', exportJobId: 'job_1', meta: ok }).success).toBe(true);
    expect(PublishBodySchema.safeParse({ destination: 'youtube', exportJobId: 'job_1', meta: ok, sessionUrl: 'https://x' }).success).toBe(false);
    expect(PublishBodySchema.safeParse({ destination: 'youtube', exportJobId: 'job_1', meta: { ...ok, accessToken: 'x' } }).success).toBe(false);
  });
});
