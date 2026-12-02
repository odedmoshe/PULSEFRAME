import { describe, expect, it } from 'vitest';
import { asrBlock } from './asrBlock.ts';
import { CAP_STRINGS } from './captions.strings.ts';

describe('the speech-engine card under a transcript (journey audit 2026-12-02)', () => {
  it('a sentence-timed transcript and no engine: the align card says why and what to do (it showed only «לא זמין כאן»)', () => {
    expect(asrBlock({ job: false, ready: false, reason: 'engine_not_configured', hasModel: false, align: true })).toBe('alignNotConfigured');
    expect(CAP_STRINGS.he.alignNeedsEngine).toMatch(/תזמון מילים/);
    expect(CAP_STRINGS.en.alignNeedsEngine).toMatch(/word timing/);
  });
  it('the other states are as before', () => {
    expect(asrBlock({ job: true, ready: false, reason: null, hasModel: false })).toBe('job');
    expect(asrBlock({ job: false, ready: true, reason: null, hasModel: false, align: true })).toBe('run');
    expect(asrBlock({ job: false, ready: false, reason: 'model_missing', hasModel: true, align: true })).toBe('download');
    expect(asrBlock({ job: false, ready: false, reason: 'engine_not_working', hasModel: false })).toBe('broken');
    expect(asrBlock({ job: false, ready: false, reason: 'engine_not_configured', hasModel: false })).toBe('notConfigured');
    expect(asrBlock({ job: false, ready: false, reason: 'engine_not_configured', hasModel: false, overwrite: true })).toBeNull();
  });
});
