/**
 * writeXmeml (wave 8 interchange, W2): hand-built IxTimelines (no reader needed). The XML is read back with a tiny test-only tag
 * reader (labelled: it understands only the flat elements this writer emits); the browser's DOMParser check is proof I9.
 */
import { describe, expect, it } from 'vitest';
import { InterchangeError, IxTimelineSchema, type IxClip, type IxTimeline } from './contract.ts';
import { writeXmeml, xmemlRate, XMEML_BUILT } from './xmemlWrite.ts';

const NTSC = { num: 30000, den: 1001 };
const f = (n: number, rate = NTSC) => ({ value: String(n * rate.den), timescale: rate.num });
const clip = (o: Partial<IxClip> & Pick<IxClip, 'at' | 'duration'>): IxClip => ({ kind: 'clip', name: 'a.mp4', media: 'm0', sourceIn: f(0), enabled: true, ...o });
const tl = (o: Partial<IxTimeline> = {}): IxTimeline => IxTimelineSchema.parse({
  name: 'Edit', rate: NTSC, gridRate: NTSC, markers: [],
  media: [{ ref: 'm0', name: 'a.mp4', availableStart: f(0), availableDuration: f(600), rate: NTSC }, { ref: 'm1', name: 'b.wav', availableStart: f(0), availableDuration: f(900) }],
  tracks: [], ...o,
});
/** TEST-ONLY reader: every <tag>text</tag> value in document order under each <clipitem>. */
const clipitems = (xml: string) => [...xml.matchAll(/<clipitem id="([^"]+)">([\s\S]*?)<\/clipitem>/g)].map((m) => {
  const body = m[2]!.replace(/<file id="[^"]+">[\s\S]*?<\/file>/, '').replace(/<link>[\s\S]*?<\/link>/g, '');
  const v = (t: string) => Number(new RegExp(`<${t}>(-?\\d+)</${t}>`).exec(body)?.[1]);
  const links = [...m[2]!.matchAll(/<link>\s*<linkclipref>([^<]+)<\/linkclipref>\s*<mediatype>(\w+)<\/mediatype>\s*<trackindex>(\d+)<\/trackindex>\s*<clipindex>(\d+)<\/clipindex>/g)].map((l) => `${l[1]}:${l[2]}:${l[3]}:${l[4]}`);
  return { id: m[1]!, start: v('start'), end: v('end'), in: v('in'), out: v('out'), links };
});

