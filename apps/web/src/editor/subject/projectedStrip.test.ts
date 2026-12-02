/** C11a (wave 8 subject): Timeline hands the key strip the PROJECTED clip in a format view, and KeyStrip stays not interactive there. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectVariant, SUBJECT_OPS_BUILT } from '@pulseframe/core';
import { project, tx, clipOf, f } from '@pulseframe/core/gradeCurves.testFixture.ts';

const here = import.meta.dirname;
const read = (rel: string) => fs.readFileSync(path.join(here, rel), 'utf8');
describe('the key strip in a format view', () => {
  it('Timeline mounts the projected strip (not KeyStrip with the master clip) and KeyStrip is not interactive in a format', () => {
    const timeline = read('../Timeline.tsx');
    expect(timeline).toContain('<ProjectedKeyStrip clip={c}');
    expect(timeline).not.toMatch(/<KeyStrip\b/);
    expect(read('../KeyStrip.tsx')).toMatch(/interactive = selected && editable && !inFormat/);
    expect(read('ProjectedKeyStrip.tsx')).toContain('editor.viewDoc');
  });
  it.runIf(SUBJECT_OPS_BUILT)('the projected clip carries the format\'s keys where it has them and the master\'s elsewhere', () => {
    const p = project();
    let r = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    const tall = r.results[0]!.output!.variantId as string;
    const k = (frame: number, value: number) => ({ time: f(frame), value, easing: 'linear' as const });
    r = tx(r.doc, [{ op: 'replace_clip_keyframes', args: { clipId: p.picture, property: 'scale', keys: [k(0, 1), k(60, 1.2)] } }, { op: 'set_variant_keyframes', args: { variantId: tall, clipId: p.picture, keys: { x: [k(0, -0.2), k(90, 0.2)] } } }]);
    const shown = clipOf(projectVariant(r.doc, tall), p.picture) as { keyframes?: Record<string, { value: number }[]> };
    expect(shown.keyframes!.x!.map((x) => x.value)).toEqual([-0.2, 0.2]);
    expect(shown.keyframes!.scale!.map((x) => x.value)).toEqual([1, 1.2]);
    expect((clipOf(r.doc, p.picture) as { keyframes?: Record<string, unknown> }).keyframes!.x).toBeUndefined();
  });
});
