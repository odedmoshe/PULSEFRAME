/**
 * The Player's capture methods (editor/capture/capture.contract.ts PlayerCapturePort; verify C10). The real Player; the audio device
 * is a labelled stand-in (Node has none): a context whose clock the test sets, counting the gain nodes it makes. A playback session is
 * started through the player's own startSound with no clips (what play() calls once the device runs), with "playing" set directly.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject, type ProjectDocument } from '@pulseframe/core';
import type { MediaPool } from './media.ts';
import { Player } from './player.ts';

// ---- labelled stand-ins (test only) ----
vi.mock('@pulseframe/engine', async (importOriginal) => ({ ...(await importOriginal<typeof import('@pulseframe/engine')>()), drawGraph: async () => ({ unavailableEffects: [], unavailableReasons: {} }) }));
class FakeCanvas { width = 0; height = 0; dataset: Record<string, string> = {}; getContext() { return { canvas: this, drawImage: () => {} }; } }
vi.stubGlobal('document', { createElement: () => new FakeCanvas() });
class FakeNode { gain = { value: 1 }; fftSize = 0; connect(x: unknown) { return x; } disconnect() {} getFloatTimeDomainData() {} }
const made: FakeContext[] = [];
class FakeContext {
  sampleRate: number; state = 'running'; currentTime = 1; closed = 0; destination = new FakeNode(); gains: FakeNode[] = [];
  audioWorklet = { addModule: async () => {} };
  constructor(o: { sampleRate: number }) { this.sampleRate = o.sampleRate; made.push(this); }
  async resume() {}
  async close() { this.closed++; this.state = 'closed'; }
  createGain() { const g = new FakeNode(); this.gains.push(g); return g; }
  createAnalyser() { return new FakeNode(); }
}
// ---- end of stand-ins ----

interface Internals { playing: boolean; clock: 'audio' | 'monotonic'; generation: number; auditioning: boolean; actx: FakeContext | null; nodes: unknown[]; startSound: (clips: unknown[], sr: number, t0: number, t0Sample: number, gen: number, until?: number) => Promise<unknown> }
const doc = (sampleRate = 48000): ProjectDocument => { const d = createProject({ id: 'prj_cap', name: 'C', frameRate: { num: 30, den: 1 }, width: 320, height: 180 }); d.settings.sampleRate = sampleRate; return d; };
const mk = () => {
  const p = new Player(new FakeCanvas() as unknown as HTMLCanvasElement, {} as MediaPool, () => {}, (e) => { throw e; });
  p.doc = doc();
  return { p, i: p as unknown as Internals };
};
/** a playback session as play() starts one: playing, the audio clock, a new generation, then startSound */
async function session(i: Internals, t0Sample: number) {
  i.playing = true; i.clock = 'audio';
  const gen = ++i.generation;
  return i.startSound([], 48000, t0Sample / 48000, t0Sample, gen);
}

beforeEach(() => { made.length = 0; vi.stubGlobal('AudioContext', FakeContext); vi.stubGlobal('requestAnimationFrame', () => 0); vi.stubGlobal('cancelAnimationFrame', () => {}); });
afterAll(() => vi.unstubAllGlobals());

