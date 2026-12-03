/**
 * Listening in place (wave 8 sounddesign, verify C11; lead pre-pass, complete and frozen). The card shows a ghost document that holds
 * the suggested sounds as assets the project does not have yet. The media pool asks for their bytes by asset id; this maps such an id
 * — not in the committed document, in the ghost shown, with a built-in `sfx.*` procedural id — to GET /api/v1/sfx/<id>/audio, the same
 * bytes adding the sound stores (makeSfx renders them with the same graph). Every other id gets null (the caller's own URL).
 */
import type { ProjectDocument } from '@pulseframe/core';

const SFX_ID = /^sfx\.[a-z0-9-]{1,40}$/;
export function ghostSfxUrl(committed: ProjectDocument | null, ghost: ProjectDocument | null | undefined, assetId: string): string | null {
  if (!ghost || (committed && Object.hasOwn(committed.assets, assetId)) || !Object.hasOwn(ghost.assets, assetId)) return null;
  const a = ghost.assets[assetId]!;
  const id = a.provenance.procedural?.id ?? '';
  return a.kind === 'audio' && a.provenance.origin === 'generated' && SFX_ID.test(id) ? `/api/v1/sfx/${encodeURIComponent(id)}/audio` : null;
}
