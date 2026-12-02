/** The engine finder and the commands (wave 8 capture, W3): absent engines are said (null), never faked; the two palette commands only ask the host to open. */
import { describe, expect, it } from 'vitest';
import { loadEngines } from './capture.wire.ts';
import { CAPTURE_COMMANDS } from './capture.commands.ts';
import { onCaptureOpen } from './capture.open.ts';

describe('loadEngines', () => {
  it('no engine files: both null (the host then says capture.notBuilt)', () => { expect(loadEngines({})).toEqual({ createCapture: null, createVoiceOver: null }); });
  it('finds a factory by its prefix in the file of its name, ignores other exports', () => {
    const f = () => 1, g = () => 2;
    const e = loadEngines({ './capture.engine.ts': { createCaptureEngine: f, CAPTURE_X: 1 }, './voiceOver.engine.ts': { helper: () => 0, createVoiceOver: g } });
    expect(e.createCapture).toBe(f);
    expect(e.createVoiceOver).toBe(g);
    expect(loadEngines({ './capture.engine.ts': { notAFactory: f } }).createCapture).toBeNull();
  });
});
describe('palette commands', () => {
  const doc = { doc: {} };
  const ed = (d: unknown) => ({ getState: () => ({ doc: d }) }) as never;
  it('file.record and play.voiceOver exist, have no chord, are enabled only with a document', () => {
    expect(CAPTURE_COMMANDS.map((c) => c.id)).toEqual(['file.record', 'play.voiceOver']);
    for (const c of CAPTURE_COMMANDS) { expect(c.keys).toEqual([]); expect(c.enabled!(ed(doc.doc))).toBe(true); expect(c.enabled!(ed(null))).toBe(false); }
  });
  it('running one only asks the host to open, with its kind', () => {
    // node has no window: the test gives globalThis the three EventTarget methods the open event uses (restored after)
    const et = new EventTarget(), g = globalThis as unknown as Record<string, unknown>, had = ['addEventListener', 'removeEventListener', 'dispatchEvent'].map((k) => [k, g[k]] as const);
    for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) g[k] = (et[k] as (...a: unknown[]) => unknown).bind(et);
    const got: string[] = [];
    const off = onCaptureOpen((k) => got.push(k));
    for (const c of CAPTURE_COMMANDS) c.run(ed(doc.doc));
    off();
    for (const [k, v] of had) { if (v === undefined) delete g[k]; else g[k] = v; }
    expect(got).toEqual(['record', 'voice-over']);
  });
});
