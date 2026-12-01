/**
 * Scopes for the Color workspace: an RGB histogram, a luma waveform and a vectorscope of the frame the preview is showing, with a few
 * numbers (darkest, brightest and average luma, and how much of the picture is crushed or clipped).
 * Read from the preview canvas itself — the same pixels export encodes (ADR-0005) — scaled down to 192 pixels wide, each
 * time the preview paints. Display only: nothing here changes the project.
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { useEditorState } from './store.ts';
import { gradeT } from './grade/grade.strings.ts';
import { SCOPE_TESTIDS as SID } from './grade/grade.testids.ts';
import { chromaOf, paradeOf, scopeThrottle, skinLineDeg, VEC_TARGETS, VEC_TARGET_RADIUS } from './grade/scopeMarks.ts';
import { readZebra, subscribeZebra, writeZebra } from './grade/zebraPref.ts';

const W = 192, HIST_H = 64, WAVE_H = 96, VEC = 128, PARADE_H = 96, PARADE_COLS = W / 3;
/** The channel colours of the histogram and the parade (the channel is also named in words beside each picture). */
const CHANNEL_COLOURS = ['#e0483c', '#3cc85a', '#4a82f0'] as const;
export interface ChannelStats { min: number; max: number; mean: number }
export interface ScopeStats { min: number; max: number; mean: number; crushedPct: number; clippedPct: number; saturationPct: number }

/** Histogram (three channels), luma waveform columns and summary numbers of RGBA pixels. Exported for tests. */
export function analyse(data: Uint8ClampedArray, width: number, height: number) {
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const wave = new Uint16Array(width * 256); // per column: how many pixels have each luma
  let min = 255, max = 0, sum = 0, crushed = 0, clipped = 0;
  const n = width * height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    hist[0]![r]!++; hist[1]![g]!++; hist[2]![b]!++;
    const luma = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b); // BT.709, on the encoded values
    wave[x * 256 + luma]!++;
    if (luma < min) min = luma;
    if (luma > max) max = luma;
    sum += luma;
    if (luma <= 4) crushed++;
    if (luma >= 251) clipped++;
  }
  // Vectorscope: where each pixel's colour lies on the Cb/Cr plane (BT.709, full range): hue is the angle, saturation the distance from the centre.
  const vec = new Uint16Array(VEC * VEC);
  let satSum = 0;
  const targetAt = VEC_TARGETS.map((tg) => chromaOf(tg.rgb[0], tg.rgb[1], tg.rgb[2]));
  const targets = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n * 4; i += 4) {
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const cb = (b - y) / 1.8556, cr = (r - y) / 1.5748; // each within ±127.5
    satSum += Math.hypot(cb, cr);
    for (let k = 0; k < 6; k++) if (Math.hypot(cb - targetAt[k]!.cb, cr - targetAt[k]!.cr) / 127.5 <= VEC_TARGET_RADIUS) targets[k]!++; // the 75 % colour-bar targets: pixels near each
    const px = Math.min(VEC - 1, Math.max(0, Math.round(VEC / 2 + (cb / 127.5) * (VEC / 2 - 1)))), py = Math.min(VEC - 1, Math.max(0, Math.round(VEC / 2 - (cr / 127.5) * (VEC / 2 - 1))));
    vec[py * VEC + px]!++;
  }
  const saturation = n ? Math.round((satSum / n / 127.5) * 1000) / 10 : 0; // average distance from grey, as a percentage of the largest possible
  const stats: ScopeStats = { min: n ? min : 0, max, mean: n ? Math.round((sum / n) * 10) / 10 : 0, crushedPct: n ? Math.round((crushed / n) * 1000) / 10 : 0, clippedPct: n ? Math.round((clipped / n) * 1000) / 10 : 0, saturationPct: saturation };
  const channels: ChannelStats[] = hist.map((h) => {
    let lo = 255, hi = 0, total = 0;
    for (let v = 0; v < 256; v++) if (h[v]) { lo = Math.min(lo, v); hi = Math.max(hi, v); total += v * h[v]!; }
    return { min: n ? lo : 0, max: hi, mean: n ? Math.round((total / n) * 10) / 10 : 0 };
  });
  return { hist, wave, vec, stats, targets, channels, parade: paradeOf(data, width, height) };
}

