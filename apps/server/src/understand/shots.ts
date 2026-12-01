/**
 * Shots of «מה יש בקליפ», measured WITHOUT a model (wave 8 understand, W2; decision 3, verify C3). analysis.ts detectScenes unchanged
 * (ffmpeg scene score, hard cuts only: a heuristic), on the editing proxy when it is ready and maps frames 1:1, with the proxy's OWN
 * probed `format.start_time` as the origin (the proxy is re-muxed without -copyts, so its clock is not the original's; frames map 1:1
 * and the picture's delay against the file start is kept, so the cut frames come out on the original's clock); else on the stored
 * original with timeOriginSeconds(asset), as the analyze route does. Under `heavy`, one file at a time; a 429 `busy` is retried.
 * The caller commits every measured file of a pass in ONE commit of N attach_analysis ops (C7), re-checking first that no scenes
 * record appeared meanwhile (a hand-edited one is never overwritten).
 */
import * as T from '@pulseframe/time';
import { SHOTS_METHOD, SHOTS_THRESHOLD, timeOriginSeconds, type Asset } from '@pulseframe/core';
import { detectScenes, heavy } from '../analysis.ts';
import { ffprobe } from '../ingest.ts';
import { ApiError, type Store } from '../store.ts';
import { frameSource } from '../tracking.ts';
import type { UnderstandDeps } from './contract.ts';

/** method text when the original had to be measured (no 1:1 proxy): the analyze route's own words */
export const SHOTS_METHOD_ORIGINAL = 'ffmpeg scene score (hard cuts only; dissolves are not detected)';
const BUSY_RETRY_MS = 1000;

export interface MeasuredShots { assetId: string; times: T.RationalTime[]; method: string; params: { threshold: number }; source: 'proxy' | 'original' }

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason ?? new Error('aborted'));
  const t = setTimeout(() => { signal.removeEventListener('abort', on); resolve(); }, ms);
  const on = () => { clearTimeout(t); reject(signal.reason ?? new Error('aborted')); };
  signal.addEventListener('abort', on, { once: true });
});

/** The probed start of a file in seconds (0 when it states none). */
export async function fileStartSeconds(file: string): Promise<number> {
  const p = await ffprobe(file);
  const s = Number(p?.format?.start_time);
  return Number.isFinite(s) ? s : 0;
}

/** Measure one video's cuts (times on the asset's own clock, as attach_analysis stores them). */
export async function measureShots(store: Store, derivatives: UnderstandDeps['derivatives'], asset: Asset, signal: AbortSignal): Promise<MeasuredShots> {
  if (!asset.video) throw new ApiError(422, 'no_video', 'this asset has no moving picture to analyse');
  const src = frameSource(store, derivatives, asset, 'proxy');
  const origin = src.kind === 'proxy' ? await fileStartSeconds(src.file) : timeOriginSeconds(asset);
  for (;;) {
    if (signal.aborted) throw signal.reason ?? new Error('aborted');
    try {
      const times = await heavy(() => detectScenes(src.file, SHOTS_THRESHOLD, asset.video!.frameRate, origin));
      return { assetId: asset.id, times, method: src.kind === 'proxy' ? SHOTS_METHOD : SHOTS_METHOD_ORIGINAL, params: { threshold: SHOTS_THRESHOLD }, source: src.kind };
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) { await sleep(BUSY_RETRY_MS, signal); continue; }
      throw e;
    }
  }
}

/** The attach_analysis op of one measured file. */
export const shotsOp = (m: MeasuredShots, createdAt: string) => ({ op: 'attach_analysis', args: { assetId: m.assetId, kind: 'scenes', method: m.method, params: m.params, createdAt, times: m.times } });
