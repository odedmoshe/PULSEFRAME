/**
 * «לטלפון ב־QR» chosen in the export sheet (owner's report of 2026-12-03): Editor.sendToPhoneWhenDone and Editor.onJobEvent open the
 * pickup dialog by themselves when that export is ready.
 */
import { describe, expect, it } from 'vitest';
import { Editor } from '../store.ts';

// a LABELLED minimal stand-in for the editor instance: only what the two methods touch
const standIn = (actor: string, pickupFor: string | null = null) => {
  const opened: string[] = [];
  const self = { state: { actor, pickupFor, fastExport: false }, set() {}, myExports: new Set<string>(), phoneExports: new Set<string>(), imports: { onJobEvent() {} }, openPickup(id: string) { opened.push(id); } };
  const mark = (id: string) => (Editor.prototype.sendToPhoneWhenDone as (this: unknown, id: string) => void).call(self, id);
  const event = (id: string, status: string) => (Editor.prototype.onJobEvent as (this: unknown, j: unknown) => void).call(self, { id, type: 'export', status, stage: null, output: null, error: null });
  return { self, opened, mark, event };
};

describe('an export started with «לטלפון ב־QR»', () => {
  it('opens the pickup dialog when its file is ready, once; progress events and other exports open nothing', () => {
    const e = standIn('user:local');
    e.mark('job_a');
    e.event('job_a', 'running');
    e.event('job_b', 'succeeded');
    expect(e.opened).toEqual([]);
    e.event('job_a', 'succeeded');
    e.event('job_a', 'succeeded');
    expect(e.opened).toEqual(['job_a']);
  });
  it('a failed or canceled export opens nothing, also when a later event says succeeded', () => {
    const e = standIn('user:local');
    e.mark('job_a'); e.mark('job_b');
    e.event('job_a', 'failed'); e.event('job_b', 'canceled');
    e.event('job_a', 'succeeded');
    expect(e.opened).toEqual([]);
  });
  it('with several formats the dialog opens for the first file only (the others keep their own button)', () => {
    const e = standIn('user:local');
    e.mark('job_a'); e.mark('job_b');
    e.event('job_a', 'succeeded');
    e.self.state.pickupFor = 'job_a';
    e.event('job_b', 'succeeded');
    expect(e.opened).toEqual(['job_a']);
  });
  it('a session that is not the owner\'s marks nothing', () => {
    const e = standIn('agent:a1');
    e.mark('job_a');
    e.event('job_a', 'succeeded');
    expect(e.opened).toEqual([]);
  });
});
