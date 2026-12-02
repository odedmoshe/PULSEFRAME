/**
 * Test support (audit 2026-12-02, X1): how much slower than its own CPU time this process runs right now. A fixed busy loop is timed
 * by the wall clock and by process.cpuUsage(); their ratio is 1 on an idle machine and grows with the other programs' share of the
 * CPUs. A wall-clock performance gate divided by it keeps its strictness on an idle machine and stops failing on a shared one.
 * Labelled: used by tests only.
 */
export function cpuStretch(cpuMs = 100): number {
  const c0 = process.cpuUsage(), t0 = performance.now();
  let x = 0, spent = 0;
  while (spent < cpuMs) { for (let i = 0; i < 100_000; i++) x += i & 7; const c = process.cpuUsage(c0); spent = (c.user + c.system) / 1000; }
  const wall = performance.now() - t0;
  if (x < 0) throw new Error('unreachable'); // keeps the loop from being optimised away
  return Math.max(1, wall / spent);
}

/**
 * The event-loop delay on CPU time: a 10 ms timer notes how much CPU this process spent since its last turn, less the 10 ms it waited.
 * On an idle machine that is what monitorEventLoopDelay reports (the CPU of the longest stretch that did not yield); on a shared one
 * it leaves out the time the process waited for a CPU, which the wall-clock delay counts. stop() gives the largest, in ms.
 */
export function cpuLoopDelay(intervalMs = 10): { stop(): number; percentile(p: number): number } {
  let last = process.cpuUsage(), lastAt = performance.now(), max = 0, on = true;
  const all: number[] = [];
  const tick = () => {
    if (!on) return;
    const c = process.cpuUsage(last), now = performance.now();
    // only the CPU beyond the wait: never more than the wall time that passed
    const over = Math.min((c.user + c.system) / 1000, now - lastAt) - intervalMs;
    if (over > max) max = over;
    all.push(Math.max(0, over));
    last = process.cpuUsage(); lastAt = performance.now();
    setTimeout(tick, intervalMs);
  };
  setTimeout(tick, intervalMs);
  return {
    stop() { on = false; return Math.max(0, max); },
    /** The p-th percentile of the delays seen (after stop). */
    percentile(p: number) { const v = [...all].sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.ceil((p / 100) * v.length) - 1)]! : 0; },
  };
}
