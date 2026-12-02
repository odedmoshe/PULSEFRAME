/**
 * The editor tab after the server restarts (journey audit 2026-12-02). Browser sessions live in the server's memory, so after a
 * restart every request of an open tab was refused (401) for ever: the top bar said «לא מחובר · השינויים ממתינים», an export in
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
  const doc = createProject({ id: 'prj_sl', name: 'SL', width: 640, height: 360 });
  ed.set({ doc, rawDoc: doc, revision: 1 });
  let closed = 0;
  (ed as unknown as { es: { close(): void } }).es = { close: () => { closed++; } };
  return { ed, closed: () => closed };
};

describe('the event stream drops', () => {
  it('the server refuses this tab (401): the session is lost, the error bar says so with the next step, the stream is closed', async () => {
    const { ed, closed } = setup();
    vi.spyOn(api, 'session').mockRejectedValue(new ApiFailure(401, 'unauthenticated', 'authentication required'));
    await ed.streamLost();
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
