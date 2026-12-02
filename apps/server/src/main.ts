import path from 'node:path';
import { startServer } from './index.ts';
import { openBrowserWanted, openOwnerLink } from './openBrowser.ts';
import { EXIT_START_REFUSED, onceClose, shutdownSignals, startFailureMessage } from './startup.ts';

let s: Awaited<ReturnType<typeof startServer>>;
try { s = await startServer(); } catch (e) {
  const words = startFailureMessage(e, Number(process.env.PF_PORT ?? 8787));
  if (!words) throw e;
  console.error(words);
  process.exit(EXIT_START_REFUSED); // start-pulseframe.cmd does not restart on this one
}
console.log(`PULSEFRAME Studio (local profile) listening on ${s.url}`);
console.log(`Editor (owner): ${s.ownerUrl}   <- open this link; it carries the owner key for this machine`);
for (const origin of s.cfg.extraOrigins) console.log(`Editor (owner) via ${origin}: ${origin}/?key=${s.auth.tokens.owner}`);
// PF_OPEN_BROWSER=1 (start-pulseframe.cmd sets it): open the owner link once the server listens; a failure is printed, never fatal
if (openBrowserWanted()) openOwnerLink(s.ownerUrl);
console.log(`Agent tokens: ${path.join(s.cfg.dataDir, 'tokens.json')}  |  MCP endpoint: ${s.url}/mcp`);
// Windows: a closed console window is SIGHUP and Ctrl+Break SIGBREAK (startup.ts); one close however many arrive
const closeOnce = onceClose(() => s.close(), (code) => process.exit(code));
for (const sig of shutdownSignals(process.platform)) process.on(sig, closeOnce);
