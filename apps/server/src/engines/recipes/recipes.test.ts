/**
 * The three built-in recipes (engines/recipes): each expands into a run request the core schema accepts, with the fields filled, the
 * sequence's frame and rate in a graph script, the ASS length from its last Dialogue line, the catalogue font staged (Heebo by default),
 * and every fact a problem in words. Pure: nothing runs here.
 */
import { describe, expect, it } from 'vitest';
import { EngineRunRequestSchema, type EngineRecipeRunRequest } from '@pulseframe/core';
import { assLastEndCentiseconds, ENGINE_RECIPES, expandRecipe, framesCovering, type RecipeContext } from './index.ts';

const ASSETS: Record<string, { kind: string; video?: unknown; audio?: unknown }> = {
  ast_cam: { kind: 'video', video: {}, audio: {} }, ast_song: { kind: 'audio', audio: {} }, ast_mute: { kind: 'video', video: {} }, ast_pic: { kind: 'image' },
};
const ctx: RecipeContext = { width: 1920, height: 1080, fps: { num: 30000, den: 1001 }, asset: (id) => ASSETS[id] };
const ASS = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:02.50,Default,,0,0,0,,שלום\nDialogue: 0,0:00:01.00,0:00:04.01,Default,,0,0,0,,עולם\n';
const run = (b: Partial<EngineRecipeRunRequest> & { recipe: EngineRecipeRunRequest['recipe'] }) => expandRecipe(b as EngineRecipeRunRequest, ctx)!;

