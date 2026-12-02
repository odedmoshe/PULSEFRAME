/**
 * «הקלטה» — the public op place_recording (wave 8 `capture`; plan §3.2 with verify C8). The REGISTRATION (name, version, args,
 * description) is lead-built and frozen; the body is BUILDER W1's. Until W1 builds it the body refuses with the typed not-built refusal
 * (CAPTURE_REFUSALS.notBuilt) and changes nothing.
 *
 * What W1 builds (one transaction = one undo; precedent apply_take, takeOps.ts: each step through getOp(...).apply, its own refusal
 * passed on with details.step and details.stepOp):
 *  - checks first: a role given twice → duplicateRole; screen/camera on a non-video asset or voice on a non-audio asset → roleMismatch
 *    (an unknown asset → add_clip's own not_found); layoutId without exactly one screen and one camera → layoutNeedsPair;
 *  - lanes: add_track video for a screen take; add_track video for a camera take, made AFTER the screen lane so newTrack puts it
 *    directly above (ops.ts newTrack: above every picture track, below adjustment/titles); add_track audio for a voice take; a screen
 *    or camera take whose asset has sound gets its own audio lane (computerSound / cameraSound) through add_clip's audioTrackId. Lane
 *    names: args.laneNames (the editor passes them in its interface language), else CAPTURE_LANE_NAMES.he;
 *  - add_clip per take with explicit trackId (and audioTrackId when the asset has sound), start/sourceIn/duration as given;
 *  - apply_layout(layoutId, [screenClip, cameraClip]) when given (cells bottom-up by track index: cell 1 = screen, cell 2 = window);
 *  - output: PlaceRecordingOutput. Assets stay on undo (as with every import). The new lanes sit ABOVE the existing film and cover it
 *    (intended; the toast says so, C8).
 * Undo: the store's ordinary entity diffs (tracks, trackOrder, clips).
 */
import { defineOp, getOp, OpError, type OpContext } from './ops.ts';
import type { ProjectDocument } from './schema.ts';
import { CAPTURE_LANE_NAMES, CAPTURE_OP, captureRefusal, PlaceRecordingArgsSchema, type CaptureLane, type CaptureRole, type PlaceRecordingOutput } from './captureContract.ts';

/** True once W1 has built the body (the fuzz generator, the web and the proof read it). */
export const CAPTURE_OPS_BUILT: boolean = true;

const ROLE_ORDER: readonly CaptureRole[] = ['screen', 'camera', 'voice'];

defineOp({
  name: CAPTURE_OP,
  version: 1,
  description: 'Place the takes of one recording session (screen, camera, voice; recorded in the editor\'s page) on new lanes in one undoable step: each take at its frame-aligned start with its exact sourceIn, the camera lane directly above the screen lane, and with layoutId the camera as a picture-in-picture window (apply_layout). The new lanes sit above the existing film.',
  args: PlaceRecordingArgsSchema,
  apply(d, a, ctx) {
    // checks first, in the header's order; nothing is changed before they pass
    const seen = new Set<CaptureRole>();
    for (const t of a.takes) {
      if (seen.has(t.role)) throw captureRefusal('duplicateRole', { role: t.role }, t.role);
      seen.add(t.role);
    }
    for (const t of a.takes) {
      const asset = Object.hasOwn(d.assets, t.assetId) ? d.assets[t.assetId] : undefined;
      if (!asset) continue; // add_clip refuses an unknown file in its own words (not_found, with details.step)
      const fits = t.role === 'voice' ? asset.kind === 'audio' && !!asset.audio : asset.kind === 'video' && !!asset.video;
      if (!fits) throw captureRefusal('roleMismatch', { assetId: t.assetId, role: t.role, assetKind: asset.kind }, t.assetId, t.role);
    }
    if (a.layoutId !== undefined && !(seen.has('screen') && seen.has('camera'))) throw captureRefusal('layoutNeedsPair', { layoutId: a.layoutId, roles: [...seen] });

    const names = { ...CAPTURE_LANE_NAMES.he, ...Object.fromEntries(Object.entries(a.laneNames ?? {}).filter(([, v]) => v !== undefined)) } as Record<CaptureLane, string>;
    const seq = a.sequenceId !== undefined ? { sequenceId: a.sequenceId } : {};
    const takes = ROLE_ORDER.map((role) => a.takes.find((t) => t.role === role)).filter((t) => t !== undefined);
    const hasSound = (assetId: string) => !!(Object.hasOwn(d.assets, assetId) && d.assets[assetId]!.audio);
    const affected = new Set<string>();
    let step = 0;
    const run = (op: string, args: Record<string, unknown>): Record<string, unknown> => {
      const i = step++;
      const def = getOp(op)!;
      const parsed = def.args.safeParse(args);
      if (!parsed.success) throw new OpError('invalid_args', `place_recording step ${i} (${op}): ${parsed.error.issues.map((x) => `${x.path.join('.') || op}: ${x.message}`).join('; ').slice(0, 400)}`, { step: i, stepOp: op });
      let r;
      try { r = def.apply(d as ProjectDocument, parsed.data, ctx as OpContext); } catch (e) {
        if (e instanceof OpError) throw new OpError(e.code, e.message, { ...e.details, step: i, stepOp: op }, e.hint);
        throw e;
      }
      for (const id of r.affectedIds) affected.add(id);
      return r.output ?? {};
    };
    const out: PlaceRecordingOutput = { trackIds: {}, clipIds: {} };
    const lane = (key: CaptureLane, kind: 'video' | 'audio') => { out.trackIds[key] = run('add_track', { ...seq, kind, name: names[key] }).trackId as string; };
    // picture lanes: screen first, then the camera, so newTrack puts the camera directly above the screen
    for (const t of takes) if (t.role !== 'voice') lane(t.role, 'video');
    // sound lanes: the voice, then each picture take's own sound
    for (const t of takes) {
      if (t.role === 'voice') lane('voice', 'audio');
    }
    for (const t of takes) {
      if (t.role === 'screen' && hasSound(t.assetId)) lane('computerSound', 'audio');
      if (t.role === 'camera' && hasSound(t.assetId)) lane('cameraSound', 'audio');
    }
    for (const t of takes) {
      const soundLane = t.role === 'screen' ? out.trackIds.computerSound : t.role === 'camera' ? out.trackIds.cameraSound : undefined;
      const r = run('add_clip', {
        ...seq, assetId: t.assetId, trackId: out.trackIds[t.role]!, start: t.start,
        ...(t.sourceIn !== undefined ? { sourceIn: t.sourceIn } : {}), ...(t.duration !== undefined ? { duration: t.duration } : {}),
        ...(soundLane !== undefined ? { audioTrackId: soundLane } : {}),
      });
      out.clipIds[t.role] = r.clipId as string;
    }
    if (a.layoutId !== undefined) run('apply_layout', { layoutId: a.layoutId, clipIds: [out.clipIds.screen!, out.clipIds.camera!] });
    const roles = takes.map((t) => t.role).join(', ');
    return { affectedIds: [...affected], summary: `Placed the recording (${roles}) on ${Object.keys(out.trackIds).length} new lane(s)${a.layoutId ? `, ${a.layoutId}` : ''}`.slice(0, 200), output: { ...out } };
  },
});
