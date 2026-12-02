/**
 * «הדמות בתמונה» in the Mask tab of a picture or video clip (wave 8 behind; behind-plan.md §3.6, shapes only). The shape kind, what it
 * follows (a motion track of THIS file; none on a still: C7), the soft edge in pixels of a 1080 frame (stored as a fraction of the frame
 * height, at most 0.01), «ציירו מחדש» (the drawing mode with no titles), «הסירו את הדמות», the lost-frame count of a tracked shape,
 * the effects it does not follow, the crop note (C1), the honesty line and the moves line (C5). A multicam segment says why it cannot
 * be marked. Every change is one set_clip_subject through editor.commit. No choke, no cut-out, no matte (cut from version 1).
 */
import { useState } from 'react';
import { findClip, type MediaClip, type SubjectInput } from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import { behindStrings } from './behind.strings.ts';
import { BEHIND_TESTIDS as ID } from './behind.testids.ts';
import { featherFromPx, featherToPx, followFrame, rebaseSubject, subjectLostFrames, targetOf, tracksOfFile } from './behind.logic.ts';
import './behind.css';

export function SubjectSection({ clip }: { clip: MediaClip }) {
  const { editor, state } = useEditorState();
  const S = behindStrings(state.lang);
  const doc = state.doc;
  const [msg, setMsg] = useState<string | null>(null);
  if (!doc) return null;
  const found = findClip(doc, clip.id);
  const live = found?.clip.type === 'media' ? found.clip : clip;
  const locked = !!found?.track.locked;
  const s = live.subject;
  const asset = doc.assets[live.assetId];
  const tracks = tracksOfFile(doc, live);
  const still = !asset?.video;
  const fps = asset?.video ? asset.video.frameRate.num / asset.video.frameRate.den : 30;

  const send = async (subject: SubjectInput | null, label: string) => {
    setMsg(null);
    const r = await editor.commit([{ op: 'set_clip_subject', args: { clipId: live.id, subject } }], label);
    if (!r) setMsg(editor.getState().error);
  };
  const draw = (shape: 'ellipse' | 'rect' | 'polygon') => editor.openSubjectPicker(live.id, shape, []);

  if (live.multicam) return <div className="fields" data-testid={ID.subjectSection}><p className="muted pf-help" role="note">{S.multicamNo}</p></div>;

  const changeShape = (shape: 'ellipse' | 'rect' | 'polygon') => {
    if (!s || shape === s.shape) return;
    if (shape === 'polygon') { draw('polygon'); return; } // a polygon is drawn: an ellipse or a rectangle has no honest few-point outline
    void send({ source: 'shape', shape, x: s.x, y: s.y, width: s.width, height: s.height, motionTrackId: s.motionTrackId, feather: s.feather }, 'Subject shape');
  };
  const changeFollow = (id: string) => {
    if (!s) return;
    const newId = id === 'fixed' ? null : id;
    if (newId === s.motionTrackId) return;
    const at = targetOf(editor.layerAt(live.id));
    const track = (tid: string | null) => (tid !== null && Object.hasOwn(doc.motionTracks ?? {}, tid) ? doc.motionTracks[tid] : undefined);
    const frame = at?.sourceFrame;
    const oldF = s.motionTrackId !== null && frame !== undefined ? followFrame(track(s.motionTrackId), frame, fps) : null;
    const newF = newId !== null && frame !== undefined ? followFrame(track(newId), frame, fps) : null;
    // without a shown frame the stored numbers cannot be kept in place: they are kept as they are (the picture is not drawn at the playhead)
    const next: SubjectInput = frame === undefined ? { source: 'shape', shape: s.shape, ...(s.shape === 'polygon' ? { points: s.points } : { x: s.x, y: s.y, width: s.width, height: s.height }), motionTrackId: newId, feather: s.feather } : rebaseSubject(s, oldF, newF, newId);
    void send(next, 'Subject follows');
  };
  const commitFeather = (raw: string) => {
    if (!s) return;
    const f = featherFromPx(Number(raw));
    if (Number.isFinite(f) && f !== s.feather) void send({ source: 'shape', shape: s.shape, ...(s.shape === 'polygon' ? { points: s.points } : { x: s.x, y: s.y, width: s.width, height: s.height }), motionTrackId: s.motionTrackId, feather: f }, 'Subject soft edges');
  };

  const lost = s && s.motionTrackId !== null ? subjectLostFrames(doc, live) : 0;
  return (
    <div className="fields" data-testid={ID.subjectSection} data-has-subject={s ? 'true' : 'false'}>
      {!s && <p className="muted pf-help">{S.pickerDrag}</p>}
      {s && (
        <>
          <label>{S.shape}
            <select value={s.shape} disabled={locked} data-testid={ID.subjectShape} data-shape={s.shape} onChange={(e) => changeShape(e.target.value as 'ellipse' | 'rect' | 'polygon')}>
              <option value="ellipse">{S.ellipse}</option>
              <option value="rect">{S.rect}</option>
              <option value="polygon">{S.polygon}</option>
            </select>
          </label>
          {still ? <p className="muted pf-help" role="note">{S.stillNoFollow}</p> : (
            <label>{S.follow}
              <select value={s.motionTrackId ?? 'fixed'} disabled={locked} data-testid={ID.subjectFollow} onChange={(e) => changeFollow(e.target.value)}>
                <option value="fixed">{S.followNone}</option>
                {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                {s.motionTrackId !== null && !tracks.some((t) => t.id === s.motionTrackId) && <option value={s.motionTrackId}>{s.motionTrackId}</option>}
              </select>
            </label>
          )}
          <label key={`feather:${s.feather}`}>{S.feather} <bdi className="val">{S.featherPx(String(featherToPx(s.feather)))}</bdi>
            <input type="range" min={0} max={10.8} step={0.1} defaultValue={featherToPx(s.feather)} disabled={locked} data-testid={ID.subjectFeather}
              onPointerUp={(e) => commitFeather(e.currentTarget.value)} onKeyUp={(e) => commitFeather(e.currentTarget.value)} />
          </label>
          {s.motionTrackId !== null && lost > 0 && <p className="bh-state" role="status" data-testid={ID.subjectLost} data-frames={lost}>{S.lostFrames(lost)}. {S.lostNote}</p>}
          <p className="muted pf-help" data-testid={ID.notFollowed}>{S.notFollowed}</p>
          {live.mask && <p className="muted pf-help" data-testid={`${ID.state}`} data-state="crop" role="note">{S.cropNote}</p>}
          <p className="bh-honesty" data-testid={ID.honesty}>{S.edges}</p>
          <p className="bh-honesty" data-testid={ID.moves}>{S.moves}</p>
        </>
      )}
      <div className="row">
        <button type="button" className="ghost" disabled={locked} data-testid={ID.subjectRedraw} onClick={() => draw(s?.shape ?? 'polygon')}>{s ? S.redraw : S.mark}</button>
        {s && <button type="button" className="ghost danger" disabled={locked} data-testid={ID.subjectRemove} onClick={() => void send(null, 'Remove the subject')}>{S.remove}</button>}
      </div>
      {msg && <p className="bh-error" role="alert">{msg}</p>}
    </div>
  );
}