describe('writeXmeml', () => {
  it('is built', () => expect(XMEML_BUILT).toBe(true));

  it('states integer and n·1000/1001 rates, refuses others (rateUnsupported)', () => {
    expect(xmemlRate({ num: 30000, den: 1001 })).toEqual({ timebase: 30, ntsc: true });
    expect(xmemlRate({ num: 24000, den: 1001 })).toEqual({ timebase: 24, ntsc: true });
    expect(xmemlRate({ num: 50, den: 2 })).toEqual({ timebase: 25, ntsc: false });
    expect(xmemlRate({ num: 25, den: 2 })).toBeNull();
    let err: unknown;
    try { writeXmeml(tl({ rate: { num: 25, den: 2 }, gridRate: { num: 25, den: 2 } })); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(InterchangeError);
    expect({ key: (err as InterchangeError).key, arg: (err as InterchangeError).arg }).toEqual({ key: 'rateUnsupported', arg: '12.5' });
  });

  it('marker colours are not written (FCP7 markers carry none): one ix_xml_marker_color note with the count', () => {
    const { text, notes } = writeXmeml(tl({ markers: [{ at: f(3), label: 'a', color: 'red' }, { at: f(1), label: 'b', color: 'green' }] }));
    expect(text).not.toMatch(/<color>/);
    expect(notes.find((n) => n.code === 'ix_xml_marker_color')).toMatchObject({ level: 'dropped', count: 2, at: f(1) });
    expect(writeXmeml(tl()).notes.some((n) => n.code === 'ix_xml_marker_color')).toBe(false);
  });

  it('writes cuts, track order and frame counts at the sequence timebase; no <timecode>', () => {
    const { text, notes } = writeXmeml(tl({ tracks: [
      { kind: 'video', name: 'V1', enabled: true, items: [clip({ at: f(0), duration: f(30), sourceIn: f(10) }), clip({ at: f(45), duration: f(15), sourceIn: f(100) })] },
      { kind: 'video', name: 'V2', enabled: false, items: [clip({ at: f(5), duration: f(10) })] },
    ] }));
    expect(text).toContain('<timebase>30</timebase>');
    expect(text).toContain('<ntsc>TRUE</ntsc>');
    expect(text).not.toContain('<timecode>');
    expect(clipitems(text).map(({ start, end, in: i, out }) => [start, end, i, out])).toEqual([[0, 30, 10, 40], [45, 60, 100, 115], [5, 15, 0, 10]]);
    expect(text).toContain('<duration>60</duration>');
    // the second (upper) track is disabled
    expect([...text.matchAll(/<enabled>(TRUE|FALSE)<\/enabled>\s*<locked>/g)].map((m) => m[1])).toEqual(['TRUE', 'FALSE']);
    expect(notes).toEqual([]);
    // one <file> per media reference, later uses by id
    expect(text.match(/<file id="file-1">/g)?.length).toBe(1);
    expect(text.match(/<file id="file-1"\/>/g)?.length).toBe(2);
  });

  it('a dissolve is a Cross Dissolve transitionitem from the cut; the outgoing clip is extended over it', () => {
    const { text } = writeXmeml(tl({ tracks: [{ kind: 'video', name: 'V1', enabled: true, items: [
      clip({ at: f(0), duration: f(30) }),
      clip({ at: f(30), duration: f(30), sourceIn: f(200), transitionIn: { type: 'dissolve', inOffset: f(0), outOffset: f(12) } }),
    ] }] }));
    expect(text).toMatch(/<transitionitem>\s*<start>30<\/start>\s*<end>42<\/end>\s*<alignment>start<\/alignment>/);
    expect(text).toContain('<effectid>Cross Dissolve</effectid>');
    expect(clipitems(text).map(({ start, end, in: i, out }) => [start, end, i, out])).toEqual([[0, 42, 0, 42], [30, 60, 200, 230]]);
  });

  it('a centred transition (in+out offsets) is one dissolve of that length at the cut', () => {
    const { text } = writeXmeml(tl({ tracks: [{ kind: 'video', name: 'V1', enabled: true, items: [
      clip({ at: f(0), duration: f(30) }), clip({ at: f(30), duration: f(30), transitionIn: { type: 'other', name: 'push-left', inOffset: f(5), outOffset: f(5) } }),
    ] }] }));
    expect(text).toMatch(/<start>30<\/start>\s*<end>40<\/end>/);
  });

  it('links: every member lists every member with media type, track index and clip index', () => {
    const { text } = writeXmeml(tl({ tracks: [
      { kind: 'video', name: 'V1', enabled: true, items: [clip({ at: f(0), duration: f(10) }), clip({ at: f(10), duration: f(20), linkKey: 'L1' })] },
      { kind: 'audio', name: 'A1', enabled: true, items: [clip({ at: f(10), duration: f(20), linkKey: 'L1' })] },
    ] }));
    const items = clipitems(text);
    expect(items.map((c) => c.links)).toEqual([[], ['clipitem-2:video:1:2', 'clipitem-3:audio:1:1'], ['clipitem-2:video:1:2', 'clipitem-3:audio:1:1']]);
    expect(text).toContain('<sourcetrack>');
    // the file used on both kinds lists both
    expect(text).toMatch(/<media>\s*<video\/>\s*<audio\/>\s*<\/media>/);
  });

  it('speed, reverse, freeze, gain and audio crossfades are dropped with notes; the record cut stays', () => {
    const { text, notes } = writeXmeml(tl({ tracks: [
      { kind: 'video', name: 'V1', enabled: true, items: [clip({ at: f(0), duration: f(10), speed: { num: 2, den: 1 } }), clip({ at: f(10), duration: f(10), reverse: true }), clip({ at: f(20), duration: f(10), freeze: true })] },
      { kind: 'audio', name: 'A1', enabled: true, items: [clip({ media: 'm1', at: f(0), duration: f(10), gain: 0.5 }), clip({ media: 'm1', at: f(10), duration: f(10), transitionIn: { type: 'dissolve', inOffset: f(0), outOffset: f(4) } })] },
    ] }));
    expect(notes.map((n) => [n.code, n.level, n.count])).toEqual([
      ['ix_xml_speed_dropped', 'dropped', 2], ['ix_xml_freeze_dropped', 'dropped', 1], ['ix_xml_audio_dropped', 'dropped', 2],
    ]);
    expect(text).not.toContain('timeremap');
    expect(text).not.toContain('audiolevels');
    expect(clipitems(text).map((c) => [c.start, c.end])).toEqual([[0, 10], [10, 20], [20, 30], [0, 10], [10, 20]]);
  });

  it('a source time off the sequence grid is rounded half up with ix_source_rounded and the largest shift', () => {
    const r24 = { num: 24000, den: 1001 };
    // 1 frame at 23.976 = 1.25 frames at 29.97 → 1; 3 frames = 3.75 → 4
    const { text, notes } = writeXmeml(tl({ tracks: [{ kind: 'video', name: 'V1', enabled: true, items: [clip({ at: f(0), duration: f(10), sourceIn: f(1, r24) }), clip({ at: f(10), duration: f(10), sourceIn: f(3, r24) })] }] }));
    expect(clipitems(text).map((c) => c.in)).toEqual([1, 4]);
    const n = notes.find((x) => x.code === 'ix_source_rounded');
    expect(n).toMatchObject({ level: 'approximated', count: 2, detail: { clips: 2, maxShiftFrames: 0.25 } });
  });

  it('names are cleaned (C0, bidi overrides) and escaped; pathurl is the bare percent-encoded name', () => {
    const { text } = writeXmeml(tl({ name: 'A & B <x>', media: [{ ref: 'm0', name: 'קליפ 1&\u0007‮.mp4' }], tracks: [{ kind: 'video', name: 'V', enabled: true, items: [clip({ name: 'a\u0001"b"', at: f(0), duration: f(5) })] }], markers: [{ at: f(3), label: "mark's <1>", color: 'red' }] }));
    expect(text).toContain('<name>A &amp; B &lt;x&gt;</name>');
    expect(text).toContain('<name>a&quot;b&quot;</name>');
    expect(text).toContain(`<pathurl>${encodeURIComponent('קליפ 1&.mp4')}</pathurl>`);
    expect(text).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F‪-‮]/);
    expect(text).not.toContain('file://');
    expect(text).toMatch(/<marker>\s*<name>mark&apos;s &lt;1&gt;<\/name>\s*<comment><\/comment>\s*<in>3<\/in>\s*<out>-1<\/out>/);
  });

  it('an integer rate is ntsc FALSE; a still (no available range) writes the shown length as its duration', () => {
    const r25 = { num: 25, den: 1 };
    const { text } = writeXmeml(tl({ rate: r25, gridRate: r25, media: [{ ref: 'm0', name: 'p.png' }], tracks: [{ kind: 'video', name: 'V', enabled: true, items: [clip({ at: f(0, r25), duration: f(50, r25), sourceIn: f(0, r25) })] }] }));
    expect(text).toContain('<ntsc>FALSE</ntsc>');
    expect(text).toMatch(/<clipitem id="clipitem-1">\s*<name>a.mp4<\/name>\s*<enabled>TRUE<\/enabled>\s*<duration>50<\/duration>/);
  });
});
