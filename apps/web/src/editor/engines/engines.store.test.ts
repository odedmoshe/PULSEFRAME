/** The web store's join (engines integration g): an engine.run event from the stream lands in «הרצות אחרונות», so runs an agent started show there. */
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '../store.ts';
import { recentRuns, resetRecent } from './engines.logic.ts';

afterEach(() => resetRecent());

describe('Editor.onJobEvent and engine runs', () => {
  it('an engine.run event (with the fields the server adds) is noted as a recent run with its submitter; other jobs are not', () => {
    // a LABELLED minimal stand-in for the editor instance: only what onJobEvent touches
    const self = { state: { fastExport: false, capJobs: [], trackJobs: [], stabiliseJobs: [], agentJobs: [], sourceJobs: [] }, set: () => {}, myExports: new Set<string>(), imports: { onJobEvent: () => {} } };
    const onJobEvent = Editor.prototype.onJobEvent as (this: unknown, j: unknown) => void;
    onJobEvent.call(self, { id: 'job_a', type: 'engine.run', status: 'running', stage: 'running', output: null, error: null, projectId: 'prj_1', actor: 'agent:a1', name: 'waveform by the agent', engine: 'ffmpeg' });
    onJobEvent.call(self, { id: 'job_x', type: 'export', status: 'running', stage: null, output: null, error: null });
    expect(recentRuns().map((r) => [r.jobId, r.projectId, r.name, r.engine, r.status, r.submittedBy])).toEqual([['job_a', 'prj_1', 'waveform by the agent', 'ffmpeg', 'running', 'agent:a1']]);
  });
});