describe('built-in recipes', () => {
  it('three recipes, each template a valid run request of the ffmpeg engine', () => {
    expect(ENGINE_RECIPES.map((r) => r.id)).toEqual(['engines.waveform', 'engines.ass', 'engines.denoise']);
    for (const r of ENGINE_RECIPES) {
      expect(r.engine).toBe('ffmpeg');
      expect(EngineRunRequestSchema.safeParse(r.request).success, r.id).toBe(true);
      expect(r.name.he && r.name.en && r.description.he && r.description.en).toBeTruthy();
    }
  });
  it('waveform: showwaves over the chosen sound, the sequence width and rate, the colour as 0xRRGGBB, an even height, transparent and as long as the sound', () => {
    const x = run({ recipe: { id: 'engines.waveform', values: { colour: '#ff8800', height: '201' } }, inputs: { sound: { assetId: 'ast_song' } }, then: { place: { start: { value: '0', timescale: 1 } } } });
    expect(x.problems).toEqual([]);
    expect(x.recipe).toEqual({ id: 'engines.waveform', version: 1 });
    expect(x.request.script).toBe('[0:a]aformat=channel_layouts=mono,showwaves=s=1920x202:mode=cline:rate=30000/1001:colors=0xFF8800,format=yuva420p[wave]');
    expect(x.request.inputs).toEqual({ sound: { assetId: 'ast_song' } });
    expect(x.request.outputs).toEqual([{ name: 'wave', kind: 'video', ext: 'webm', expect: { alpha: true, sameLengthAs: 'sound' } }]);
    expect(x.request.recipe).toEqual({ id: 'engines.waveform', values: { colour: '#ff8800', height: '201' } });
    expect(x.request.then).toEqual({ place: { start: { value: '0', timescale: 1 } } });
    expect(EngineRunRequestSchema.safeParse(x.request).success).toBe(true);
    // a camera file with sound is a sound input too; defaults fill the fields
    const d = run({ recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: 'ast_cam' } } });
    expect(d.problems).toEqual([]);
    expect(d.request.script).toContain('colors=0xFFFFFF');
  });
  it('ASS: the pasted file as in/subs.ass, ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts on a transparent canvas, Heebo staged, frames from the last Dialogue end (rounded up)', () => {
    const x = run({ recipe: { id: 'engines.ass', values: {} }, text: ASS });
    expect(x.problems).toEqual([]);
    expect(x.request.script).toContain('ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts');
    expect(x.request.script).toContain('color=c=black@0.0:s=1920x1080:r=30000/1001');
    const frames = framesCovering(401, ctx.fps);
    expect(frames).toBe(121); // 4.01 s × 30000/1001 = 120.18… → 121
    expect(x.request.script).toContain(`trim=end_frame=${frames}`);
    expect(x.request.inputs).toEqual({ subs: { text: ASS, ext: 'ass' }, font: { font: 'Heebo' } });
    expect(x.request.outputs).toEqual([{ name: 'captions', kind: 'video', ext: 'webm', expect: { alpha: true, frames } }]);
    expect(EngineRunRequestSchema.safeParse(x.request).success).toBe(true);
    expect(run({ recipe: { id: 'engines.ass', values: { font: 'Rubik' } }, text: ASS }).request.inputs!.font).toEqual({ font: 'Rubik' });
  });
  it('denoise: an argv hqdn3d copy of the chosen video with its sound copied; then.replaceClipId passes through', () => {
    const x = run({ recipe: { id: 'engines.denoise', values: { strength: '6' } }, inputs: { clip: { assetId: 'ast_cam' } }, then: { replaceClipId: 'clp_1' } });
    expect(x.problems).toEqual([]);
    expect(x.request.mode).toBe('argv');
    expect(x.request.args).toEqual(['-hide_banner', '-nostdin', '-i', '{in:clip}', '-map', '0:v:0', '-map', '0:a?', '-vf', 'hqdn3d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'copy', '{out:clean}']);
    expect(x.request.outputs).toEqual([{ name: 'clean', kind: 'video', ext: 'mp4', expect: { sameLengthAs: 'clip' } }]);
    expect(x.request.then).toEqual({ replaceClipId: 'clp_1' });
  });
  it('facts are problems in words: an unknown recipe is null; unknown field, bad colour, number out of range, a font not in the catalogue, a missing or wrong input, a missing or unwanted text', () => {
    expect(expandRecipe({ recipe: { id: 'engines.nope', values: {} } }, ctx)).toBeNull();
    expect(run({ recipe: { id: 'engines.waveform', values: { colour: 'red', size: '1' } }, inputs: { sound: { assetId: 'ast_mute' } } }).problems).toEqual([
      'the recipe engines.waveform has no field size', 'the field colour needs a colour as #RRGGBB, not "red"', 'the input sound needs a file with sound; ast_mute has none',
    ]);
    expect(run({ recipe: { id: 'engines.waveform', values: { height: '9999' } } }).problems).toEqual(['the field height needs a number from 16 to 2160, not "9999"', 'the recipe engines.waveform needs the file input sound (audio)']);
    expect(run({ recipe: { id: 'engines.ass', values: { font: 'Comic Sans' } }, text: ASS }).problems[0]).toMatch(/not in the catalogue/);
    expect(run({ recipe: { id: 'engines.ass', values: {} } }).problems).toContain('the recipe engines.ass needs its text (the ASS file) in "text"');
    expect(run({ recipe: { id: 'engines.ass', values: {} }, text: 'no events' }).problems[0]).toMatch(/no Dialogue line/);
    expect(run({ recipe: { id: 'engines.denoise', values: {} }, inputs: { clip: { assetId: 'ast_none' } }, text: 'x' }).problems).toEqual([
      'the input clip names ast_none, which is not a file of this project (engine_unknown_input)', 'the recipe engines.denoise takes no text',
    ]);
    expect(run({ recipe: { id: 'engines.denoise', values: {} }, inputs: { clip: { assetId: 'ast_song' } } }).problems).toEqual(['the input clip needs a video file; ast_song is audio']);
  });
  it('the ASS end time reader: the latest end of any Dialogue line, in centiseconds', () => {
    expect(assLastEndCentiseconds(ASS)).toBe(401);
    expect(assLastEndCentiseconds('Dialogue: 0,1:02:03.04,1:02:05.06,Default,,0,0,0,,x')).toBe(((1 * 60 + 2) * 60 + 5) * 100 + 6);
    expect(assLastEndCentiseconds('Comment: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,x')).toBeNull();
  });
});
