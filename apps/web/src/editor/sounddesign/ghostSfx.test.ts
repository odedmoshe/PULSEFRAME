/** ghostSfxUrl (verify C11): only a built-in sound that is in the shown ghost and not in the committed document maps to /api/v1/sfx/<id>/audio. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { createProject, type ProjectDocument } from '@pulseframe/core';
import { ghostSfxUrl } from './ghostSfx.ts';

const sfx = (id: string, proc: string, origin: 'generated' | 'upload' = 'generated') => ({ id, kind: 'audio', name: 'x.wav', contentHash: `sha256:${'1'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(1, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin, importedAt: '2026-12-02T00:00:00Z', importedBy: 't', procedural: { id: proc, version: 1, generator: 'g' } } });

describe('ghostSfxUrl', () => {
  const committed = createProject({ id: 'prj_g', name: 'G', width: 640, height: 360 });
  committed.assets.ast_old = sfx('ast_old', 'sfx.thud') as never;
  const ghost: ProjectDocument = structuredClone(committed);
  ghost.assets.ast_new = sfx('ast_new', 'sfx.whoosh-short') as never;
  ghost.assets.ast_music = sfx('ast_music', 'music.calm') as never;
  ghost.assets.ast_up = sfx('ast_up', 'sfx.pop', 'upload') as never;
  it('maps a ghost-only built-in sound to the sfx audio route', () => expect(ghostSfxUrl(committed, ghost, 'ast_new')).toBe('/api/v1/sfx/sfx.whoosh-short/audio'));
  it('leaves committed assets, music, uploads, unknown ids and no ghost to the caller', () => {
    expect(ghostSfxUrl(committed, ghost, 'ast_old')).toBeNull();
    expect(ghostSfxUrl(committed, ghost, 'ast_music')).toBeNull();
    expect(ghostSfxUrl(committed, ghost, 'ast_up')).toBeNull();
    expect(ghostSfxUrl(committed, ghost, 'ast_none')).toBeNull();
    expect(ghostSfxUrl(committed, null, 'ast_new')).toBeNull();
  });
});
