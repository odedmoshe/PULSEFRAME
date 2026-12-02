/**
 * The editor tab after the server restarts (journey audit 2026-12-02; since the srvwin audit round 2 the server keeps sessions
 * across a restart, so the tab normally continues, and a refusal is asked again with backoff before it counts). Before, browser
 * sessions lived in the server's memory, so after a restart every request of an open tab was refused (401) for ever: the top bar said «לא מחובר · השינויים ממתינים», an export in
 * progress stood at 0 % with its spinner turning, and nothing said what to do. Now, when the event stream drops, the editor asks
 * the server who it is: a refusal (401) means this tab's session is gone, which the error bar says with the next step, and the
 * stream is closed; a server that does not answer (it is down) leaves the tab offline, waiting, as before.
 * The server's answers are stand-ins (labelled); the Editor is real.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import { api, ApiFailure } from '../api.ts';

// ---- labelled stand-ins (test only) ----
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal('window', globalThis);
const { Editor } = await import('./store.ts');
// ---- end of stand-ins ----

afterEach(() => { vi.restoreAllMocks(); });
const setup = () => {
  const ed = new Editor();
  ed.sessionProbeWaitsMs = [0, 0, 0]; // no real waits between the asks (the sequence is what is tested)
  ed.reopenWaitsMs = [5, 10, 20];
  const doc = createProject({ id: 'prj_sl', name: 'SL', width: 640, height: 360 });
  ed.set({ doc, rawDoc: doc, revision: 1 });
  let closed = 0;
  (ed as unknown as { es: { close(): void } }).es = { close: () => { closed++; } };
  return { ed, closed: () => closed };
};

describe('the event stream drops', () => {
  it('the server refuses this tab (401) four times in a row: the session is lost, the error bar says so with the next step, the stream is closed', async () => {
    const { ed, closed } = setup();
    const asked = vi.spyOn(api, 'session').mockRejectedValue(new ApiFailure(401, 'unauthenticated', 'authentication required'));
    await ed.streamLost();
    expect(asked).toHaveBeenCalledTimes(4); // once, then again after each of the three waits
    expect(ed.getState().sessionLost).toBe(true);
    expect(ed.getState().save).toBe('save.offline');
    expect(ed.getState().error).toBe((dictionaries.he as Record<string, string>)['session.lost']);
    expect(ed.getState().error).toMatch(/פתחו שוב/);
    expect(closed()).toBe(1);
  });
  it('the server does not answer (it is down): offline and waiting, no error, the stream keeps trying', async () => {
    const { ed, closed } = setup();
    vi.spyOn(api, 'session').mockRejectedValue(new TypeError('Failed to fetch'));
    await ed.streamLost();
    expect(ed.getState().sessionLost).toBe(false);
    expect(ed.getState().save).toBe('save.offline');
    expect(ed.getState().error).toBeNull();
    expect(closed()).toBe(0);
  });
  it('the server answers and knows this tab: nothing more than offline (the stream reconnects by itself)', async () => {
    const { ed } = setup();
    vi.spyOn(api, 'session').mockResolvedValue({ actor: 'user:local' });
    await ed.streamLost();
    expect(ed.getState().sessionLost).toBe(false);
    expect(ed.getState().error).toBeNull();
  });
  it('the words exist in both languages', () => {
    expect((dictionaries.en as Record<string, string>)['session.lost']).toMatch(/open the editor link again/i);
  });
});

describe('after a restart the tab continues by itself (durable sessions, srvwin audit round 2)', () => {
  const fakeStream = (readyState: number) => ({ readyState, addEventListener: () => {}, close: () => {}, onerror: null, onopen: null });
  const quiet = () => {
    vi.spyOn(api, 'approvals').mockResolvedValue({ approvals: [] } as never);
    vi.spyOn(api, 'proposals').mockResolvedValue({ proposals: [] } as never);
    vi.spyOn(api, 'controls').mockResolvedValue({ agentsPaused: false } as never);
  };
  it('a refusal while the server comes back is asked again: known on the second ask, the session is not lost', async () => {
    const { ed } = setup();
    vi.spyOn(api, 'session').mockRejectedValueOnce(new ApiFailure(401, 'unauthenticated', 'authentication required')).mockResolvedValue({ actor: 'user:local' });
    await ed.streamLost();
    expect(ed.getState().sessionLost).toBe(false);
    expect(ed.getState().error).toBeNull();
  });
  it('a stream the browser closed for good is opened again with backoff, from the revision the tab has', async () => {
    const { ed } = setup();
    quiet();
    vi.spyOn(api, 'session').mockResolvedValue({ actor: 'user:local' });
    const opened: number[] = [];
    vi.spyOn(api, 'events').mockImplementation((_id: string, since: number) => { opened.push(since); return fakeStream(2) as never; });
    (ed as unknown as { streamProject: string }).streamProject = 'prj_sl';
    (ed as unknown as { es: unknown }).es = fakeStream(2); // CLOSED
    ed.set({ revision: 7 });
    const t0 = Date.now();
    await ed.streamLost();
    await vi.waitFor(() => expect(opened).toEqual([7]));
    await ed.streamLost(); // the reopened one was refused too: the next wait is longer
    await vi.waitFor(() => expect(opened).toEqual([7, 7]));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(15);
    expect(ed.getState().sessionLost).toBe(false);
    ed.dispose();
  });
  it('a stream the browser still retries (CONNECTING) is left to it: nothing is opened twice', async () => {
    const { ed } = setup();
    vi.spyOn(api, 'session').mockResolvedValue({ actor: 'user:local' });
    const ev = vi.spyOn(api, 'events');
    (ed as unknown as { streamProject: string }).streamProject = 'prj_sl';
    (ed as unknown as { es: unknown }).es = fakeStream(0);
    await ed.streamLost();
    await new Promise((r) => setTimeout(r, 40));
    expect(ev).not.toHaveBeenCalled();
  });
});
