// The prod kit: shot overlays (`motion.props.overlay`) checked by resolveStoryboard, `ink-lyrics.yaml` checked by
// validateProject and carried into the render props, and the renderer's pure helpers (tracked boxes, per-format
// props, the frame hold of a shot on twos, the cues of InkLyrics).
import { afterEach, describe, expect, it } from 'vitest';
import { cp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import {
  InkLyricsSchema,
  MOTION_PROP_KEYS,
  OVERLAY_COMPONENTS,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  motionPropsFor,
  resolvePropAnchor,
  resolveStoryboard,
  type ResolvedShot,
  type Timing,
} from '@coreslopper/core';
import { boxAt, boxToFrame, boxesOf, forFormat, formatIdOf, frameHoldOf, heldFrame } from '../packages/remotion/src/lib/prodkit.ts';
import { findPhrase, inkCues, keyTokens, leadWords } from '../packages/remotion/src/lib/inkLyrics.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { buildVideoProps } from '../packages/cli/src/render.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fixture } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

const timing: Timing = {
  version: 1,
  audio: { path: '', duration: 6, sampleRate: 48_000 },
  bpm: 120,
  beats: [0, 0.5, 1],
  downbeats: [0, 2],
  onsets: [0],
  energy: { hop: 512, fps: 10, values: [0.1, 0.9] },
  sections: [{ id: 'intro', label: 'Intro', start: 0, end: 6, confidence: 1, sources: ['fixture'] }],
  lines: [
    {
      id: 'l1',
      section: 'intro',
      start: 0.5,
      end: 2.6,
      text: 'Ship it (ship it) to prod',
      words: [
        { text: 'Ship', start: 0.5, end: 0.8 },
        { text: 'it', start: 0.8, end: 1 },
        { text: '(ship', start: 1, end: 1.2 },
        { text: 'it)', start: 1.2, end: 1.4 },
        { text: 'to', start: 1.6, end: 1.8 },
        { text: 'prod', start: 2, end: 2.6 },
      ],
    },
    { id: 'l2', section: 'intro', start: 3, end: 4.5, text: 'Not a number at all', words: [] },
  ],
  meta: { fixture: true },
};

const style = StyleBibleSchema.parse({
  name: 'Fixture',
  palette: { background: '#050510', primary: '#ff2a6d', accent: '#f9f002', text: '#f8f8ff', beetle_red: '#e3121b' },
  typography: { display: { family: 'Orbitron' }, body: { family: 'Space Grotesk' } },
});

function resolveShot(props: Record<string, unknown>, source: 'motion' | 'ai-clip' = 'ai-clip') {
  const storyboard = StoryboardSchema.parse({
    version: 1,
    shots: [
      {
        id: 'shot-004',
        section: 'intro',
        start: { type: 'section', id: 'intro' },
        end: { type: 'section', id: 'intro', edge: 'end' },
        source,
        description: 'fixture',
        ...(source === 'ai-clip' ? { prompts: { keyframe: 'k', video: 'v' }, asset: 'assets/clips/shot-004.mp4' } : {}),
        motion: { component: source === 'motion' ? 'TitleCard' : undefined, props },
      },
    ],
  });
  return resolveStoryboard(storyboard, timing, style, { version: 1, characters: [] }, 30);
}

function problem(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as Error).message;
  }
  throw new Error('expected a validation error');
}

