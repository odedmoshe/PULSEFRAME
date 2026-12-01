/**
 * «פרסום» W1: the publish runtime (publish/contract.ts PublishRuntime). routes.ts has already run the checks (scope, project,
 * openOrOwner / the owner floor, governance, the body) before any method here; this file owns the destinations' state, the folder
 * setting, the plan, the durable job (job.ts), cancel and recovery. Everything that talks to Google is the YoutubeAdapter's (W2).
 * index.ts passes W2's createYoutubeAdapter (one PublishDeps shared by both). `notBuiltYoutubeAdapter` (labelled) stays for tests of
 * a build without YouTube: YouTube then shows `not_built` and every YouTube call answers 501 publish_not_built; the folder works.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  PUBLISH_JOB_TYPE, PUBLISH_LIMITS, resolvePublishMeta, validatePublish, type DestinationState, type PublishDestinationId,
  type PublishStartAnswer,
} from '@pulseframe/core';
import { actsAsOwner, openWarning } from '../autonomy.ts';
import { readConnectorSettings, writeConnectorSettings } from '../connectors/keys.ts';
import { ApiError } from '../store.ts';
import { publishError, type PublishDeps, type PublishRuntime, type YoutubeAdapter } from './contract.ts';
import { PublishJobRunner, progressOf, type PublishJobRowInput } from './job.ts';
import { buildPlan, fileFacts, resolveExport, thumbFacts } from './plan.ts';

const NOT_BUILT = Symbol('publish.youtube.notBuilt');
const nb = (): never => { throw publishError('notBuilt'); };
/**
 * LABELLED stand-in until W2's createYoutubeAdapter is wired in index.ts: it never contacts anything; YouTube shows `not_built` and
 * each call answers 501 publish_not_built. Not a mock of YouTube: it stores nothing and pretends nothing.
 */
export const notBuiltYoutubeAdapter: YoutubeAdapter & { [NOT_BUILT]: true } = {
  [NOT_BUILT]: true,
  state: () => ({ clientSet: false, signedInAt: null }),
  setClient: nb, deleteClient: nb, signIn: async () => nb(), signOut: nb, upload: async () => nb(), stop: async () => {},
};
const isNotBuilt = (a: YoutubeAdapter): boolean => (a as { [NOT_BUILT]?: true })[NOT_BUILT] === true;

const DAY_MS = 86_400_000;

