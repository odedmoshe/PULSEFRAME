/**
 * Relinking (wave 8 interchange; plan §4 "Relinking" without relativePath, decisions 2026-12-02). BUILDER W1 owns this file. Pure.
 *
 * Per media ref, in order: (1) hash — ref.hash equals asset.contentHash or asset.conform.originalContentHash (the first such file in
 * document order); (2) name — the case-insensitive NFC basename equals exactly ONE file's name (a heuristic: how 'name',
 * «לפי שם — לבדוק»); two or more files of that name bind nothing; (3) none. Only video, audio and image files bind (a LUT never).
 * durationOffFrames = |availableDuration − asset.duration| in project frames (nearest) when it is more than one frame. O(media × assets).
 */
import * as T from '@pulseframe/time';
import type { Asset, ProjectDocument } from '../schema.ts';
import { cleanIxName, type IxBinding, type IxMediaRef } from './contract.ts';

const key = (name: string) => cleanIxName(name).normalize('NFC').toLowerCase();

export function suggestBindings(doc: ProjectDocument, media: readonly IxMediaRef[]): IxBinding[] {
  const assets = Object.values(doc.assets).filter((a) => a.kind === 'video' || a.kind === 'audio' || a.kind === 'image');
  const rate = doc.settings.frameRate;
  const oneFrame = T.frameTime(1, rate);
  const byName = new Map<string, Asset[]>();
  for (const a of assets) { const k = key(a.name); const l = byName.get(k); if (l) l.push(a); else byName.set(k, [a]); }
  return media.map((m): IxBinding => {
    let asset: Asset | undefined, how: IxBinding['how'] = 'none';
    if (m.hash) { asset = assets.find((a) => a.contentHash === m.hash || a.conform?.originalContentHash === m.hash); if (asset) how = 'hash'; }
    if (!asset && m.name) { const l = byName.get(key(m.name)); if (l && l.length === 1) { asset = l[0]; how = 'name'; } }
    if (!asset) return { ref: m.ref, assetId: null, how: 'none' };
    const b: IxBinding = { ref: m.ref, assetId: asset.id, how };
    if (m.availableDuration && asset.kind !== 'image') {
      const diff = T.lt(m.availableDuration, asset.duration) ? T.sub(asset.duration, m.availableDuration) : T.sub(m.availableDuration, asset.duration);
      if (T.lt(oneFrame, diff)) b.durationOffFrames = T.nearestFrameIndex(diff, rate);
    }
    return b;
  });
}