describe('prod kit overlays', () => {
  it('accepts every overlay component with its documented props on a media shot', () => {
    const overlay = [
      { component: 'NeonSign', props: { lines: ['OPEN – NO REFUNDS', 'Forever'], flickerOn: true, secondLineAt: 1.2, noRefundsOut: { at: { type: 'line', id: 'l2' }, flicker: 3 } } },
      { component: 'BannerText', props: { sequence: [{ text: 'MOM', until: 0.9 }, { text: 'NaN', from: 0.9, color: 'beetle_red' }], box: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 } } },
      { component: 'BannerText', props: { text: 'DEPLOYING … 0 %', font: 'mono', fill: { from: 'start', to: 'end', draw: false } } },
      { component: 'ConflictMarkers', props: { from: { type: 'word', line: 'l1', index: 1 } } },
      { component: 'DashedNumber', props: { text: '404' } },
      { component: 'SpeechBubble', props: { text: 'works on mine', tip: { x: 0.3, y: 0.6 } } },
      { component: 'TicketType', props: { lines: ['l2'], previous: ['l1'], header: 'TICKET', pin: 'bottom', size: 0.08 } },
      { component: 'InkStamp', props: { text: 'Approved', color: 'accent', at: 0.3 } },
      { component: 'EndCard', props: { lines: ['Forever in prod'], disclosure: 'Video made with AI.' } },
    ];
    const resolved = resolveShot({ world: 'skin', onTwos: true, frameHold: 3, overlay });
    expect(resolved.shots[0]!.motion?.props.overlay).toHaveLength(9);
    expect(new Set(overlay.map((entry) => entry.component))).toEqual(new Set(OVERLAY_COMPONENTS));
  });

  it('accepts a tracked box list and per-format overrides', () => {
    const props = {
      boxes: [
        { t: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
        { t: 2, x: 0.3, y: 0.1, w: 0.2, h: 0.1 },
      ],
      formats: { '9x16': { box: { x: 0.45, y: 0.2, w: 0.1, h: 0.1 } }, '1x1': { size: 0.1 } },
      lines: ['l1'],
    };
    expect(resolveShot({ overlay: [{ component: 'TicketType', props }] }).shots).toHaveLength(1);
  });

  it('refuses an unknown component, an unknown key, a missing text, and an unknown format', () => {
    expect(problem(() => resolveShot({ overlay: [{ component: 'Billboard', props: {} }] }))).toContain('component must be one of NeonSign, BannerText');
    expect(problem(() => resolveShot({ overlay: [{ component: 'InkStamp', props: { text: 'x', angle: 4 } }] }))).toContain('unknown key "angle" for InkStamp');
    expect(problem(() => resolveShot({ overlay: [{ component: 'SpeechBubble', props: {} }] }))).toContain('motion.props.overlay.0.props.text');
    expect(problem(() => resolveShot({ overlay: [{ component: 'DashedNumber', props: { text: '404', formats: { '21x9': {} } } }] }))).toContain(
      'formats names "21x9"',
    );
    expect(problem(() => resolveShot({ overlay: [{ component: 'DashedNumber', props: { text: '404', formats: { '9x16': { size: 2 } } } }] }))).toContain(
      'unknown key "size" for DashedNumber',
    );
  });

  it('refuses box with boxes, a colour that is no style token, an unknown line, and an anchor that does not resolve', () => {
    const box = { x: 0, y: 0, w: 0.1, h: 0.1 };
    expect(problem(() => resolveShot({ overlay: [{ component: 'DashedNumber', props: { text: '1', box, boxes: [{ t: 0, ...box }] } }] }))).toContain('sets box and boxes');
    expect(problem(() => resolveShot({ overlay: [{ component: 'InkStamp', props: { text: 'x', color: 'teal' } }] }))).toContain('colour "teal"');
    expect(problem(() => resolveShot({ overlay: [{ component: 'TicketType', props: { lines: ['l9'] } }] }))).toContain('lyric line "l9"');
    expect(problem(() => resolveShot({ overlay: [{ component: 'InkStamp', props: { text: 'x', at: { type: 'line', id: 'l9' } } }] }))).toContain(
      'motion.props.overlay.0.props.at',
    );
  });

  it('checks the shot keys: world, frameHold, and the lyric gags', () => {
    expect(problem(() => resolveShot({ world: 'paper' }))).toContain('world must be real or skin');
    expect(problem(() => resolveShot({ onTwos: true, frameHold: 1 }))).toContain('frameHold must be at least 2');
    expect(problem(() => resolveShot({ lyrics: { gags: [{ line: 'l1', gag: 'explode' }] } }))).toContain('gag must be one of beetle-eats-word');
    expect(problem(() => resolveShot({ lyrics: { gags: [{ line: 'l7', gag: 'dashed-word', word: 'prod' }] } }))).toContain('lyric line "l7"');
    const warned = resolveShot({ frameHold: 3 });
    expect(warned.warnings.some((warning) => warning.includes('frameHold without onTwos'))).toBe(true);
  });

  it('keeps the shot keys out of a motion component\'s props, so a strict component schema accepts the shot', () => {
    const shot = { source: 'motion', motion: { component: 'KineticLyrics', props: { preset: 'rise', world: 'skin', onTwos: true, overlay: [] } } };
    expect(motionPropsFor(shot, 'KineticLyrics')).toEqual({ preset: 'rise' });
    expect(MOTION_PROP_KEYS.KineticLyrics).not.toContain('world');
  });
});

