/**
 * The marker card opens for a chosen marker only (lead decision G2, audit follow-up 2026-12-03): it covered the first clip of
 * the top lane whenever the playhead rested on a marker. Chosen = a click on its flag, keyboard focus on it, next/previous
 * marker, or adding it; Escape or any other selection closes it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, type ProjectDocument } from '@pulseframe/core';
import { COMMANDS } from './commands.ts';

const R = { num: 30, den: 1 };
function fake(frames: number[]) {
  let doc: ProjectDocument = createProject({ id: 'prj_m', name: 'M', width: 640, height: 360, frameRate: R });
  doc = applyTransaction(doc, frames.map((n) => ({ op: 'add_marker', args: { time: T.frameTime(n, R) } })), { idSeed: 'm_', actor: 'test' }).doc;
  const st = { markerSel: null as string | null, selection: [] as string[], cutPending: [], paletteOpen: false };
  const e = {
    frame: 0, rate: R,
    get doc() { return doc; },
    get playhead() { return T.frameTime(this.frame, R); },
    get selected() { return undefined; },
    recordingSwitches: false,
    getState: () => st,
    seek(n: number) { this.frame = n; },
    selectMarker(id: string | null) { st.markerSel = id; },
    async commit(ops: { op: string; args: Record<string, unknown> }[]) { doc = applyTransaction(doc, ops as never, { idSeed: `c${Math.random()}_`, actor: 'test' }).doc; return { revision: 1 }; },
    clearCut() {}, select() {},
  };
  const idAt = (n: number) => Object.values(doc.markers ?? {}).find((m) => T.frameIndexAt(m.time, R) === n)!.id;
  return { e, st, idAt };
}
const cmd = (id: string) => COMMANDS.find((c) => c.id === id)!;

describe('marker card: opens for a chosen marker, not for the playhead resting on one', () => {
  it('next / previous marker go to it and choose it', () => {
    const { e, st, idAt } = fake([60, 150]);
    void cmd('marker.next').run(e as never);
    expect(e.frame).toBe(60);
    expect(st.markerSel).toBe(idAt(60));
    void cmd('marker.next').run(e as never);
    expect(st.markerSel).toBe(idAt(150));
    void cmd('marker.prev').run(e as never);
    expect(st.markerSel).toBe(idAt(60));
  });
  it('M adds a marker at the playhead and chooses it, so it can be named at once', async () => {
    const { e, st, idAt } = fake([]);
    e.frame = 45;
    await cmd('marker.add').run(e as never);
    expect(st.markerSel).toBe(idAt(45));
  });
  it('Escape closes the card first (before anything else it would clear)', () => {
    const { e, st } = fake([60]);
    st.markerSel = 'x';
    expect(cmd('edit.deselect').enabled!(e as never)).toBe(true);
    void cmd('edit.deselect').run(e as never);
    expect(st.markerSel).toBeNull();
  });
  it('the timeline shows the card of the chosen marker, never by the playhead frame (Timeline.tsx MarkerSlot)', () => {
    const src = readFileSync(new URL('./Timeline.tsx', import.meta.url), 'utf8');
    const slot = src.slice(src.indexOf('function MarkerSlot'), src.indexOf('// ---------- playhead'));
    expect(slot).toMatch(/markerSel/);
    expect(slot).not.toMatch(/editor\.frame/);
  });
  it('any other selection closes the card (store.ts select, selectCut, pickCaption)', () => {
    const src = readFileSync(new URL('./store.ts', import.meta.url), 'utf8');
    for (const fn of ['  select(id', '  selectCut(', '  pickCaption(']) {
      const body = src.slice(src.indexOf(fn), src.indexOf('\n  }', src.indexOf(fn)));
      expect(body, fn).toMatch(/markerSel/);
    }
  });
});
