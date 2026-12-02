/** The engine wiring and the commands (wave 8 capture): the engines are imported statically (integrator); the two palette commands only ask the host to open. */
import { describe, expect, it } from 'vitest';
import { ENGINES, browserPorts, proofCountdownSeconds } from './capture.wire.ts';
import { createCaptureEngine } from './capture.engine.ts';
import { createVoiceOverEngine } from './voiceOver.engine.ts';
import { CAPTURE_COMMANDS } from './capture.commands.ts';
import { onCaptureOpen } from './capture.open.ts';
import { voiceOverBlocked } from './capture.logic.ts';
import * as T from '@pulseframe/time';

describe('engines', () => {
  it('are W2\'s factories, imported statically', () => {
    expect(ENGINES.createCapture).toBe(createCaptureEngine);
    expect(ENGINES.createVoiceOver).toBe(createVoiceOverEngine);
  });
  it('browserPorts carries the proof\'s labelled bounds only when the proof set them', () => {
    const g = globalThis as { __pfCaptureTest?: unknown };
    expect(browserPorts(() => {}).test).toBeUndefined();
    g.__pfCaptureTest = { timesliceMs: 500 };
    try { expect(browserPorts(() => {}).test).toEqual({ timesliceMs: 500 }); expect(proofCountdownSeconds()).toBeUndefined(); } finally { delete g.__pfCaptureTest; }
    g.__pfCaptureTest = { countdownSeconds: 30 };
    try { expect(proofCountdownSeconds()).toBe(30); expect(browserPorts(() => {}).test).toEqual({}); } finally { delete g.__pfCaptureTest; }
  });
});
describe('palette commands', () => {
  const doc = { doc: {} };
  const ed = (d: unknown, seconds = 4) => ({ getState: () => ({ doc: d }), duration: { value: String(seconds), timescale: 1 } }) as never;
  it('file.record and play.voiceOver exist, have no chord, are enabled only with a document; the voice-over only with something to play', () => {
    expect(CAPTURE_COMMANDS.map((c) => c.id)).toEqual(['file.record', 'play.voiceOver']);
    for (const c of CAPTURE_COMMANDS) { expect(c.keys).toEqual([]); expect(c.enabled!(ed(doc.doc))).toBe(true); expect(c.enabled!(ed(null))).toBe(false); }
    const [rec, vo] = CAPTURE_COMMANDS as [typeof CAPTURE_COMMANDS[0], typeof CAPTURE_COMMANDS[0]];
    expect([rec.enabled!(ed(doc.doc, 0)), vo.enabled!(ed(doc.doc, 0))]).toEqual([true, false]);
  });
  it('voiceOverBlocked: no document, an empty timeline, or free', () => {
    expect([voiceOverBlocked(false, T.rt(4, 1)), voiceOverBlocked(true, T.ZERO), voiceOverBlocked(true, undefined), voiceOverBlocked(true, T.rt(1, 30))]).toEqual(['capture.noDocument', 'capture.nothingToPlay', 'capture.nothingToPlay', null]);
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
