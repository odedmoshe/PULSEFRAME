/**
 * Relinking (wave 8 interchange; plan §4 "Relinking" without relativePath, decisions 2026-12-02). BUILDER W1 owns this file.
 * Signature lead-frozen; throws InterchangeNotBuilt until built.
 *
 * What W1 builds: per media ref, in order: (1) hash — ref.hash equals asset.contentHash or asset.conform.originalContentHash;
 * (2) name — case-insensitive NFC basename equal to exactly ONE asset's name (a heuristic: how 'name', «לפי שם — לבדוק»); (3) none.
 * Only video, audio and image assets bind. durationOffFrames when availableDuration differs from asset.duration by more than one
 * project frame. O(media × assets). Pure.
 */
import type { ProjectDocument } from '../schema.ts';
import { InterchangeNotBuilt, type IxBinding, type IxMediaRef } from './contract.ts';

export function suggestBindings(doc: ProjectDocument, media: readonly IxMediaRef[]): IxBinding[] { void doc; void media; throw new InterchangeNotBuilt('suggestBindings'); }
