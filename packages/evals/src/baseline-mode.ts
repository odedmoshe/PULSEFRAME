/**
 * How a baseline script runs (`proof:trend-baseline`, `proof:phone-drop-baseline`): it CHECKS by default — compares what this
 * build makes with the committed reference and exits non-zero with a summary of the differences — and rewrites the reference
 * only with an explicit `--record`. `--check` is still accepted (callers such as proof:phone-drop P18 and proof:trend-light pass
 * it); passing both is refused, so a typo can never record by accident.
 */
export type BaselineMode = 'check' | 'record';

export function baselineMode(argv: readonly string[]): BaselineMode {
  const record = argv.includes('--record');
  if (record && argv.includes('--check')) throw new Error('pass either --record or --check, not both');
  return record ? 'record' : 'check';
}

/** The dotted paths at which two JSON values differ (for a diff summary), at most `limit` of them. */
export function jsonDiffPaths(a: unknown, b: unknown, limit = 40, at = ''): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, p: string): void => {
    if (out.length >= limit) return;
    const objX = x !== null && typeof x === 'object';
    const objY = y !== null && typeof y === 'object';
    if (objX && objY && Array.isArray(x) === Array.isArray(y)) {
      const keys = [...new Set([...Object.keys(x as object), ...Object.keys(y as object)])].sort();
      for (const k of keys) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], p ? `${p}.${k}` : k);
      return;
    }
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${p || '(root)'}: ${JSON.stringify(x)?.slice(0, 80)} -> ${JSON.stringify(y)?.slice(0, 80)}`);
  };
  walk(a, b, at);
  return out;
}
