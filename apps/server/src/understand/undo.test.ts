/**
 * A background analysis result (the automatic «מה יש בקליפ» run, actor server:understand) and the owner's history.
 * Facts pinned here: what Ctrl+Z, redo, rebase (baseRevision) and «ביטול הכול» do when such a commit lands after the owner's
 * or an agent's edit. Store-level, no media: the analysis is the same registered op the job commits (attach_analysis).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { UNDERSTAND_ACTOR, type OpCall } from '@pulseframe/core';
import { ApiError, Store } from '../store.ts';

const dirs: string[] = [];
const open = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-und-undo-')); dirs.push(d); return new Store(d); };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof ApiError ? `${e.status} ${e.code}` : `non-api:${e}`; } return 'ok'; };
const R = { num: 30, den: 1 };
const prov = { origin: 'fixture' as const, importedAt: '2026-12-01T00:00:00Z', importedBy: 'user:local' };
const video = (c: string) => ({ kind: 'video' as const, name: `${c}.mp4`, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, provenance: prov });
const importOp = (c: string): OpCall => ({ op: 'import_asset', args: { asset: video(c) } });
/** What the automatic job commits after measuring a file (job.ts shotsOp: attach_analysis kind scenes). */
const shots = (assetId: string): OpCall => ({ op: 'attach_analysis', args: { assetId, kind: 'scenes', method: 'test', params: {}, createdAt: '2026-12-01T00:00:00Z', times: [T.rt(3, 1), T.rt(7, 1)] } });
/** How the automatic job commits it (understand/job.ts: actor server:understand, kind 'background'). */
const analyse = (s: Store, pid: string, assetId: string) => s.commit({ projectId: pid, actor: UNDERSTAND_ACTOR, label: 'Find scene cuts', allowInternal: true, kind: 'background', ops: [shots(assetId)] });

function world() {
  const s = open();
  const pid = s.createProject({ name: 'p' }).doc.id;
  const imp = s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, kind: 'background', ops: [importOp('a')] });
  return { s, pid, assetId: imp.results[0]!.output!.assetId as string };
}
const withoutAnalyses = (s: Store, pid: string) => { const d = structuredClone(s.getProject(pid).doc); delete (d as { analyses?: unknown }).analyses; return JSON.stringify(d); };

