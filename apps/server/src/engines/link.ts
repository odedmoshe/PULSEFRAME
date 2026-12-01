/**
 * The last step of «ייבוא מקישור» through yt-dlp (wave 8 engines, round 1; contract.ts EngineLinkImporter; decisions «engines» pre-pass
 * (1): a source record, no engine record). W1's runner calls the importer after yt-dlp finished and its output was checked, inside the
 * engine.run job; index.ts makes it with createLinkImporter and passes it to the runner.
 *
 * - The file goes through the import queue (sources track contract: ImportJobInput.source) with `provenance.source`: provider 'link',
 *   itemId = the first 32 hex of sha256(the address without its fragment), link.via 'downloader', link.tool { yt-dlp, version },
 *   link.extractor and link.siteLicence from the info JSON yt-dlp wrote (the site's own field, quoted, never interpreted), licence id
 *   'unknown' (flags from the one licence table: unconfirmed and not shareable), flags.siteTerms on YouTube.
 * - YouTube's terms (core YTDLP_TERMS) are quoted once in the result as warning engine_site_terms; engine_link_unchecked always (yt-dlp
 *   makes its own requests). The import continues: nothing here refuses by policy.
 * - then.place: add_clip as the submitter (the credential's own governance, read again now), a video with its sound (withLinkedAudio).
 *   A refused place leaves the import in the library and says why (placeRefusal).
 * The record of a YouTube import names the SOURCE_TERMS row 'youtube.download' (core sourcesContract.ts), so the asset and the export
 * show the quoted line with its link and date; the warning engine_site_terms quotes it once in the result too.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_WARNINGS, YTDLP_TERMS, type Asset, type EngineWarning, type OpCall, type SourceRecord } from '@pulseframe/core';
import type { Governance, Principal } from '../governance.ts';
import type { ImportQueue } from '../importContracts.ts';
import { flagsFor } from '../sources/service.ts';
import { principalOf } from '../sources/job.ts';
import { ApiError, type Store } from '../store.ts';
import type { EngineLinkImporter } from './contract.ts';

export interface LinkImporterDeps {
  store: Store; gov: Governance; imports: ImportQueue;
  /** the credential that started the job, when this process still has it (else it is read again from the job's grant) */
  principalFor?: (jobId: string) => Principal | undefined;
}
type Warn = { why: EngineWarning; message: string };

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
/** True for youtube.com, its subdomains and youtu.be. */
export const isYouTubeHost = (host: string) => host === YTDLP_TERMS.host || host.endsWith(`.${YTDLP_TERMS.host}`) || host === 'youtu.be';
/** The quoted terms line of a YouTube import (warning engine_site_terms). */
export const youTubeTermsWarning = (): Warn => ({ why: ENGINE_WARNINGS.siteTerms.why, message: `${ENGINE_WARNINGS.siteTerms.message(YTDLP_TERMS.host)}: "${YTDLP_TERMS.quote}" (${YTDLP_TERMS.url}, read ${YTDLP_TERMS.readOn})` });

/** The source record of a downloaded file (pure; the importer adds nothing else). */
export function linkSourceRecord(a: { url: string; info: Record<string, unknown> | null; sha256: string; bytes: number; toolVersion: string; fetchedAt: string; name?: string; hasPicture: boolean }): SourceRecord {
  const u = new URL(a.url);
  u.hash = '';
  const host = u.hostname.toLowerCase();
  const info = a.info ?? {};
  const page = str(info.webpage_url, 500) ?? u.href.slice(0, 500);
  const extractor = str(info.extractor_key, 64) ?? str(info.extractor, 64);
  const siteLicence = str(info.license, 200);
  return {
    provider: 'link', itemId: createHash('sha256').update(u.href).digest('hex').slice(0, 32), kind: a.hasPicture ? 'video' : 'sound',
    title: (a.name ?? str(info.title, 200) ?? host).slice(0, 200),
    ...(str(info.uploader, 200) ?? str(info.channel, 200) ? { author: (str(info.uploader, 200) ?? str(info.channel, 200))! } : {}),
    pageUrl: page, fetchedAt: a.fetchedAt, sha256: a.sha256, byteSize: a.bytes,
    licence: { id: 'unknown', name: siteLicence ?? '', from: siteLicence ? 'item' : 'none' },
    flags: { ...flagsFor('unknown'), ...(isYouTubeHost(host) ? { siteTerms: true as const } : {}) },
    ...(isYouTubeHost(host) ? { terms: [YTDLP_TERMS.termId] } : {}),
    link: { via: 'downloader', host: host.slice(0, 253), tool: { name: 'yt-dlp', version: a.toolVersion.slice(0, 40) }, ...(extractor ? { extractor } : {}), ...(siteLicence ? { siteLicence } : {}) },
  };
}

