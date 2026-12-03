/** A dictionary sentence with placeholders; every number or time in it is isolated in <bdi dir="ltr"> (wave 8 qc). */
import { pieces } from './qc.logic.ts';

export function Say({ t, vars = {} }: { t: string; vars?: Record<string, string | number> }) {
  return <>{pieces(t, vars).map((p, i) => (p.num ? <bdi key={i} dir="ltr" className="num">{p.text}</bdi> : <span key={i}>{p.text}</span>))}</>;
}
