/**
 * Places a described span (or a whole file) on the timeline through placementOps: ONE editor.commit = one undo. The same steps as
 * «הכנס במקום הסמן» / «הוסף בסוף» of the footage search rows (search/FootageResults.tsx), kept here so the notes rows do not need
 * that component's state. Returns a problem sentence, or null when it was placed (or there was nothing to place).
 */
import * as T from '@pulseframe/time';
import { placeRangeArgs, type SourceRange } from '@pulseframe/core';
import { addedClipDuration, addAssetArgs } from '../placement.ts';
import { placementLabel, placementOps } from '../placement.range.ts';
import { commitWords } from '../pearls/pearls.commit.ts';
import type { useEditorState } from '../store.ts';

type Ctx = ReturnType<typeof useEditorState>;

export async function placeSpan(ctx: Ctx, assetId: string, span: { start: T.RationalTime; end: T.RationalTime } | null, mode: 'add' | 'insert', fallback: string): Promise<string | null> {
  const { editor, state } = ctx;
  const rawDoc = state.rawDoc, doc = state.doc;
  const asset = rawDoc && Object.hasOwn(rawDoc.assets, assetId) ? rawDoc.assets[assetId] : undefined;
  if (!rawDoc || !doc || !asset) return null;
  try {
    const rate = editor.rate;
    const range: SourceRange = { id: 'understand-span', assetId: asset.id, kind: 'pearl', span, label: '', createdBy: 'user:local' };
    const a = placeRangeArgs(rawDoc, range, rate);
    const tracks = doc.sequences[doc.mainSequenceId]!.tracks;
    const live = (id: string | null, kind: 'video' | 'audio') => (id && tracks.some((t) => t.id === id && t.kind === kind && !t.locked) ? id : undefined);
    const playhead = T.frameTime(editor.frame, rate);
    const where = addAssetArgs(doc, asset.id, { appendPoint: editor.appendPoint(), playhead, videoTarget: editor.target('video'), audioTarget: editor.target('audio') });
    const picture = !!asset.video || asset.kind === 'image';
    const trackId = mode === 'add' ? (where.trackId as string | undefined) : live(editor.target(picture ? 'video' : 'audio'), picture ? 'video' : 'audio');
    const audioTrackId = mode === 'add' ? (where.audioTrackId as string | undefined) : picture && asset.audio ? live(editor.target('audio'), 'audio') : undefined;
    const ops = placementOps({
      mode, assetId: asset.id, at: mode === 'add' ? (where.start as T.RationalTime) : playhead,
      range: 'sourceIn' in a ? { sourceIn: a.sourceIn, duration: a.duration } : null, ...('sourceIn' in a ? {} : { wholeDuration: addedClipDuration(asset, rate) }),
      ...(trackId ? { trackId } : {}), ...(audioTrackId ? { audioTrackId } : {}),
    });
    if (!ops.length) return null;
    const c = await commitWords(editor, ops, placementLabel(mode), fallback);
    return c.ok ? null : c.message;
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}