const sha256File = (file: string) => new Promise<string>((resolve, reject) => {
  const h = createHash('sha256');
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

/** The importer the runner calls (contract.ts EngineLinkImporter). */
export function createLinkImporter(deps: LinkImporterDeps): EngineLinkImporter {
  const { store, gov, imports } = deps;
  return async (a) => {
    const sha256 = await sha256File(a.file);
    const ext = path.extname(a.file).slice(1).toLowerCase();
    const info = a.info ?? {};
    const hasPicture = typeof info.vcodec === 'string' ? info.vcodec !== 'none' : !['m4a', 'mp3', 'opus', 'ogg', 'wav', 'flac', 'aac'].includes(ext);
    const record = linkSourceRecord({ url: a.url, info: a.info, sha256, bytes: a.bytes, toolVersion: a.toolVersion, fetchedAt: new Date().toISOString(), ...(a.name ? { name: a.name } : {}), hasPicture });
    const base = (a.name ?? str(info.title, 200) ?? record.link!.host).replace(/[\\/]/g, '-').slice(0, 200);
    const fileName = ext && !base.toLowerCase().endsWith(`.${ext}`) ? `${base}.${ext}` : base;
    const job = await imports.receive({
      projectId: a.projectId, actor: a.actor, body: fs.createReadStream(a.file), name: fileName, via: 'browser', declaredBytes: a.bytes,
      maxBytes: Number.POSITIVE_INFINITY, commitKind: 'background', source: { record, expect: { sha256 }, fetchJobId: a.jobId },
    });
    const done = await imports.wait(job.id);
    if (done.status !== 'succeeded') {
      const e = (done.error ?? {}) as { code?: string; message?: string; hint?: string };
      throw new ApiError(422, e.code ?? 'import_failed', `the downloaded file could not be added to the project: ${e.message ?? done.status}`, { importJobId: job.id }, e.hint ?? 'Import the link again.');
    }
    const assetId = (done.output as { assetId: string }).assetId;
    const warnings: Warn[] = [{ why: ENGINE_WARNINGS.linkUnchecked.why, message: ENGINE_WARNINGS.linkUnchecked.message() }];
    if (isYouTubeHost(record.link!.host)) warnings.push(youTubeTermsWarning());
    const result: Awaited<ReturnType<EngineLinkImporter>> & { placed?: Record<string, unknown>; placeRefusal?: { code: string; message: string; hint?: string } } = { assetId, warnings };
    if (a.then && 'place' in a.then) {
      const asset = store.getProject(a.projectId).doc.assets[assetId] as Asset | undefined;
      const pl = a.then.place;
      const op: OpCall = { op: 'add_clip', args: { assetId, start: pl.start, ...(pl.trackId ? { trackId: pl.trackId } : {}), ...(a.then.sequenceId ? { sequenceId: a.then.sequenceId } : {}), withLinkedAudio: !!(asset?.video && asset.audio) } };
      try {
        let grantId: string | undefined;
        try { grantId = (store.getJob(a.jobId).input as { grantId?: string } | null)?.grantId; } catch { /* no row: the actor alone */ }
        const principal = deps.principalFor?.(a.jobId) ?? principalOf(gov, a.actor, grantId);
        const r = gov.commitAs(principal, { projectId: a.projectId, ops: [op], label: `Place ${fileName.slice(0, 60)}` }) as { results?: { output?: Record<string, unknown> }[] };
        if (r.results?.[0]?.output) result.placed = r.results[0].output;
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        result.placeRefusal = { code: e.code, message: `the file was imported and not placed: ${e.message}`, ...(e.hint ? { hint: e.hint } : {}) };
      }
    }
    return result;
  };
}
/** The name the brief and the contract use: the importer is made with its dependencies (index.ts: createLinkImporter({ store, gov, imports })). */
export const importLinkResult = createLinkImporter;