describe('Player capture methods (C10)', () => {
  it('prepareCapture opens the audio device at the DOCUMENT\'s rate before the microphone opens, replacing one at another rate', async () => {
    const { p, i } = mk();
    const old = new FakeContext({ sampleRate: 44100 });
    i.actx = old; i.nodes = [];
    const ctx = await p.prepareCapture();
    expect(old.closed).toBe(1);
    expect(ctx).toBe(made.at(-1));
    expect((ctx as unknown as FakeContext).sampleRate).toBe(48000);
    // a second prepare keeps the same context (play() then reuses it: the microphone opened in it stays valid)
    expect(await p.prepareCapture()).toBe(ctx);
  });
  it('prepareCapture is null with no document or when audio cannot start', async () => {
    const { p } = mk();
    p.doc = null;
    expect(await p.prepareCapture()).toBeNull();
    const b = mk();
    vi.stubGlobal('AudioContext', class extends FakeContext { override state = 'suspended'; override async resume() {} });
    expect(await b.p.prepareCapture()).toBeNull();
  });
  it('captureClock: null before a session; after its ready the context, the integer origin K and the rate; the same object for the session', async () => {
    const { p, i } = mk();
    const ctx = await p.prepareCapture();
    expect(p.captureClock()).toBeNull();
    (ctx as unknown as FakeContext).currentTime = 1;
    await session(i, 96_000); // timeline second 2
    const c = p.captureClock();
    // originFrame = ceil((now + 0.12 s lead) · sr) as the player computes it (in floats: 53 761 here); K = originFrame − t0Sample
    expect(c).toEqual({ ctx, K: Math.ceil((1 + 0.12) * 48000) - 96_000, sampleRate: 48000 });
    expect(Number.isInteger(c!.K)).toBe(true);
    expect(p.captureClock()).toBe(c);
  });
  it('captureClock: null once the transport changes (pause, a new session), while auditioning, and on the monotonic clock', async () => {
    const { p, i } = mk();
    await p.prepareCapture();
    await session(i, 0);
    const first = p.captureClock();
    expect(first).not.toBeNull();
    p.pause();
    expect(p.captureClock()).toBeNull();
    made.at(-1)!.currentTime = 5;
    await session(i, 48_000); // a seek or a loop starts a new session: a new K
    const second = p.captureClock();
    expect(second).not.toBe(first);
    expect(second!.K).toBe(Math.ceil((5 + 0.12) * 48000) - 48_000);
    i.auditioning = true;
    expect(p.captureClock()).toBeNull();
    i.auditioning = false;
    i.clock = 'monotonic';
    expect(p.captureClock()).toBeNull();
  });
  it('setMonitorGainDb: output only, on the session\'s master gain, and re-applied on every new session', async () => {
    const { p, i } = mk();
    await p.prepareCapture();
    const ctx = made.at(-1)!;
    p.setMonitorGainDb(-Infinity); // muted, set before playback starts
    await session(i, 0);
    expect(ctx.gains.at(-1)!.gain.value).toBe(0);
    p.setMonitorGainDb(null);
    expect(ctx.gains.at(-1)!.gain.value).toBe(1);
    p.setMonitorGainDb(-Infinity);
    p.pause();
    await session(i, 4800); // a new master
    expect(ctx.gains.length).toBe(2);
    expect(ctx.gains.at(-1)!.gain.value).toBe(0);
    p.setMonitorGainDb(-6);
    expect(ctx.gains.at(-1)!.gain.value).toBeCloseTo(0.501187, 5);
    expect(p.doc!.settings).toEqual(doc().settings); // never an edit
  });

  it('a player that never captures is untouched: no own startSound, and a session builds exactly the same graph with the same values as one after a finished voice-over (monitor back to normal)', async () => {
    // the graph of one session as a log of every node made, every connection and every gain value at the end (labelled stand-in device)
    const graphOf = async (setup: (p: Player) => Promise<void>) => {
      const { p, i } = mk();
      await setup(p);
      const ctx = new FakeContext({ sampleRate: 48000 });
      i.actx = ctx; i.nodes = [];
      const log: string[] = [];
      const wrap = <T extends FakeNode>(n: T, name: string): T => { const id = `${name}#${log.filter((l) => l.startsWith('make ')).length}`; log.push(`make ${id}`); const c = n.connect.bind(n); n.connect = (x: unknown) => { log.push(`${id} -> ${(x as { __id?: string }).__id ?? (x === ctx.destination ? 'destination' : '?')}`); return c(x); }; (n as unknown as { __id: string }).__id = id; return n; };
      const cg = ctx.createGain.bind(ctx), ca = ctx.createAnalyser.bind(ctx);
      ctx.createGain = () => wrap(cg(), 'gain');
      ctx.createAnalyser = () => wrap(ca(), 'analyser');
      await session(i, 48_000);
      return { own: Object.prototype.hasOwnProperty.call(p, 'startSound'), log, gains: ctx.gains.map((g) => g.gain.value) };
    };
    const fresh = await graphOf(async () => {});
    expect(fresh.own).toBe(false); // the class's own method: the capture block never ran
    const after = await graphOf(async (p) => { await p.prepareCapture(); p.setMonitorGainDb(-Infinity); p.setMonitorGainDb(null); });
    expect(after.own).toBe(true); // wrapped once a voice-over was prepared
    expect(after.log).toEqual(fresh.log);
    expect(after.gains).toEqual(fresh.gains);
    expect(fresh.gains).toEqual([1]);
  });
});