describe('a background analysis commit and the owner\'s undo', () => {
  it('owner edit → analysis lands → Ctrl+Z restores the owner\'s edit exactly (the analysis stays); redo is exact', () => {
    const { s, pid, assetId } = world();
    const before = withoutAnalyses(s, pid);
    const clip = s.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'add_clip', args: { assetId, start: T.ZERO, duration: T.rt(5, 1) } }] });
    const after = withoutAnalyses(s, pid);
    analyse(s, pid, assetId);
    const u = s.undo(pid, 'user:local', 'undo');
    expect(u.undoes).toBe(clip.transactionId);
    expect(withoutAnalyses(s, pid)).toBe(before);
    expect(s.getProject(pid).doc.analyses[assetId]?.scenes?.cuts.length).toBe(2);
    s.undo(pid, 'user:local', 'redo');
    expect(withoutAnalyses(s, pid)).toBe(after);
    expect(s.replay(pid).doc).toEqual(s.getProject(pid).doc);
  });

  it('the owner\'s own import, then the analysis of that file: Ctrl+Z of the import is not refused by the analysis', () => {
    const s = open();
    const pid = s.createProject({ name: 'p' }).doc.id;
    const before = s.getProject(pid).doc;
    const imp = s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, label: 'Import a.mp4', ops: [importOp('a')] }); // POST …/assets (kind edit)
    const assetId = imp.results[0]!.output!.assetId as string;
    analyse(s, pid, assetId);
    const analysed = s.getProject(pid).doc;
    expect(code(() => s.undo(pid, 'user:local', 'undo'))).toBe('ok');
    expect(s.getProject(pid).doc).toEqual(before);
    // the redo restores what that undo took away: the file and its measured record, exactly
    expect(code(() => s.undo(pid, 'user:local', 'redo'))).toBe('ok');
    expect(s.getProject(pid).doc).toEqual(analysed);
    expect(s.replay(pid).doc).toEqual(s.getProject(pid).doc);
  });

  it('the same file\'s record shared with an owner\'s edit (beats by hand), then the automatic scene cuts land: Ctrl+Z restores the owner\'s part exactly and keeps the cuts; redo exact', () => {
    const { s, pid, assetId } = world();
    const before = s.getProject(pid).doc;
    s.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'edit_analysis', args: { assetId, kind: 'beats', replace: [T.rt(1, 1), T.rt(2, 1)] } }] });
    analyse(s, pid, assetId);
    const both = s.getProject(pid).doc;
    expect(code(() => s.undo(pid, 'user:local', 'undo'))).toBe('ok');
    const undone = s.getProject(pid).doc;
    expect(undone.analyses[assetId]?.beats).toBeUndefined();
    expect(undone.analyses[assetId]?.scenes).toEqual(both.analyses[assetId]!.scenes);
    expect({ ...undone, analyses: {} }).toEqual({ ...before, analyses: {} });
    expect(code(() => s.undo(pid, 'user:local', 'redo'))).toBe('ok');
    expect(s.getProject(pid).doc).toEqual(both);
    expect(s.replay(pid).doc).toEqual(s.getProject(pid).doc);
  });

  it('nothing of the analysis is in the owner\'s undo stack: after undoing the owner\'s only edit, Ctrl+Z answers nothing_to_undo', () => {
    const { s, pid, assetId } = world();
    s.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'rename_project', args: { name: 'q' } }] });
    analyse(s, pid, assetId);
    s.undo(pid, 'user:local', 'undo');
    expect(code(() => s.undo(pid, 'user:local', 'undo'))).toBe('409 nothing_to_undo');
    expect(s.getProject(pid).doc.analyses[assetId]).toBeDefined();
  });

  it('an agent edit with the baseRevision from before the analysis is not refused because of it (semantic rebase)', () => {
    const { s, pid, assetId } = world();
    const base = s.getProject(pid).revision;
    analyse(s, pid, assetId);
    const r = s.commit({ projectId: pid, actor: 'agent:helper', baseRevision: base, ops: [{ op: 'add_clip', args: { assetId, start: T.ZERO, duration: T.rt(5, 1) } }] });
    expect(r).toMatchObject({ committed: true, rebasedFrom: base });
    // an edit OF that record (it did change after the agent looked) keeps the existing honest conflict
    expect(code(() => s.commit({ projectId: pid, actor: 'agent:helper', baseRevision: base, ops: [{ op: 'edit_analysis', args: { assetId, kind: 'scenes', add: [T.rt(5, 1)] } }] }))).toBe('409 conflict');
  });

  it('a hand-corrected analysis is not carried away: Ctrl+Z of the import stays an honest undo_conflict', () => {
    const s = open();
    const pid = s.createProject({ name: 'p' }).doc.id;
    const imp = s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [importOp('a')] });
    const assetId = imp.results[0]!.output!.assetId as string;
    analyse(s, pid, assetId);
    s.commit({ projectId: pid, actor: 'agent:helper', ops: [{ op: 'edit_analysis', args: { assetId, kind: 'scenes', add: [T.rt(5, 1)] } }] });
    expect(code(() => s.undo(pid, 'user:local', 'undo'))).toBe('409 undo_conflict');
  });

  it('«ביטול הכול» of an agent that imported a file the automatic run then measured: back to the start, the analysis with it', () => {
    const s = open();
    const pid = s.createProject({ name: 'p' }).doc.id;
    const start = s.getProject(pid);
    const imp = s.commit({ projectId: pid, actor: 'agent:run_x', allowInternal: true, ops: [importOp('a')] });
    const assetId = imp.results[0]!.output!.assetId as string;
    s.commit({ projectId: pid, actor: 'agent:run_x', ops: [{ op: 'add_clip', args: { assetId, start: T.ZERO, duration: T.rt(5, 1) } }] });
    analyse(s, pid, assetId);
    const r = s.undoActor(pid, 'agent:run_x', start.revision, { byActor: 'user:local' });
    expect(r.conflicts).toEqual([]);
    expect(s.getProject(pid).doc).toEqual(start.doc);
  });

  it('«ביטול הכול» over a record the automatic run wrote to afterwards: the run\'s part goes, the scene cuts stay', () => {
    const { s, pid, assetId } = world();
    const start = s.getProject(pid);
    s.commit({ projectId: pid, actor: 'agent:run_y', ops: [{ op: 'edit_analysis', args: { assetId, kind: 'beats', replace: [T.rt(1, 1)] } }] });
    analyse(s, pid, assetId);
    const cuts = s.getProject(pid).doc.analyses[assetId]!.scenes;
    const r = s.undoActor(pid, 'agent:run_y', start.revision, { byActor: 'user:local' });
    expect(r.conflicts).toEqual([]);
    const d = s.getProject(pid).doc;
    expect(d.analyses[assetId]).toEqual({ assetId, scenes: cuts });
    expect(s.replay(pid).doc).toEqual(d);
  });

  it('the owner removes the analysis on purpose: by its transaction id, exactly', () => {
    const { s, pid, assetId } = world();
    const a = analyse(s, pid, assetId);
    s.undo(pid, 'user:local', 'undo', a.transactionId!, undefined, true);
    expect(s.getProject(pid).doc.analyses[assetId]).toBeUndefined();
  });
});

