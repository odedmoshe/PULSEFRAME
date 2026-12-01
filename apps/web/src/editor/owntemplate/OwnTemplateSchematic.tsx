/**
 * The drawn strip of an own template (wave 8 owntemplate; never a picture of the film): inline SVG, dir="ltr" like the timeline, blocks
 * proportional to the slot length, beat ticks and taller bar ticks, video and picture told by a pattern AND a text label (never colour
 * alone), title and look bars below. role="img" with the counts as its label. Theme tokens only (both themes). It reads the summary's
 * integers only: no clip, no text, no file.
 */
import { useId } from 'react';
import type { OwnTemplateSchematicProps } from './ownTemplate.contract.ts';
import { blockLabel, schematicGeometry, schematicLabel, say } from './ownTemplate.logic.ts';

const W = 480;
export function OwnTemplateSchematic({ lang, schematic, compact }: OwnTemplateSchematicProps) {
  const uid = useId().replace(/:/g, '');
  const g = schematicGeometry(schematic, W);
  const blockH = compact ? 22 : 34, barH = 6, tickTall = 8, tickShort = 4;
  const top = tickTall + 2;
  const barsTop = top + blockH + 4;
  const rows = (schematic.texts.length ? 1 : 0) + (schematic.looks.length ? 1 : 0);
  const H = barsTop + rows * (barH + 3) + 2;
  const label = schematicLabel(lang, schematic);
  const vid = `pf-own-v-${uid}`, img = `pf-own-i-${uid}`;
  return (
    <figure className={`pf-own-schematic${compact ? ' compact' : ''}`} dir="ltr" style={{ margin: 0 }}>
      <svg role="img" aria-label={label} data-testid="own-template-schematic" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={compact ? 40 : 64}>
        <defs>
          <pattern id={vid} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="pf-own-fill" /><line x1="0" y1="0" x2="0" y2="6" className="pf-own-stripe" strokeWidth="2" /></pattern>
          <pattern id={img} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" className="pf-own-fill" /><circle cx="3" cy="3" r="1.2" className="pf-own-dot" /></pattern>
        </defs>
        {g.ticks.map((t, i) => <line key={i} x1={t.x} x2={t.x} y1={0} y2={t.tall ? tickTall : tickShort} className="pf-own-tick" />)}
        {g.blocks.map((b) => (
          <g key={b.index}>
            <rect x={b.x + 0.5} y={top} width={Math.max(1, b.w - 1)} height={blockH} className="pf-own-block" fill={b.accept === 'video' ? `url(#${vid})` : b.accept === 'image' ? `url(#${img})` : undefined} />
            {b.w >= 34 && blockLabel(lang, b.accept) && <text x={b.x + 3} y={top + blockH - 4} className="pf-own-text" fontSize="9">{blockLabel(lang, b.accept)}</text>}
          </g>
        ))}
        {g.texts.map((b, i) => <rect key={`t${i}`} x={b.x} y={barsTop} width={b.w} height={barH} className="pf-own-title" />)}
        {g.looks.map((b, i) => <rect key={`l${i}`} x={b.x} y={barsTop + (g.texts.length ? barH + 3 : 0)} width={b.w} height={barH} className="pf-own-look" />)}
      </svg>
      {!compact && <figcaption className="muted pf-own-legend"><span>{say(lang, 'owntemplate.schematic.video')}: ///</span> <span>{say(lang, 'owntemplate.schematic.image')}: ···</span></figcaption>}
    </figure>
  );
}