/** Whether `inner` is `outer` or inside it, both after realpath (a symlink into the data folder counts as inside). */
export function isInside(outer: string, inner: string): boolean {
  const rel = path.relative(outer, inner);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

export type PublishRuntimeImpl = PublishRuntime & { /** tests: wait until no job runs */ idle(): Promise<void> };

export function createPublishRuntime(deps: PublishDeps, youtube: YoutubeAdapter): PublishRuntimeImpl {
  const { cfg, store, keys } = deps;
  const now = deps.test?.now ?? Date.now;
  const folderNow = (): string | null => readConnectorSettings(cfg.dataDir).publish.folder;

  const youtubeState = (): DestinationState => {
    if (isNotBuilt(youtube)) return { destination: 'youtube', state: 'not_built', clientSet: false, signedInAt: null, signInExpiresEstimate: null };
    const s = youtube.state();
    const t = s.signedInAt ? Date.parse(s.signedInAt) : NaN;
    return {
      destination: 'youtube', state: !s.clientSet ? 'needs_client' : !s.signedInAt ? 'needs_sign_in' : 'ready', clientSet: s.clientSet, signedInAt: s.signedInAt,
      // an ESTIMATE from Google's Testing rule (the app may be in production): the card labels it so
      signInExpiresEstimate: Number.isFinite(t) ? new Date(t + PUBLISH_LIMITS.testingExpiryDays * DAY_MS).toISOString() : null,
    };
  };
  const folderState = (): DestinationState => {
    const folder = folderNow();
    let ok = false;
    try { ok = !!folder && fs.statSync(folder).isDirectory(); } catch { ok = false; }
    return { destination: 'folder', state: ok ? 'ready' : 'needs_folder', folder };
  };
  const stateOf = (d: PublishDestinationId): DestinationState => (d === 'youtube' ? youtubeState() : folderState());

  const runner = new PublishJobRunner({
    store, keys, dataDir: cfg.dataDir, youtube, now, folder: folderNow,
    youtubeReady: () => youtubeState().state === 'ready',
  });

  const rt: PublishRuntimeImpl = {
    destinations: () => [youtubeState(), folderState()],
    settings: () => ({ folder: folderNow() }),
    setSettings(_p, folder) {
      const cur = readConnectorSettings(cfg.dataDir);
      if (folder === null) { writeConnectorSettings(cfg.dataDir, { ...cur, publish: { folder: null } }); return { folder: null }; }
      if (!path.isAbsolute(folder)) throw publishError('folderInvalid', { reason: 'not_absolute' });
      let real: string;
      try {
        if (!fs.statSync(folder).isDirectory()) throw publishError('folderInvalid', { reason: 'not_a_directory' });
        fs.accessSync(folder, fs.constants.W_OK);
        real = fs.realpathSync(folder);
      } catch (e) {
        if (e instanceof ApiError) throw e;
        throw publishError('folderInvalid', { reason: (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : 'not_writable' });
      }
      let data = cfg.dataDir;
      try { data = fs.realpathSync(cfg.dataDir); } catch { /* not made yet: compared as given */ }
      if (isInside(data, real)) throw publishError('folderInsideData');
      writeConnectorSettings(cfg.dataDir, { ...cur, publish: { folder } });
      return { folder };
    },
    setClient: (_p, body) => { if (isNotBuilt(youtube)) nb(); youtube.setClient(body); return youtubeState(); },
    deleteClient: () => { if (isNotBuilt(youtube)) nb(); youtube.deleteClient(); return youtubeState(); },
    signIn: async () => {
      if (isNotBuilt(youtube)) nb();
      // no client stored: the route's own 409 with its next step (the adapter's job failure is for a running upload)
      if (!youtube.state().clientSet) throw publishError('notConnected', { destination: 'youtube', state: 'needs_client' });
      return youtube.signIn();
    },
    signOut: () => { if (isNotBuilt(youtube)) nb(); youtube.signOut(); return youtubeState(); },

    async plan(_p, projectId, body) {
      return buildPlan({ store, projectId, body, state: stateOf(body.destination).state, nowMs: now() });
    },

    async start(p, projectId, body) {
      // a repeat with the same key returns the first job (one job, one upload), whatever changed since
      if (body.idempotencyKey) {
        const prior = store.findJobByKey(PUBLISH_JOB_TYPE, p.actor, body.idempotencyKey);
        if (prior) return { jobId: prior.id, warnings: (prior.input as PublishJobRowInput).warnings ?? [] } satisfies PublishStartAnswer;
      }
      const film = resolveExport(store, projectId, body.exportJobId);
      const thumb = body.thumbnail ? resolveExport(store, projectId, body.thumbnail.exportJobId) : null;
      const v = validatePublish(body.destination, body.meta, fileFacts(film), thumb ? thumbFacts(thumb) : null, now());
      if (v.issues.length) throw publishError('invalid', { issues: v.issues });
      const st = stateOf(body.destination);
      if (st.state !== 'ready') throw publishError('notConnected', { destination: body.destination, state: st.state });
      const input: PublishJobRowInput = {
        destination: body.destination, exportJobId: body.exportJobId,
        ...(body.thumbnail ? { thumbnailExportJobId: body.thumbnail.exportJobId } : {}),
        meta: resolvePublishMeta(body.meta),
        ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
        ...(p.grant ? { grantId: p.grant.id } : {}),
        warnings: v.warnings,
        ...(body.destination === 'folder' && st.folder ? { folder: st.folder } : {}),
        // open mode let an agent publish with no step that waits for the owner: recorded in the open-mode warnings list
        // (store.openWarningLog, GET /api/v1/open-warnings) — what open mode did instead of refusing (OPEN_GATES P1)
        ...(p.open === true ? { openWarnings: [openWarning('agent_publish', { actor: p.actor, title: body.meta.title ?? '', destination: body.destination === 'youtube' ? `YouTube · ${resolvePublishMeta(body.meta).visibility}` : (st.folder ?? '') })] } : {}),
      };
      const job = store.createJob(projectId, PUBLISH_JOB_TYPE, p.actor, input);
      store.updateJob(job.id, { stage: JSON.stringify({ stage: 'validating', bytes: 0, total: film.bytes + (thumb?.bytes ?? 0), remoteId: null }) });
      runner.start(job.id);
      return { jobId: job.id, warnings: v.warnings };
    },

    cancel(p, jobId) {
      const job = store.getJob(jobId);
      if (job.type !== PUBLISH_JOB_TYPE) throw new ApiError(409, 'not_a_publish_job', `job ${jobId} is not a publish`, { jobId, type: job.type });
      // the starter or whoever acts as the owner (in open mode every open credential); others get the next step
      if (!actsAsOwner(p) && job.actor !== p.actor) throw new ApiError(403, 'not_your_job', 'only the credential that started this publish, or the owner, can stop it', { jobId, startedBy: job.actor }, 'Ask the owner to stop it in the editor («ביטול»), or stop only publishes this credential started.');
      const r = runner.cancel(job, p.actor);
      const remoteId = progressOf(job).remoteId;
      return remoteId ? { ...r, remoteId, note: 'YouTube already took this upload; it stays there (delete or hide it in YouTube Studio).' } as typeof r : r;
    },

    recover: () => runner.recover(),
    async stop() { await runner.stop(); await youtube.stop(); },
    idle: () => runner.idle(),
  };
  return rt;
}
