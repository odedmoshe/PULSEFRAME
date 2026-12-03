/**
 * C4 at the replace_clip_media call site (wave 8 subject integration): the warning format_keys_kept that the REAL op returns becomes the
 * editor's notice, in both languages; a replacement without format keys shows nothing.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, type ProjectDocument } from '@pulseframe/core';
import { f, project, tx } from '@pulseframe/core/gradeCurves.testFixture.ts';
import { keptKeysNotice } from './formatKeys.ts';
import { subjectT } from './subject.strings.ts';

function replaced(withKeys: boolean) {
  const p = project();
  const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'b'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.rt(0, 1), image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' } };
  const r = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }, { op: 'import_asset', args: { asset: still } }], true);
  let d: ProjectDocument = r.doc;
  const variantId = r.results[0]!.output!.variantId as string, other = r.results[1]!.output!.assetId as string;
  if (withKeys) d = tx(d, [{ op: 'set_variant_keyframes', args: { variantId, clipId: p.picture, keys: { x: [{ time: f(0), value: 0.1, easing: 'linear' }] } } }]).doc;
  return applyTransaction(d, [{ op: 'replace_clip_media', args: { clipId: p.picture, assetId: other, linked: 'detach' } }], { idSeed: 'kk_', actor: 'test' }).results;
}

describe('replace_clip_media: the format_keys_kept warning reaches the editor', () => {
  it('a clip with format keys: the notice says the keys were kept (he and en)', () => {
    const results = replaced(true);
    expect(keptKeysNotice(results, subjectT('en'))).toEqual({ kind: 'info', title: subjectT('en')('subject.warn.format_keys_kept') });
    const he = keptKeysNotice(results, subjectT('he'))!;
    expect(he.title).toMatch(/[א-ת]/);
    expect(he.title).not.toBe('subject.warn.format_keys_kept');
  });
  it('a clip without format keys: no notice', () => {
    expect(keptKeysNotice(replaced(false), subjectT('en'))).toBeNull();
  });
});