describe('a strict commit (expectedRevision, the command bar) planned before a background commit landed', () => {
  const text = (n: number): OpCall => ({ op: 'add_text', args: { text: `t${n}`, start: T.frameTime(n * 30, R), duration: T.rt(1, 1) } });
  it('an edit the analysis does not touch lands exactly as planned; Ctrl+Z and redo stay exact', () => {
    const { s, pid, assetId } = world();
    const planned = s.getProject(pid).revision;
    const before = withoutAnalyses(s, pid);
    analyse(s, pid, assetId);
    const r = s.commit({ projectId: pid, actor: 'user:local', ops: [text(1)], expectedRevision: planned, idempotencyKey: 'k1' });
    expect(r.committed).toBe(true);
    expect(r.revision).toBe(planned + 2);
    const after = s.getProject(pid).doc;
    expect(after.analyses[assetId]?.scenes?.cuts.length).toBe(2);
    expect(code(() => s.undo(pid, 'user:local', 'undo'))).toBe('ok');
    expect(withoutAnalyses(s, pid)).toBe(before);
    expect(code(() => s.undo(pid, 'user:local', 'redo'))).toBe('ok');
    expect(s.getProject(pid).doc).toEqual(after);
    expect(s.replay(pid).doc).toEqual(s.getProject(pid).doc);
    // a resend with the same key is replayed, not applied twice
    expect(s.commit({ projectId: pid, actor: 'user:local', ops: [text(1)], expectedRevision: planned, idempotencyKey: 'k1' }).replayed).toBe(true);
  });
  it('a background import of another file in between does not refuse an unrelated strict edit', () => {
    const { s, pid } = world();
    const planned = s.getProject(pid).revision;
    s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, kind: 'background', ops: [importOp('b')] });
    expect(code(() => s.commit({ projectId: pid, actor: 'user:local', ops: [text(2)], expectedRevision: planned }))).toBe('ok');
  });
  it('an edit of the record the analysis wrote stays stale', () => {
    const { s, pid, assetId } = world();
    const planned = s.getProject(pid).revision;
    analyse(s, pid, assetId);
    expect(code(() => s.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'edit_analysis', args: { assetId, kind: 'beats', replace: [T.rt(1, 1)] } }], expectedRevision: planned }))).toBe('409 stale_revision');
  });
  it('an edit that needs what the background commit added (planned without it) stays stale', () => {
    const { s, pid } = world();
    const planned = s.getProject(pid).revision;
    const b = s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, kind: 'background', ops: [importOp('b')] });
    const bId = b.results[0]!.output!.assetId as string;
    expect(code(() => s.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'add_clip', args: { assetId: bId, start: T.ZERO, duration: T.rt(2, 1) } }], expectedRevision: planned }))).toBe('409 stale_revision');
  });
  it('any non-background commit in between stays stale, as before', () => {
    const { s, pid, assetId } = world();
    const planned = s.getProject(pid).revision;
    analyse(s, pid, assetId);
    s.commit({ projectId: pid, actor: 'agent:x', ops: [text(3)] });
    expect(code(() => s.commit({ projectId: pid, actor: 'user:local', ops: [text(4)], expectedRevision: planned }))).toBe('409 stale_revision');
    expect(code(() => s.commit({ projectId: pid, actor: 'user:local', ops: [text(4)], expectedRevision: planned + 5 }))).toBe('409 stale_revision');
  });
});
