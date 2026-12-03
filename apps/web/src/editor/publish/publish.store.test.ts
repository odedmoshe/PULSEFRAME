/** The web store's join (publish integration e): a `publish` job event from the stream lands in `publishJobs`, so the publish step reads its progress from the stream (the poll is a slow fallback). */
import { describe, expect, it } from 'vitest';
import { PUBLISH_JOB_TYPE } from '@pulseframe/core';
import { Editor } from '../store.ts';
import { readPublishEvent } from './publish.logic.ts';

describe('Editor.onJobEvent and publish jobs', () => {
  it('each publish event is kept by job id (the newest wins); other jobs do not touch publishJobs', () => {
    // a LABELLED minimal stand-in for the editor instance: only what onJobEvent touches
    const self = { state: { fastExport: false, capJobs: {}, trackJobs: {}, stabiliseJobs: {}, agentJobs: {}, sourceJobs: {}, publishJobs: {} as Record<string, unknown> }, set(p: Record<string, unknown>) { Object.assign(this.state, p); }, myExports: new Set<string>(), imports: { onJobEvent: () => {} } };
    const onJobEvent = Editor.prototype.onJobEvent as (this: unknown, j: unknown) => void;
    onJobEvent.call(self, { id: 'job_p', type: PUBLISH_JOB_TYPE, status: 'running', stage: JSON.stringify({ stage: 'uploading', bytes: 10, total: 100, remoteId: null }), output: null, error: null });
    onJobEvent.call(self, { id: 'job_p', type: PUBLISH_JOB_TYPE, status: 'running', stage: JSON.stringify({ stage: 'uploading', bytes: 60, total: 100, remoteId: null }), output: null, error: null });
    onJobEvent.call(self, { id: 'job_x', type: 'speech', status: 'running', stage: null, output: null, error: null });
    expect(Object.keys(self.state.publishJobs)).toEqual(['job_p']);
    const v = readPublishEvent(self.state.publishJobs.job_p as { stage: string; status: string });
    expect(v).toMatchObject({ phase: expect.any(String) });
    expect(JSON.stringify(v)).toContain('60');
  });
});
