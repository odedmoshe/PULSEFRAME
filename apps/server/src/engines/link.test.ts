/**
 * The last step of a video-site link import (engines/link.ts) through the REAL import queue (sources branch, use_source_item): the
 * file enters with provenance.source (provider link, link.via downloader, link.tool yt-dlp + version, the extractor and the site's
 * licence field from the info JSON), no engine record and no upload record; YouTube's terms are quoted (engine_site_terms) and
 * engine_link_unchecked is always said; then.place puts the video on the timeline WITH its linked sound as the submitter. Labelled:
 * no yt-dlp ran; the "downloaded" file is a 1-second synthetic clip made by ffmpeg here and deleted, the info JSON is hand-written,
 * `derivatives` is a counting fake and the free space is injected.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SOURCE_TERMS, SourceRecordSchema, validateProject, YTDLP_TERMS } from '@pulseframe/core';
import { Governance } from '../governance.ts';
import { createImportQueue } from '../importQueue.ts';
import { FifoComputeLane } from '../lane.ts';
import { Store } from '../store.ts';
import { createLinkImporter, linkSourceRecord } from './link.ts';

let root = '', clip = '';
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-engine-link-'));
  clip = path.join(root, 'media.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
}, 60_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const INFO = { title: 'טיול בגליל', uploader: 'Some Channel', webpage_url: 'https://www.youtube.com/watch?v=abc123', extractor_key: 'Youtube', license: 'Creative Commons Attribution license (reuse allowed)', vcodec: 'avc1' };

describe('link import (engines/link.ts)', () => {
  it('the source record: link via downloader with the tool, extractor and the site\'s licence field quoted; licence unconfirmed; site terms flagged on YouTube; valid by the schema', () => {
    const r = linkSourceRecord({ url: 'https://www.youtube.com/watch?v=abc123#t=5', info: INFO, sha256: 'a'.repeat(64), bytes: 10, toolVersion: '2026.11.23', fetchedAt: '2026-12-01T00:00:00.000Z', hasPicture: true });
    expect(SourceRecordSchema.safeParse(r).success).toBe(true);
    expect(r).toMatchObject({ provider: 'link', kind: 'video', title: 'טיול בגליל', author: 'Some Channel', pageUrl: 'https://www.youtube.com/watch?v=abc123', licence: { id: 'unknown', name: INFO.license, from: 'item' },
      flags: { licenceUnconfirmed: true, notShareable: true, siteTerms: true }, link: { via: 'downloader', host: 'www.youtube.com', tool: { name: 'yt-dlp', version: '2026.11.23' }, extractor: 'Youtube', siteLicence: INFO.license } });
    expect(r.itemId).toMatch(/^[0-9a-f]{32}$/);
    // another video of the same site is another item (the query is part of the address)
    expect(linkSourceRecord({ url: 'https://www.youtube.com/watch?v=zzz', info: null, sha256: 'a'.repeat(64), bytes: 1, toolVersion: 'x', fetchedAt: 'x', hasPicture: true }).itemId).not.toBe(r.itemId);
    const plain = linkSourceRecord({ url: 'https://vimeo.com/1', info: null, sha256: 'a'.repeat(64), bytes: 1, toolVersion: 'x', fetchedAt: 'x', hasPicture: false });
    expect(plain.flags.siteTerms).toBeUndefined();
    expect(plain.terms).toBeUndefined();
    // the YouTube record names the SOURCE_TERMS row (the asset and the export show it); the row is YTDLP_TERMS word for word
    expect(r.terms).toEqual(['youtube.download']);
    expect(SOURCE_TERMS['youtube.download']).toMatchObject({ quote: YTDLP_TERMS.quote, url: YTDLP_TERMS.url, readOn: YTDLP_TERMS.readOn });
    expect(SOURCE_TERMS['youtube.download']!.he).toContain('(תרגום)');
    expect(plain).toMatchObject({ kind: 'sound', licence: { id: 'unknown', name: '', from: 'none' }, title: 'vimeo.com' });
  });
  it('through the real import queue: one asset with the source record and no engine record; the terms quoted; then.place puts the video with its linked sound as the submitter', async () => {
    const dir = fs.mkdtempSync(path.join(root, 'w-'));
    const store = new Store(dir);
    try {
      const gov = new Governance(store);
      const imports = createImportQueue({ store, lane: new FifoComputeLane(), maxUploadBytes: 1024 ** 3, reserveBytes: 0, homeZone: 'UTC', derivatives: { ensure: () => [] } /* labelled fake */, freeBytes: () => 100 * 1024 ** 3 /* labelled */ });
      const pid = store.createProject({ name: 'p', width: 160, height: 90 }).doc.id;
      const job = store.createJob(pid, 'engine.run', 'user:local', { engine: 'yt-dlp' });
      const importer = createLinkImporter({ store, gov, imports });
      const out = await importer({ projectId: pid, actor: 'user:local', jobId: job.id, file: clip, bytes: fs.statSync(clip).size, info: INFO, url: 'https://www.youtube.com/watch?v=abc123', toolVersion: '2026.11.23', then: { place: { start: { value: '0', timescale: 1 } } } }) as Awaited<ReturnType<typeof importer>> & { placed?: Record<string, unknown>; placeRefusal?: unknown };
      expect(out.warnings.map((w) => w.why)).toEqual(['engine_link_unchecked', 'engine_site_terms']);
      expect(out.warnings[1]!.message).toContain('https://www.youtube.com/t/terms');
      expect(out.placeRefusal).toBeUndefined();
      const doc = store.getProject(pid).doc;
      const a = doc.assets[out.assetId]!;
      expect(a.provenance.engine).toBeUndefined();
      expect(a.provenance.upload).toBeUndefined();
      expect(a.provenance.source).toMatchObject({ provider: 'link', link: { via: 'downloader', tool: { name: 'yt-dlp', version: '2026.11.23' }, extractor: 'Youtube' } });
      const clips = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips.map((c) => ({ kind: t.kind, c })));
      expect(clips.map((x) => x.kind).sort()).toEqual(['audio', 'video']);
      const [v, s] = [clips.find((x) => x.kind === 'video')!.c, clips.find((x) => x.kind === 'audio')!.c] as { linkGroupId?: string | null }[];
      expect(!!v!.linkGroupId && v!.linkGroupId === s!.linkGroupId).toBe(true);
      expect(out.placed?.clipId).toBeTruthy();
      expect(validateProject(doc)).toEqual([]);
      await imports.stop();
    } finally { store.close(); }
  }, 60_000);
});
