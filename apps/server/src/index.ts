import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { RenderHost } from '@pulseframe/renderer';
import type { ProviderAdapter } from '@pulseframe/providers';
import { Auth, SqliteSessionStore } from './auth.ts';
import { BackupScheduler, BackupSettingsFile, effectiveBackup } from './backup.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { Exporter } from './export.ts';
import { Governance } from './governance.ts';
import { FifoComputeLane } from './lane.ts';
import { LocalTools } from './localtools.ts';
import { recoverAnalysisJobs, createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { Presence } from './presence.ts';
import { Speech } from './speech.ts';
import { Store } from './store.ts';
import { recoverTrackingJobs, stopTrackingJobs } from './tracking.ts';
import { recoverStabiliseJobs, stopStabiliseJobs } from './stabilise.ts';
import { recoverMomentsJobs, stopMomentsJobs } from './moments.ts';
import { recoverStillsJobs, stopStillsJobs } from './stills.ts';
import { createDropDoor } from './drop.ts';
import { loadDropPage } from './drop-page/index.ts';
import { dropLimitsFrom, uploadCapFor, uploadCapWarnings, type DropDoor, type ImportQueue } from './importContracts.ts';
import { createImportQueue } from './importQueue.ts';
import { createPickupDoor } from './pickup.ts';
import { loadPickupPage } from './pickup-page/index.ts';
import { pickupLimitsWith, type PickupDoor, type PickupTestLimits } from './pickupContracts.ts';
import { incrementalAvailable, runSegmentedExport } from './exportSegments.ts';
import { frameKeyFor } from './renderCacheEnv.ts';
import { createRenderCacheService, type RenderCacheService } from './renderCacheRoutes.ts';
import { RENDER_CACHE_DIR, SegmentStore } from './segmentStore.ts';
import { closeLibraryService } from './library/index.ts';
import { dataDirBytes, setStorageHooks } from './storage.ts';
import { assistantHostWarnings, recoverAssistantJobs } from './assistant/job.ts'; // command bar assistant recovery (ADR-0027)
import { createAgentService, recoverAgentRuns } from './agent/loop.ts';
import { createAgentProviders } from './agent/providers.ts'; // the in-editor agent «סוכן» (wave 8 autonomy Part 2, W1)
import type { AgentAdapters, AgentProviders } from './agent/contract.ts';
import { createUnderstandRuntime } from './understand/runtime.ts'; // «מה יש בקליפ» (wave 8 understand, W2)
import type { AssistantDeps } from './assistant/contract.ts';
import { createLlamaAdapter } from './assistant/local/llamaAdapter.ts'; // the local assistant's loopback adapter (wave 7)
import type { MusicKit, SizeFitFault } from '@pulseframe/core';
import { SEARCH_LANE_PREFIX, type Embedder } from './search/contract.ts';
import { createSearchRuntime } from './search/runtime.ts';
import type { PictureModelsTestSeams } from './picmodels/contract.ts';
import { createPictureModelsRuntime } from './picmodels/runtime.ts';
import { MadeHost } from '@pulseframe/renderer';
import { MadeJobs } from './made/job.ts';
import { createMadeRunner, type MadeRuntime } from './made/runner.ts';

import { actsAsOwner, AutonomySettings, stampOpen } from './autonomy.ts';
import { AssistantFiles } from './assistant/credential.ts';
import type { SourcesDeps } from './sources/contract.ts';
import { createSourcesRuntime, type SourcesRuntimeImpl, type SourcesRuntimeOptions } from './sources/runtime.ts';
import { sourcesMaxBytes } from '@pulseframe/core';
import { ConnectorKeyStore, readConnectorSettings } from './connectors/keys.ts';
import { createLinkImporter } from './engines/link.ts';
import { createEngineRunner, type EngineRuntime } from './engines/runner.ts';
import type { PublishDeps } from './publish/contract.ts';
import { createPublishRuntime, type PublishRuntimeImpl } from './publish/runtime.ts'; // «פרסום» (wave 8 publish, W1)
import { createYoutubeAdapter } from './publish/youtube.ts'; // «פרסום» (wave 8 publish, W2)
import { createGeminiAdapter } from '@pulseframe/providers';
import type { GenerateDeps } from './generate/contract.ts';
import { createGenerateRuntime, type GenerateRuntimeImpl } from './generate/runtime.ts'; // «יצירה» (wave 8 generate, W1)
import { createGenerateTransport } from './generate/transport.ts'; // «יצירה» (wave 8 generate, W2)
import { createSoundDesignRuntime } from './soundDesign/runtime.ts'; // «הצעות סאונד» (wave 8 sounddesign, W2)
import { createRecordingsRuntime } from './recordings/runtime.ts'; // «הקלטה» (wave 8 capture, W1)
import type { RecordingsDeps } from './recordings/contract.ts';
import { sweepStaleTmp } from './tmpSweep.ts';
import { libraryRootOf, setScrubRoots } from './pathScrub.ts';
import { sweepUnrecoveredJobs } from './jobRecovery.ts';
export { loadConfig, type Config } from './config.ts';
export interface RunningServer {
  url: string; /** Link that opens the editor as the owner (carries the launch secret). */ ownerUrl: string; cfg: Config; store: Store; auth: Auth; derivatives: Derivatives; governance: Governance; backup: BackupScheduler;
  /** The import queue and the phone drop door (ADR-0023), the render cache (ADR-0024): for proofs and tests that look inside. */
  imports: ImportQueue; door: DropDoor; renderCache: RenderCacheService;
  /** «קליפ מקוד» (wave 8 motioncode): the made browser and the runner, for proofs that look inside (proof check 12: no context left open) */
  made: { host: MadeHost; runner: MadeRuntime };
  /** «מאגר» (wave 8 sources): the stock-source runtime, for proofs and tests that look inside */ sources: SourcesRuntimeImpl;
  /** The phone pickup door «לטלפון ב־QR» (ADR-0035): for proofs and tests that look inside (listening()). */
  pickup: PickupDoor;
  /** «מנועים» (wave 8 engines): the engine runner (jobs, detector), for proofs and tests that look inside */ engines: EngineRuntime;
  /** «פרסום» (wave 8 publish): the publish runtime, for proofs and tests that look inside */ publish: PublishRuntimeImpl;
  /** «יצירה» (wave 8 generate): the generate runtime (the one instance REST and MCP share), for proofs and tests that look inside */ generate: GenerateRuntimeImpl;
  close(): Promise<void>;
}

/**
 * `deps.assistant`: the command bar assistant's installed adapters (ADR-0027). Wave 1 ships none, so the CLI passes nothing and
 * the setup state is honest (provider_not_configured); tests and pnpm proof:command-bar install the labelled MOCK adapter here.
 */
export async function startServer(overrides: Partial<Config> = {}, deps: { /** the in-editor agent (wave 8): its providers (W2's createAgentProviders at integration) and, for tests and proof:agent, the labelled MOCK adapters per family */ agent?: { providers?: AgentProviders; adapters?: AgentAdapters }; providerAdapter?: ProviderAdapter; assistant?: AssistantDeps; /** TEST only (wave 7 send proof S3/S4): a labelled size-fit fault, never from the environment */ fitFault?: SizeFitFault; /** TEST only (wave 7 search proof): the labelled test double of the picture model (search/testEmbedder.ts), never from the environment */ searchEmbedder?: Embedder; /** TEST only (wave 8 picmodels proof): the labelled fake worker, its digest, a synthetic registry and library root; never from the environment */ picmodelsTest?: PictureModelsTestSeams; /** TEST only (wave 7 instruments proof): a labelled synthetic kit list in place of MUSIC_KITS (packages/fixtures/src/instruments.ts), never from the environment */ musicKits?: readonly MusicKit[]; /** TEST and PROOF only (wave 8 sources): the labelled doubles' base URLs and the address policy that lets the downloader reach them; never from the environment */ sourcesTest?: SourcesDeps['test']; /** TEST only (wave 8 sources): labelled free-space and timeout stand-ins */ sourcesOptions?: SourcesRuntimeOptions; /** TEST/PROOF only (wave 8 pickup proof): SHORTER link lifetimes from a launcher's own argv (pickupContracts.ts pickupLimitsWith), never from the environment */ pickupLimits?: PickupTestLimits; /** TEST and PROOF only (wave 8 publish): the labelled `double: youtube` bases, its address policy and a clock (publish/contract.ts PublishDeps.test); never from the environment */ publishTest?: PublishDeps['test']; /** TEST and PROOF only (wave 8 capture): a shorter idle limit and a free-space stand-in (recordings/contract.ts RecordingsDeps.test); never from the environment */ recordingsTest?: RecordingsDeps['test']; /** TEST and PROOF only (wave 8 generate): the labelled double's adapters, transport and the downloader's address policy (generate/contract.ts GenerateDeps); never from the environment */ generateTest?: Pick<GenerateDeps, 'adapters' | 'transport' | 'addressPolicy'> } = {}): Promise<RunningServer> {
  const cfg = { ...loadConfig(), ...overrides };
  if (overrides.dataDir && !overrides.speechModelsDir && !process.env.PF_SPEECH_MODELS_DIR) cfg.speechModelsDir = path.join(cfg.dataDir, 'speech-models');
  const backupSettings = new BackupSettingsFile(cfg.dataDir);
  const eff = effectiveBackup(backupSettings.read(), cfg); // the owner's choice in Settings (backup.json), else PF_BACKUP_DIR / PF_BACKUP_EVERY_HOURS / PF_BACKUP_KEEP
  const backup = new BackupScheduler(cfg.dataDir, eff.dir, eff.everyHours, eff.keep, undefined, { settings: backupSettings, cfg }); // throws on a destination inside the data directory, before anything is opened
  const store = new Store(cfg.dataDir, cfg.maxStorageBytes);
  // tool and system text shown to people and agents loses this machine's paths (pathScrub.ts): the library folder read at every use
  setScrubRoots(() => ({ data: cfg.dataDir, library: [libraryRootOf(cfg.dataDir, cfg.libraryDir)], tmp: os.tmpdir(), home: os.homedir() }));
  const auth = new Auth(cfg);
  // browser sessions survive a restart (ADR-0002 amendment 2026-12-02): rows of the project database, the token kept only as a hash
  auth.useSessionStore(new SqliteSessionStore(store.db));
  // the server mode (autonomy.ts): read on every authentication, so the owner's switch reaches the very next request
  const autonomy = new AutonomySettings(cfg.dataDir, cfg);
  auth.serverMode = () => autonomy.mode;
  cfg.liveMode = () => autonomy.mode; // the warn-instead-of-refuse rows read the live mode at admission (autonomy.ts warnsOpen)
  const host = new RenderHost();
  let url = `http://${cfg.host}:${cfg.port}`; // re-derived below once the listener is bound (port 0 = any free port)
  // One heavy holder at a time on this machine (ADR-0017): speech, narration, local AI tools and each ComfyUI chunk take the lane;
  // a running server export pauses new chunks. Before heavy work starts, the kept speech and tool workers (2–4 GB each) are let go,
  // except the one whose own job is starting.
  const lane = new FifoComputeLane();
  const exporter = new Exporter(store, host, () => `${url}/render.html`, cfg.webDist);
  exporter.lane = lane;
  backup.isBusy = () => exporter.busy; // a backup never runs while an export runs: it waits
  if (deps.fitFault) exporter.fitFault = deps.fitFault;
  const localTools = new LocalTools(store, cfg, lane);
  const capabilities = new Capabilities(store, cfg, deps.providerAdapter, { lane, localTools });
  const derivatives = new Derivatives(store);
  const presence = new Presence();
  const governance = new Governance(store);
  auth.resolveGrant = (token) => governance.principalForToken(token);
  governance.openAgentBudgetCents = () => autonomy.agentBudgetCents;
  capabilities.governance = governance;
  const speech = new Speech(store, cfg, lane);
  // picture search «חיפוש בצילומים» (wave 7 search track; search/runtime.ts, builder B): the not-built runtime until built
  const search = createSearchRuntime({ cfg, store, lane, ...(deps.searchEmbedder ? { embedder: deps.searchEmbedder } : {}) });
  // the local picture-model runtime and eyes (wave 8 picmodels; picmodels/runtime.ts, W1): outside the lane (eyes is one process per request)
  const pictureModels = createPictureModelsRuntime({ cfg, store, ...(deps.picmodelsTest ?? {}) });
  lane.onBeforeHeavy(async (label) => {
    if (!/^(speech recognition|narration) /.test(label)) await speech.releaseKept();
    if (!/^local\./.test(label)) await localTools.releaseKept();
    if (!label.startsWith(SEARCH_LANE_PREFIX)) await search.releaseKept(); // picture search workers (wave 7): kept only for their own scan
  });
  // ---- import queue and phone drop (ADR-0023, amends ADR-0002) ----
  const imports = createImportQueue({ store, lane, derivatives, get maxUploadBytes() { return uploadCapFor(cfg); }, reserveBytes: cfg.importReserveBytes, homeZone: cfg.homeZone }); // I9: read per upload (the live mode)
  const projectExists = (id: string) => !!store.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id);
  // preferredAddress is left unset: the door runs the route probe itself (drop.ts). The door listens only while a code is live.
  const door = createDropDoor({ queue: imports, projectExists, page: loadDropPage, port: cfg.dropPort, limits: dropLimitsFrom(cfg), admitAddresses: cfg.dropAdmitAddresses });
  // the phone pickup door (ADR-0035): listens only while an owner-issued link is live; the same admitted addresses as the drop
  const pickup = createPickupDoor({ store, port: cfg.pickupPort, limits: pickupLimitsWith(deps.pickupLimits), admitAddresses: cfg.dropAdmitAddresses, homeZone: cfg.homeZone, page: loadPickupPage });
  // ---- segmented export and render cache (ADR-0024) ----
  const cacheDir = path.join(cfg.dataDir, RENDER_CACHE_DIR);
  let segmentsOpen = false;
  const segments: SegmentStore = new SegmentStore({
    dir: cacheDir, capBytes: cfg.renderCacheBytes, autoClear: cfg.renderCacheAutoClear, minFreeBytes: cfg.renderCacheMinFreeBytes,
    // index.sqlite and its WAL count as other bytes (usedBytes counts the segment files only); no walk without a ceiling
    // (while the store is being opened it trims, before `segments` exists: its directory is measured whole then)
    quota: () => { const quotaBytes = store.maxStorageBytes; if (!quotaBytes) return { quotaBytes, otherBytes: 0 }; const cache = segmentsOpen ? segments.status().usedBytes : dataDirBytes(cacheDir); return { quotaBytes, otherBytes: Math.max(0, dataDirBytes(cfg.dataDir) - cache) }; },
  });
  segmentsOpen = true;
  setStorageHooks(store, { reclaim: (n) => void segments.trim(n), purgeProject: (id) => void segments.purgeProject(id), status: () => segments.status() });
  // Privacy over speed (owner decision): a commit that changes a privacy region purges the project's segments in the same commit path.
  store.onPrivacyChange = (projectId, revision) => void segments.purgeProject(projectId, { revision });
  const envSource = { host, webDist: cfg.webDist, threads: cfg.segmentThreads, fontHash: (family: string) => exporter.fontHash(family) };
  let joinResult: { ok: true } | { ok: false; reason: string } | null = null;
  void incrementalAvailable().then((r) => { joinResult = r; }); // one tiny two-segment encode and join, about a second, at start
  // enabled: a cap above 0 and a join this ffmpeg can make exactly (unknown for the second the check takes: blockers say so)
  const cacheStatus = () => { const st = segments.status(); return { ...st, enabled: st.capBytes > 0 && joinResult?.ok !== false }; };
  const renderCache = createRenderCacheService({ store, exporter, segments, envSource, status: cacheStatus });
  exporter.incremental = { status: cacheStatus, join: () => joinResult };
  exporter.segmented = { store: segments, env: renderCache.env, keyOf: frameKeyFor, run: runSegmentedExport };
  // the command bar assistant (ADR-0027) and, wave 7, the LOCAL assistant: the loopback-only adapter (it contacts 127.0.0.1:<port> only
  // when the owner chose it and asks) and the compute lane; tests may pass their own (a labelled MOCK) in deps.assistant.local
  const assistantDeps: AssistantDeps = { ...(deps.assistant ?? { adapters: new Map(), endpoint: () => null }), lane, local: deps.assistant?.local !== undefined ? deps.assistant.local : createLlamaAdapter() };
  // open mode: standing warnings outside Capabilities for get_controls (D6 the assistant's unlisted host, I9 no upload cap)
  const assistantFiles = new AssistantFiles(cfg.dataDir, cfg.assistantHosts, cfg);
  const standingWarnings = () => [...assistantHostWarnings(cfg, assistantFiles.readConfig().config), ...uploadCapWarnings(cfg)];
  // «מאגר» / «ייבוא מקישור» (wave 8 sources; sources/runtime.ts): the services, the safe downloader and the source_fetch job
  const sources = createSourcesRuntime({ cfg, store, gov: governance, imports, ...(deps.sourcesTest ? { test: deps.sourcesTest } : {}) }, deps.sourcesOptions ?? {});
  // the agent's providers, shared by the in-editor agent and the describer of «מה יש בקליפ» (wave 8 understand, decision 1: one key store, one adapter set)
  const agentProviders = deps.agent?.providers ?? createAgentProviders(cfg.dataDir, ...(deps.agent?.adapters ? [deps.agent.adapters] : []));
  // «מה יש בקליפ» (wave 8 understand; understand/runtime.ts, W2): shots on import without a model; notes when a describer is chosen
  const understand = createUnderstandRuntime({ cfg, store, gov: governance, lane, derivatives, providers: agentProviders, ownerBudgetCents: () => autonomy.agentBudgetCents });
  // «פרסום» (wave 8 publish; publish/runtime.ts W1, publish/youtube.ts W2): one runtime for REST and MCP, and ONE PublishDeps shared by
  // the runtime and the YouTube adapter (one key store, one clock, the same labelled test seams). The product passes no test timing.
  const publishDeps: PublishDeps = { cfg, store, gov: governance, keys: new ConnectorKeyStore(cfg.dataDir), ...(deps.publishTest ? { test: deps.publishTest } : {}) };
  const publish = createPublishRuntime(publishDeps, createYoutubeAdapter(publishDeps));
  // «הצעות סאונד» (wave 8 sounddesign; soundDesign/runtime.ts W2): one runtime for REST and MCP
  const soundDesign = createSoundDesignRuntime({ store, gov: governance, dataDir: cfg.dataDir });
  // «הקלטה» (wave 8 capture; recordings/runtime.ts W1): the recording jobs, their parts and the adopt into the import queue
  const recordings = createRecordingsRuntime({ cfg, store, gov: governance, imports, ...(deps.recordingsTest ? { test: deps.recordingsTest } : {}) });
  // «יצירה» (wave 8 generate; generate/runtime.ts W1, transport.ts and the Gemini adapter W2): ONE runtime for REST and MCP; the key
  // is read per call, never kept
  const generate = createGenerateRuntime({ cfg, store, gov: governance, autonomy, adapters: deps.generateTest?.adapters ?? { gemini: createGeminiAdapter() }, transport: deps.generateTest?.transport ?? createGenerateTransport(), ...(deps.generateTest?.addressPolicy ? { addressPolicy: deps.generateTest.addressPolicy } : {}) });
  const mcp = createMcp(store, auth, exporter, capabilities, presence, governance, speech, derivatives, { autonomy, imports, renderCache, search, standingWarnings, sources, understand, publish, soundDesign, recordings, generate });
  // the in-editor agent «סוכן» (wave 8 autonomy Part 2): its loop calls MCP in process through serveAs (C9)
  const agentService = createAgentService({ store, gov: governance, mcp, providers: agentProviders, ...(deps.agent?.adapters ? { adapters: deps.agent.adapters } : {}),
    // Part 1 (autonomy.ts): the run's principal is stamped like any agent's, every step; the owner-or-open predicate; a switch to guarded stops open runs (C4); the owner-wide budget
    stamp: (p) => stampOpen(p, autonomy.mode), actsAsOwner, modeEvents: autonomy, ownerBudgetCents: () => autonomy.agentBudgetCents });
  mcp.bindAgent(agentService);
  // ---- «קליפ מקוד» (wave 8 motioncode, W1): the made browser (separate from the export browser), the made.render job and its runner ----
  const madeHost = new MadeHost();
  const made = createMadeRunner(store, new MadeJobs({ store, lane, host: madeHost }));
  // the generic cancel (REST /jobs/:id/cancel and MCP cancel_job) dispatches a made render to made.cancel (http.ts, mcp.ts bindMade)
  // ---- end made clips ----
  // ---- «מנועים» (wave 8 engines, W1): the engine.run job and its runner (engines/runner.ts); REST and MCP share it through createApp ----
  // the last step of a link import (engines/link.ts): imports.receive copies the file into storage before the run folder is removed
  const importLinkResult = createLinkImporter({ store, gov: governance, imports });
  const engines: EngineRuntime = createEngineRunner({ store, lane, cfg, importLink: importLinkResult,
    // the download limit of a link import: the sources setting within the upload limit in effect (core sourcesMaxBytes, as sources/runtime.ts)
    linkMaxBytes: () => { const cap = uploadCapFor(cfg); return sourcesMaxBytes(cfg.sourcesMaxBytes ?? readConnectorSettings(cfg.dataDir).sources.maxDownloadBytes, Number.isFinite(cap) ? cap : null); } });
  // ---- end engines ----
  const app = createApp(cfg, store, auth, exporter, capabilities, derivatives, presence, mcp, governance, backup, speech, { autonomy, standingWarnings, imports, door, pickup, renderCache, search, pictureModels, assistant: assistantDeps, renderHost: host, ...(deps.musicKits ? { musicKits: deps.musicKits } : {}), made, sources, understand, engines, publish, soundDesign, recordings, generate });
  const server = serve({ fetch: app.fetch, hostname: cfg.host, port: cfg.port });
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const bound = (server.address() as AddressInfo).port;
  if (cfg.port !== 0 && bound !== cfg.port) throw new Error('unexpected port');
  if (cfg.port === 0) { cfg.port = bound; url = `http://${cfg.host}:${bound}`; auth.bindPort(bound); } // everything derived from the port (Host/Origin allowlist, the render page URL, the links) uses the bound one
  // Crash recovery: publish any committed-but-unpublished events, restart interrupted jobs.
  store.drainOutbox();
  // Browser-route jobs belong to a tab: after a restart their lease is gone, so they are never re-run by the server exporter.
  for (const job of store.recoverJobs('export')) {
    if (job.input.route === 'browser') store.updateJob(job.id, { status: 'failed', stage: null, error: { code: 'lease_lost', message: 'the server restarted while a browser tab owned this export; start a new export', retryable: true } });
    else exporter.enqueue(job);
  }
  await capabilities.recover();
  imports.recover(); // after the capability jobs: an interrupted conversion takes the lane only once they are back in line
  sources.recover(); // after the imports (which removed src_* files of finished downloads): open downloads continue from their .part
  recordings.recover(); // «הקלטה» (C7): after the imports (which remove rec_* parts of finished takes); open takes continue, the idle limit re-armed
  generate.recover(); // «יצירה»: a request cut off by the restart is never sent again — sent and unanswered → its amount unknown (held), never sent → released
  publish.recover(); // «פרסום»: an upload continues from its stage JSON (a session file: bytes */LEN first, C17d); a folder publish starts a NEW folder
  recoverAnalysisJobs(store);
  recoverTrackingJobs(store, { derivatives });
  recoverStabiliseJobs(store, { derivatives }); // stabilisation (wave 7): run again from the start
  recoverMomentsJobs(store, { derivatives, lane });
  recoverStillsJobs(store, { derivatives, lane }); // «הפריים הכי חד» (wave 8 cover): measured again from the start
  speech.recover();
  derivatives.recover();
  search.recover(); // picture search scans cut off by the restart resume at the first file without a complete row (wave 7)
  // ---- command bar assistant (ADR-0027, W2): a request cut off by the restart is never sent again; failed submission_unknown,
  // its reservation released when nothing was sent, kept as unknown when the send had started ----
  recoverAssistantJobs(store, governance);
  // ---- end command bar assistant recovery ----
  recoverAgentRuns(agentService); // the in-editor agent: runs cut off by the restart resume by the resume rule (agent/contract.ts)
  made.recover(); // «קליפ מקוד»: a render cut off by the restart ends failed (made_restarted); it never resumes
  understand.recover(); // «מה יש בקליפ» (wave 8 understand): describe jobs cut off by the restart continue; described spans are not sent again
  await engines.recover(); // «מנועים»: a run cut off by the restart ends failed (engine_restarted), its group killed only when the pid's start time matches; never run again
  // open rows of job types no recovery above owns (jobRecovery.ts): ended with an honest reason instead of staying running for ever
  sweepUnrecoveredJobs(store);
  // leftovers of work killed with the process (tmpSweep.ts): after every recover, so open jobs keep theirs
  sweepStaleTmp(store.tmpDir, (store.db.prepare("SELECT id FROM jobs WHERE status IN ('queued','running','cancel-requested')").all() as { id: string }[]).map((r) => r.id));
  backup.start();
  return {
    url, ownerUrl: `${url}/?key=${auth.tokens.owner}`, cfg, store, auth, derivatives, governance, backup, imports, door, pickup, renderCache, made: { host: madeHost, runner: made }, sources, engines, publish, generate,
    async close() {
      await exporter.stop(); // first: an export rendering now is left open for the next start, not failed when the render host closes below
      (app as any).browserExport?.stop();
      await agentService.stop(); // the agent's steps in flight finish their write; its runs stay running for recover
      await understand.stop(); // a describe call in flight is aborted at its span; the job row stays running for recover()
      recordings.stop(); // «הקלטה»: idle timers let go; open takes stay running for recover()
      await mcp.close();
      await backup.stop();
      await capabilities.stop();
      await localTools.stop();
      await speech.stop();
      await stopTrackingJobs(store); // the rows stay running: they are tracked again after a restart
      await stopStabiliseJobs(store); // likewise: measured again after a restart
      await pictureModels.stop(); // a running eyes process is killed (wave 8 picmodels)
      await search.stop(); // picture search (wave 7): workers let go; a running scan's row stays running for recover()
      await stopStillsJobs(store); // likewise (wave 8 cover)
      await stopMomentsJobs(store); // likewise: measured again after a restart (cached files make it cheap)
      await pickup.stop(); // every pickup link closes ('shutdown'), answers in flight are cut and the pickup port is let go
      await door.stop(); // the code closes ('shutdown') and the second listener with it; uploads in flight are aborted
      await generate.stop(); // «יצירה»: a request in flight is cut; its row stays for recover() (unknown if it was being sent)
      await publish.stop(); // uploads and copies stop; their rows stay running for recover() (wave 8 publish)
      await sources.stop(); // downloads stop; their rows stay running and continue from the .part after a restart (wave 8 sources)
      await imports.stop(); // the running ffmpeg is killed; the rows stay running for recover()
      await derivatives.stop();
      // Stop accepting, then drop connections that are still open (event streams of pages that were not closed, idle keep-alives):
      // without this, shutdown waited for them indefinitely.
      await new Promise((r) => { server.close(r); (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.(); });
      await host.close();
      await made.stop(); // a running made render is stopped; its row stays for recover() (wave 8 motioncode)
      await engines.stop(); // running engines are killed (their process tree); their rows stay for recover() (wave 8 engines)
      await madeHost.close(); // the made browser
      store.onPrivacyChange = null;
      setStorageHooks(store, null);
      segments.close();
      closeLibraryService(cfg.dataDir); // the catalogue's index file and any build in progress (a restart rebuilds a cut one)
      store.close();
    },
  };
}
