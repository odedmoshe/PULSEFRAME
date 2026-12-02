/** The engine wiring and the commands (wave 8 capture): the engines are imported statically (integrator); the two palette commands only ask the host to open. */
import { describe, expect, it } from 'vitest';
import { ENGINES, browserPorts } from './capture.wire.ts';
import { createCaptureEngine } from './capture.engine.ts';
import { createVoiceOverEngine } from './voiceOver.engine.ts';
import { CAPTURE_COMMANDS } from './capture.commands.ts';
import { onCaptureOpen } from './capture.open.ts';

describe('engines', () => {
  it('are W2\'s factories, imported statically', () => {
    expect(ENGINES.createCapture).toBe(createCaptureEngine);
    expect(ENGINES.createVoiceOver).toBe(createVoiceOverEngine);
  });
  it('browserPorts carries the proof\'s labelled bounds only when the proof set them', () => {
    const g = globalThis as { __pfCaptureTest?: unknown };
    expect(browserPorts(() => {}).test).toBeUndefined();
    g.__pfCaptureTest = { timesliceMs: 500 };
    try { expect(browserPorts(() => {}).test).toEqual({ timesliceMs: 500 }); } finally { delete g.__pfCaptureTest; }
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