describe('prop anchors', () => {
  const shot = { startSeconds: 2, endSeconds: 5 };
  it('resolves seconds into the shot, start, end, and timing anchors', () => {
    expect(resolvePropAnchor(0.5, timing, shot)).toBe(2.5);
    expect(resolvePropAnchor('start', timing, shot)).toBe(2);
    expect(resolvePropAnchor('end', timing, shot)).toBe(5);
    expect(resolvePropAnchor({ type: 'word', line: 'l1', index: 5, edge: 'end' }, timing, shot)).toBe(2.6);
    expect(resolvePropAnchor({ type: 'line', id: 'l9' }, timing, shot)).toBeUndefined();
    expect(resolvePropAnchor('later', timing, shot)).toBeUndefined();
  });
});

describe('the prod kit renderer helpers', () => {
  it('holds frames on twos (or frameHold frames) only for a shot with onTwos', () => {
    expect([0, 1, 2, 3, 4, 5].map((frame) => heldFrame(frame))).toEqual([0, 0, 2, 2, 4, 4]);
    expect([0, 1, 2, 3, 4, 5, 6].map((frame) => heldFrame(frame, 3))).toEqual([0, 0, 0, 3, 3, 3, 6]);
    expect(heldFrame(7, 1)).toBe(7);
    expect(frameHoldOf({ motion: { props: {} } })).toBe(1);
    expect(frameHoldOf({ motion: { props: { onTwos: true } } })).toBe(2);
    expect(frameHoldOf({ motion: { props: { onTwos: true, frameHold: 4 } } })).toBe(4);
    expect(frameHoldOf({ motion: { props: { frameHold: 4 } } })).toBe(1);
  });

  it('interpolates a tracked box linearly and holds it outside the keys', () => {
    const boxes = boxesOf({ boxes: [{ t: 2, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, { t: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }] }, { x: 0, y: 0, w: 1, h: 1 });
    expect(boxes.map((box) => box.t)).toEqual([0, 2]);
    expect(boxAt(boxes, 1).x).toBeCloseTo(0.3);
    expect(boxAt(boxes, 1).y).toBeCloseTo(0.3);
    expect(boxAt(boxes, -1)).toMatchObject({ x: 0.1 });
    expect(boxAt(boxes, 9)).toMatchObject({ x: 0.5 });
    expect(boxesOf({}, { x: 0.2, y: 0.3, w: 0.4, h: 0.5 })).toEqual([{ t: 0, x: 0.2, y: 0.3, w: 0.4, h: 0.5 }]);
  });

  it('places a 16:9 source box in the master as is and in 9:16 on the cover crop around the focus', () => {
    const box = { x: 0.5, y: 0.5, w: 0.1, h: 0.1 };
    expect(boxToFrame(box, undefined, 1920, 1080)).toEqual({ x: 960, y: 540, w: 192, h: 108 });
    // 9:16: the source is 1920*3.333/1.777 wide on a 1080x1920 frame; centred, the centre stays in the centre.
    const centred = boxToFrame(box, undefined, 1080, 1920);
    expect(centred.x).toBeCloseTo(540);
    expect(centred.y).toBeCloseTo(960);
    // A focus on the left keeps the left edge of the source at the frame's left edge.
    expect(boxToFrame({ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0.5 }, 1080, 1920).x).toBeCloseTo(0);
    // The master ignores the focus.
    expect(boxToFrame(box, { x: 0, y: 0 }, 1920, 1080).x).toBe(960);
  });

  it('applies a format override only in its format, and its box replaces boxes', () => {
    const props = { boxes: [{ t: 0, x: 0, y: 0, w: 1, h: 1 }], size: 0.1, formats: { '9x16': { box: { x: 0.4, y: 0, w: 0.2, h: 0.2 } }, '1x1': { size: 0.2 } } };
    expect(formatIdOf(1920, 1080)).toBe('16x9');
    expect(formatIdOf(540, 960)).toBe('9x16');
    expect(formatIdOf(1080, 1350)).toBe('4x5');
    expect(forFormat(props, 1920, 1080)).toBe(props);
    const vertical = forFormat(props, 1080, 1920);
    expect(vertical.box).toEqual({ x: 0.4, y: 0, w: 0.2, h: 0.2 });
    expect(vertical.boxes).toBeUndefined();
    expect(forFormat(props, 1080, 1080)).toMatchObject({ size: 0.2, boxes: props.boxes });
  });
});

describe('InkLyrics cues', () => {
  function shotOf(id: string, start: number, end: number, props: Record<string, unknown> = {}): ResolvedShot {
    return {
      id,
      section: 'intro',
      start: { type: 'time', seconds: start },
      end: { type: 'time', seconds: end },
      source: 'ai-clip',
      description: 'fixture',
      camera: 'static',
      highlights: [],
      transition: { type: 'cut', duration: 0 },
      refs: { style: [], characters: [], sets: [], props: [], states: {} },
      motion: { props },
      startSeconds: start,
      endSeconds: end,
      startFrame: Math.round(start * 30),
      endFrame: Math.round(end * 30),
      durationInFrames: Math.round((end - start) * 30),
    } as ResolvedShot;
  }
  const config = InkLyricsSchema.parse({ version: 1, keyWords: ['prod', 'not a number'], replace: { Ship: 'SHIP' } });

  it('drops backing words, takes the lead words\' times, and the world of the shot the line starts in', () => {
    const shots = [shotOf('shot-001', 0, 2.8, { world: 'skin' }), shotOf('shot-002', 2.8, 6)];
    const cues = inkCues(timing, shots, config);
    expect(cues.map((cue) => cue.line)).toEqual(['l1', 'l2']);
    expect(cues[0]!.words.map((word) => word.text)).toEqual(['SHIP', 'it', 'to', 'prod']);
    expect(cues[0]!.words.map((word) => word.start)).toEqual([0.5, 0.8, 1.6, 2]);
    expect(cues[0]!.start).toBeCloseTo(0.44);
    // Ends `hold` after its last word, before the next line's lead.
    expect(cues[0]!.end).toBeCloseTo(2.9);
    expect(cues[0]!.world).toBe('skin');
    expect(cues[1]!.world).toBe('real');
    // l2 has no word timing: its words are spread over the line.
    expect(cues[1]!.words.map((word) => word.start)).toEqual([3, 3.3, 3.6, 3.9, 4.2].map((value) => expect.closeTo(value, 9)));
  });

  it('leaves out hidden lines and lines a TicketType types, and keeps a banner line until its handover shot', () => {
    const typed = [shotOf('shot-001', 0, 2.8, { lyrics: { gags: [{ line: 'l1', gag: 'ticket-type' }] } }), shotOf('shot-002', 2.8, 6)];
    expect(inkCues(timing, typed, config).map((cue) => cue.line)).toEqual(['l2']);
    expect(inkCues(timing, typed, { ...config, hide: ['l2'] })).toEqual([]);
    const banner = [
      shotOf('shot-001', 0, 2, { lyrics: { gags: [{ line: 'l2', gag: 'stays-and-becomes-banner' }] } }),
      shotOf('shot-002', 2, 5.5),
      shotOf('shot-003', 5.5, 6, { lyrics: { gags: [{ line: 'l2', gag: 'stays-and-becomes-banner' }] } }),
    ];
    expect(inkCues(timing, banner, config).find((cue) => cue.line === 'l2')!.end).toBe(5.5);
  });

  it("leaves out the lines of a music video's post-credits scene after the song's end (ADR 0063)", () => {
    const shots = [shotOf('shot-001', 0, 2.8), shotOf('shot-002', 2.8, 6)];
    // l2 starts at 3 s: with the song ending there, it is a line of the scene.
    expect(inkCues(timing, shots, config, 3).map((cue) => cue.line)).toEqual(['l1']);
    expect(inkCues(timing, shots, config, 6).map((cue) => cue.line)).toEqual(['l1', 'l2']);
  });

  it('finds key words, key phrases, and a phrase to replace', () => {
    const words = ['Not', 'a', 'number,', 'prods', 'it'].map((text, i) => ({ text, start: i, end: i + 1 }));
    expect([...keyTokens(words, config.keyWords)].sort()).toEqual([0, 1, 2, 3]);
    expect(findPhrase(words, 'a number')).toEqual([1, 2]);
    expect(findPhrase(words, 'not found')).toEqual([]);
    expect(leadWords([{ text: '(oh', start: 0, end: 1 }, { text: 'oh)', start: 1, end: 2 }, { text: 'yes', start: 2, end: 3 }]).map((word) => word.text)).toEqual(['yes']);
  });
});

describe('ink-lyrics.yaml in a project', () => {
  async function withInkLyrics(content: Record<string, unknown>): Promise<string> {
    const dir = await fixture();
    await writeFile(join(dir, 'ink-lyrics.yaml'), stringify(content));
    return dir;
  }

  it('is checked by validate and by the hook, naming an unknown line, shot, or key', async () => {
    let dir = await withInkLyrics({ version: 1, hide: ['l9'] });
    await expect(validateProject(dir, { write: false })).rejects.toThrow('ink-lyrics.yaml hide names lyric line "l9"');
    dir = await withInkLyrics({ version: 1, raise: { 'shot-099': 0.1 } });
    await expect(validateProject(dir, { write: false })).rejects.toThrow('ink-lyrics.yaml raise names shot "shot-099"');
    dir = await withInkLyrics({ version: 1, colour: 'red' });
    await expect(validateChangedFile(join(dir, 'ink-lyrics.yaml'))).rejects.toThrow(ValidationError);
    dir = await withInkLyrics({ version: 1, hide: ['l5'], raise: { 'shot-002': 0.1 }, keyWords: ['neon'] });
    expect(await validateChangedFile(join(dir, 'ink-lyrics.yaml'))).toBe('ink lyrics');
  });

  async function renderProps(dir: string) {
    const workspace = join(dir, '..', '..');
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'coreslopper' }));
    for (const folder of ['brand', 'config']) await cp(join(process.cwd(), folder), join(workspace, folder), { recursive: true });
    const cwd = process.cwd();
    process.chdir(workspace);
    try {
      return (await buildVideoProps({ projectDir: dir })).props;
    } finally {
      process.chdir(cwd);
    }
  }

  it('reaches the render props with its defaults; a project without it has none', async () => {
    const props = await renderProps(await withInkLyrics({ version: 1, keyWords: ['neon'] }));
    expect(props.inkLyrics).toEqual({ version: 1, keyWords: ['neon'], replace: {}, hide: [], raise: {}, shift: {}, lead: 0.06, hold: 0.5 });
    expect((await renderProps(await fixture())).inkLyrics).toBeUndefined();
  });
});
