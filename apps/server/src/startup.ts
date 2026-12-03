/**
 * The start-up and shutdown edges of `pnpm start` (main.ts), kept here so they are unit-tested (whole-system audit 2026-12-02,
 * Windows readiness; nothing here has run on Windows).
 *
 * - Shutdown signals: Ctrl+C is SIGINT everywhere. On Windows, closing the console window arrives as SIGHUP (Node maps
 *   CTRL_CLOSE_EVENT to it; Windows ends the process a few seconds later) and Ctrl+Break as SIGBREAK; without handlers both end
 *   the server at once, with jobs and the database never closed. SIGTERM is never delivered on Windows (process.kill there is an
 *   unconditional terminate), so it is listed for the other systems only.
 * - A port already in use (a second start-pulseframe.cmd window, or another program on 8787) is said in words with the way out,
 *   in Hebrew and English, instead of an unhandled-rejection stack.
 */
/**
 * Exit code of a start-up the owner must fix first (a port in use, no permission): start-pulseframe.cmd's restart loop does not
 * start again on it. A crash exits 1 (Node's default) and is restarted; a clean close exits 0 and is not.
 */
export const EXIT_START_REFUSED = 3;

export function shutdownSignals(platform: NodeJS.Platform): NodeJS.Signals[] {
  return platform === 'win32' ? ['SIGINT', 'SIGHUP', 'SIGBREAK'] : ['SIGINT', 'SIGTERM', 'SIGHUP'];
}

/** Words for a start-up failure the owner can fix, or null when it is something else (then the error itself is printed). */
export function startFailureMessage(e: unknown, port: number): string | null {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (code === 'EADDRINUSE') return [
    `הפורט ${port} כבר תפוס: כנראה העורך כבר פועל בחלון אחר. סגרו את החלון ההוא (Ctrl+C) או הפעילו עם פורט אחר: set PF_PORT=8790`,
    `Port ${port} is already in use: the editor is probably running in another window. Close that window (Ctrl+C), or start with another port: set PF_PORT=8790`,
  ].join('\n');
  if (code === 'EACCES') return [
    `אין הרשאה להאזין לפורט ${port}. בחרו פורט אחר: set PF_PORT=8790`,
    `No permission to listen on port ${port}. Choose another port: set PF_PORT=8790`,
  ].join('\n');
  return null;
}

/** Run `close` once however many signals arrive (a second Ctrl+C while closing does not start a second close). */
export function onceClose(close: () => Promise<void>, exit: (code: number) => void): () => void {
  let started = false;
  return () => {
    if (started) return;
    started = true;
    close().then(() => exit(0), (e) => { console.error(e); exit(1); });
  };
}
