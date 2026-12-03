/**
 * The start hub of an empty project lies over the stage, the inspector and the timeline (welcome.css). What it covers leaves the tab order
 * (visibility: hidden): round 2 of the visual audit found the transport and the inspector's tabs still reachable with Tab under the hub.
 * Also: a tab label longer than its share of a tab strip wraps instead of running into its neighbour (ds/primitives.css).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('what the start hub covers', () => {
  it('the timeline, the splitter, the inspector and the transport are hidden while the hub is shown', () => {
    const w = css('./welcome.css');
    for (const sel of ['> .timeline', '> [data-shell-slot=splitter]', '> .inspector', '> .stage > .transport']) expect(w, sel).toMatch(new RegExp(`\\.app:has\\(\\.welcome\\.pf-hub\\) ${sel.replace(/[.[\]=>]/g, (c) => `\\${c}`)}[^{]*\\{[^}]*visibility:\\s*hidden|\\.app:has\\(\\.welcome\\.pf-hub\\) ${sel.replace(/[.[\]=>]/g, (c) => `\\${c}`)},`));
  });
  it('tab labels wrap', () => {
    expect(css('../ds/primitives.css')).toMatch(/\.pf-tab-label \{[^}]*white-space:\s*normal/);
  });
});