/** «R אדום · G ירוק · B כחול»: the channel letters with their words (colour is never the only carrier). */
const channelWords = (g: ReturnType<typeof gradeT>) => (['r', 'g', 'b'] as const).map((c) => `${c.toUpperCase()} ${g(`parade.${c}`)}`).join(' · ');

/** What the throttle is told: 'draft' whenever the picture is moving (data-playing, any size), else the preview's own quality. */
const moving = (preview: HTMLElement): string => (preview.dataset.playing === 'true' ? 'draft' : preview.dataset.quality ?? '');

export function Scopes() {
  const { t, state } = useEditorState();
  const g = gradeT(state.lang);
  const paradeRef = useRef<HTMLCanvasElement>(null);
  const [zebra, setZebra] = useState(readZebra);
  useEffect(() => subscribeZebra(setZebra), []);
  const histRef = useRef<HTMLCanvasElement>(null), waveRef = useRef<HTMLCanvasElement>(null), vecRef = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState<(ScopeStats & { frame: string; quality: string; count: number; targets: number[]; channels: ChannelStats[] }) | null>(null);
  useEffect(() => {
    const preview = document.querySelector<HTMLCanvasElement>('[data-testid=preview]');
    if (!preview) return;
    const small = document.createElement('canvas');
    const throttle = scopeThrottle();
    const draw = () => {
      if (!preview.width || !preview.height) return;
      const h = Math.max(1, Math.round((W * preview.height) / preview.width));
      small.width = W; small.height = h;
      const sctx = small.getContext('2d', { willReadFrequently: true })!;
      sctx.drawImage(preview, 0, 0, W, h);
      const { hist, wave, vec, stats: st, targets, channels, parade } = analyse(sctx.getImageData(0, 0, W, h).data, W, h);
      setStats({ ...st, frame: preview.dataset.frame ?? '', quality: preview.dataset.quality ?? '', count: throttle.count, targets, channels });
      const pc = paradeRef.current?.getContext('2d');
      if (pc) {
        // three panels side by side (red, green, blue), each 64 columns: three picture columns summed into each, brightness by count
        const img = pc.createImageData(W, PARADE_H);
        for (let c = 0; c < 3; c++) {
          const rgb = [c === 0 ? 224 : 0, c === 1 ? 200 : 0, c === 2 ? 240 : 0];
          for (let px = 0; px < PARADE_COLS; px++) for (let v = 0; v < 256; v++) {
            let count = 0;
            for (let k = 0; k < 3; k++) count += parade[(c * W + px * 3 + k) * 256 + v]!;
            if (!count) continue;
            const y = PARADE_H - 1 - Math.round((v / 255) * (PARADE_H - 1)), i = (y * W + c * PARADE_COLS + px) * 4, a = Math.min(255, 70 + count * 25);
            img.data[i] = rgb[0]!; img.data[i + 1] = rgb[1]!; img.data[i + 2] = rgb[2]!; img.data[i + 3] = Math.max(img.data[i + 3]!, a);
          }
        }
        pc.putImageData(img, 0, 0);
      }
      const hc = histRef.current?.getContext('2d'), wc = waveRef.current?.getContext('2d');
      if (hc) {
        hc.clearRect(0, 0, 256, HIST_H);
        hc.globalCompositeOperation = 'lighter';
        // the tallest bin of everything but the two ends sets the scale, so a black or white background does not flatten the rest
        let top = 1;
        for (const ch of hist) for (let v = 2; v < 254; v++) top = Math.max(top, ch[v]!);
        CHANNEL_COLOURS.forEach((colour, c) => {
          hc.fillStyle = colour;
          for (let v = 0; v < 256; v++) { const bar = Math.min(HIST_H, Math.round((hist[c]![v]! / top) * HIST_H)); if (bar) hc.fillRect(v, HIST_H - bar, 1, bar); }
        });
        hc.globalCompositeOperation = 'source-over';
      }
      if (wc) {
        const img = wc.createImageData(W, WAVE_H);
        for (let x = 0; x < W; x++) for (let v = 0; v < 256; v++) {
          const count = wave[x * 256 + v]!;
          if (!count) continue;
          const y = WAVE_H - 1 - Math.round((v / 255) * (WAVE_H - 1)), i = (y * W + x) * 4, a = Math.min(255, 60 + count * 40);
          img.data[i] = 120; img.data[i + 1] = 230; img.data[i + 2] = 200; img.data[i + 3] = Math.max(img.data[i + 3]!, a);
        }
        wc.putImageData(img, 0, 0);
      }
      const vc = vecRef.current?.getContext('2d');
      if (vc) {
        const img = vc.createImageData(VEC, VEC);
        for (let i = 0; i < VEC * VEC; i++) { const c = vec[i]!; if (!c) continue; img.data[i * 4] = 230; img.data[i * 4 + 1] = 230; img.data[i * 4 + 2] = 230; img.data[i * 4 + 3] = Math.min(255, 70 + c * 30); }
        vc.putImageData(img, 0, 0);
        // guides: the centre (grey) and the circle of three quarters saturation
        vc.strokeStyle = 'rgba(255,255,255,.25)';
        vc.beginPath(); vc.arc(VEC / 2, VEC / 2, (VEC / 2 - 1) * 0.75, 0, Math.PI * 2); vc.moveTo(VEC / 2 - 4, VEC / 2); vc.lineTo(VEC / 2 + 4, VEC / 2); vc.moveTo(VEC / 2, VEC / 2 - 4); vc.lineTo(VEC / 2, VEC / 2 + 4); vc.stroke();
        // the skin-tone line: a dashed guide from the centre to the edge at the angle the convention gives on these axes (drawn only; nothing is computed from it)
        const rad = (skinLineDeg() * Math.PI) / 180, edge = VEC / 2 - 1;
        vc.save(); vc.setLineDash([4, 3]); vc.strokeStyle = 'rgba(255,255,255,.6)';
        vc.beginPath(); vc.moveTo(VEC / 2, VEC / 2); vc.lineTo(VEC / 2 + Math.cos(rad) * edge, VEC / 2 - Math.sin(rad) * edge); vc.stroke(); vc.restore();
        // the six 75 % targets: a small box each at its place (the same Cb/Cr formula as the pixels), with its Latin letter
        vc.save(); vc.strokeStyle = 'rgba(255,255,255,.7)'; vc.fillStyle = 'rgba(255,255,255,.85)'; vc.font = '9px sans-serif'; vc.textBaseline = 'middle';
        for (const tg of VEC_TARGETS) {
          const { cb, cr } = chromaOf(tg.rgb[0], tg.rgb[1], tg.rgb[2]);
          const x = VEC / 2 + (cb / 127.5) * (VEC / 2 - 1), y = VEC / 2 - (cr / 127.5) * (VEC / 2 - 1);
          vc.strokeRect(Math.round(x) - 3.5, Math.round(y) - 3.5, 7, 7);
          vc.textAlign = x > VEC / 2 ? 'left' : 'right';
          vc.fillText(tg.letter, x + (x > VEC / 2 ? 6 : -6), y);
        }
        vc.restore();
      }
    };
    if (throttle.next(preview.dataset.frame ?? '', moving(preview))) draw();
    // the preview marks each painted frame on itself; redraw when that changes. While playing only every 6th CHANGE of the frame is analysed
    // (the fast picture, labelled); paused, every change is, at full quality, so the numbers are never stale
    const mo = new MutationObserver(() => { if (throttle.next(preview.dataset.frame ?? '', moving(preview))) draw(); });
    mo.observe(preview, { attributes: true, attributeFilter: ['data-frame', 'data-quality', 'width', 'height'] }); // data-playing is read, not observed: the pause's repaint (data-frame) is the one full pass
    return () => mo.disconnect();
  }, []);
  return (
    <fieldset className="scopes" data-testid="scopes" data-frame={stats?.frame} data-min={stats?.min} data-max={stats?.max} data-mean={stats?.mean} data-crushed={stats?.crushedPct} data-clipped={stats?.clippedPct} data-saturation={stats?.saturationPct} data-scope-count={stats?.count} data-quality={stats?.quality} data-targets={stats?.targets.join(',')}>
      <legend>{t('scopes.title')}</legend>
      <figure>
        <canvas ref={histRef} width={256} height={HIST_H} className="scope" role="img" aria-label={t('scopes.histogram')} data-testid="scope-histogram" />
        <figcaption className="muted">{t('scopes.histogram')}</figcaption>
        <p className="muted pf-help scope-legend" data-testid="scope-histogram-legend">{channelWords(g)}</p>
      </figure>
      <figure>
        <canvas ref={paradeRef} width={W} height={PARADE_H} className="scope" role="img" aria-label={g('parade.label')} data-testid={SID.parade} />
        <figcaption className="muted">{g('parade')}: {channelWords(g)}</figcaption>
        {stats && (
          <dl className="scope-stats scope-parade-stats" data-testid={SID.paradeStats}>
            {(['r', 'g', 'b'] as const).map((c, k) => (
              <Fragment key={c}>
                <dt>{g(`parade.${c}`)}</dt>
                <dd><bdi dir="ltr">{g('parade.min')} {stats.channels[k]!.min} · {g('parade.max')} {stats.channels[k]!.max} · {g('parade.mean')} {stats.channels[k]!.mean}</bdi></dd>
              </Fragment>
            ))}
          </dl>
        )}
      </figure>
      <figure>
        <canvas ref={waveRef} width={W} height={WAVE_H} className="scope" role="img" aria-label={t('scopes.waveform')} data-testid="scope-waveform" />
        <figcaption className="muted">{t('scopes.waveform')}</figcaption>
      </figure>
      <figure>
        <canvas ref={vecRef} width={VEC} height={VEC} className="scope vec" role="img" aria-label={t('scopes.vectorscope')} data-testid="scope-vectorscope" />
        <figcaption className="muted">{t('scopes.vectorscope')}</figcaption>
        <div className="muted pf-help scope-legend" data-testid={SID.vecLegend}>
          <span>{g('targets')}: <bdi dir="ltr">{g('targets.legend')}</bdi></span>
          <span>{g('skin')}</span>
        </div>
        <p className="muted pf-help" data-testid={SID.skinNote}>{g('skinNote')}</p>
      </figure>
      {stats && (
        <dl className="scope-stats">
          <dt>{t('scopes.range')}</dt><dd><bdi dir="ltr">{stats.min}–{stats.max}</bdi></dd>
          <dt>{t('scopes.mean')}</dt><dd><bdi dir="ltr">{stats.mean}</bdi></dd>
          <dt>{t('scopes.crushed')}</dt><dd><bdi dir="ltr">{stats.crushedPct}%</bdi></dd>
          <dt>{t('scopes.clipped')}</dt><dd><bdi dir="ltr">{stats.clippedPct}%</bdi></dd>
          <dt>{t('scopes.saturation')}</dt><dd><bdi dir="ltr">{stats.saturationPct}%</bdi></dd>
        </dl>
      )}
      <label className="scope-zebra">
        <input type="checkbox" data-testid={SID.zebraToggle} checked={zebra} onChange={(e) => writeZebra(e.target.checked)} aria-describedby="scope-zebra-note" />
        <span>{g('zebra')}</span>
      </label>
      <p className="muted pf-help" id="scope-zebra-note">{g('zebraNote')}. {g('zebraLegend')}. {g('zebraPaused')}.</p>
      <p className="muted pf-help">{t('scopes.note')}</p>
      {stats?.quality === 'draft' && <p className="muted pf-help" data-testid="scope-playing-note">{g('playing')}</p>}
      <p className="muted pf-help">{g('verdict')}</p>
    </fieldset>
  );
}
