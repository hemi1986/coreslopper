import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { CharacterBibleSchema, StyleBibleSchema, ValidationError, loadProject, saveState, takeSource, type ScriptLine } from '@coreslopper/core';
import { createProject } from '../packages/cli/src/new-project.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { textHash } from '../packages/cli/src/takes.ts';
import { measureLoudness } from '../packages/cli/src/episode-track.ts';
import { postCreditsTrack } from '../packages/cli/src/post-credits-track.ts';
import { buildVideoProps, joinAndMux, renderArtifactKeys, renderInputsHash, renderProject, soundtrack } from '../packages/cli/src/render.ts';
import { buildRelease } from '../packages/cli/src/release.ts';
import { fakeDeps } from './helpers/release-fixture.ts';
import { cutShort } from '../packages/cli/src/short.ts';
import { contactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { productionDetail } from '../packages/cli/src/board-production.ts';

// ST-099: every render of a music video plays its post-credits scene after the song (ADR 0063).

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  process.chdir(root);
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/**
 * The tests that run ffmpeg build, encode and measure three minutes of real audio (ST-099's render takes about 20 s on an idle
 * machine). That is CPU work with nothing to await instead, so under a loaded full run it outgrows the suite's 30 s: these
 * describes get more time. Raised as a last resort; a shorter song would change the scenarios' numbers.
 */
const FFMPEG_TIMEOUT = { timeout: 120_000 };

function hasFfmpeg(): boolean {
  try {
    resolveBinary('ffmpeg');
    resolveBinary('ffprobe');
    return true;
  } catch {
    return false;
  }
}

function ffmpeg(args: string[]): void {
  execFileSync(resolveBinary('ffmpeg'), ['-y', '-v', 'error', ...args]);
}

function seconds(file: string, stream?: 'a' | 'v'): number {
  const entries = stream ? ['-select_streams', `${stream}:0`, '-show_entries', 'stream=duration'] : ['-show_entries', 'format=duration'];
  return Number(execFileSync(resolveBinary('ffprobe'), ['-v', 'error', ...entries, '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
}

/** Integrated loudness of a span of a file in LUFS; not finite for silence. */
function loudnessBetween(file: string, from: number, to: number): number {
  return measureLoudness(file, 0, `atrim=${from}:${to}`).lufs;
}

/** A stereo song of 180 seconds, a 220 Hz tone, made once for every test. */
let songCache: string | undefined;
function songWav(): string {
  if (songCache) return songCache;
  const dir = execFileSync('mktemp', ['-d', join(tmpdir(), 'coreslopper-song-XXXXXX')], { encoding: 'utf8' }).trim();
  songCache = join(dir, 'song.wav');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=180', '-ac', '2', '-af', 'volume=-12dB', songCache]);
  return songCache;
}
afterAll(async () => {
  if (songCache) await rm(join(songCache, '..'), { recursive: true, force: true });
});

const SONG_TIMING = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 180, sampleRate: 48_000 },
  bpm: 120,
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 93.75, values: [0] },
  sections: [
    { id: 'verse-1', label: 'Verse 1', start: 0, end: 90 },
    { id: 'chorus', label: 'Chorus', start: 90, end: 180 },
  ],
  lines: [],
  meta: {},
};

/** Knocks for 4 seconds, 4 seconds of silence, then a door slam for 4 seconds: a scene of 12 seconds. */
const KNOCK_WAIT_SLAM: ScriptLine[] = [
  { id: 'knock', kind: 'sfx', prompt: 'knocks on a door', duration: 4 } as ScriptLine,
  { id: 'wait', kind: 'pause', duration: 4 } as ScriptLine,
  { id: 'slam', kind: 'sfx', prompt: 'a door slams', duration: 4 } as ScriptLine,
];

const shot = (id: string, section: string, from: string, to: string) => ({
  id,
  section,
  start: { type: 'section', id: from, edge: 'start' },
  end: { type: 'section', id: to, edge: 'end' },
  source: 'motion',
  description: 'A title card.',
  motion: { component: 'TitleCard' },
});

/** The storyboard over the song alone, and the one that runs on into the scene "after". */
const SONG_ONLY = [shot('shot-001', 'verse-1', 'verse-1', 'chorus')];
const SONG_AND_SCENE = [...SONG_ONLY, shot('shot-002', 'after', 'after', 'after')];

async function writeStoryboard(projectDir: string, shots: unknown[]): Promise<void> {
  await writeFile(join(projectDir, 'storyboard.yaml'), stringify({ version: 1, shots }));
}

/**
 * The post-credits scene "after" as the hook accepts it, with a current take
 * for every sound line: a tone of `frequency` Hz and the line's length.
 */
async function scene(projectDir: string, lines: ScriptLine[], frequency = 440): Promise<void> {
  await writeFile(
    join(projectDir, 'script.yaml'),
    stringify({ version: 1, scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back for her keys.', lines }] }),
  );
  await validateChangedFile(join(projectDir, 'script.yaml'));
  const registry: Record<string, unknown> = {};
  for (const line of lines) {
    if (line.kind === 'pause') continue;
    const length = (line as { duration: number }).duration;
    ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=${frequency}:sample_rate=48000:duration=${length}`, '-ac', '1', join(projectDir, 'audio', 'lines', `${line.id}.wav`)]);
    registry[line.id] = { source: 'imported', duration: length, text_hash: textHash(takeSource(line)) };
  }
  await writeFile(join(projectDir, 'takes.json'), JSON.stringify({ version: 1, takes: registry, ambience: {} }));
}

async function buildTrack(projectDir: string): Promise<void> {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await postCreditsTrack(projectDir);
  vi.restoreAllMocks();
}

/**
 * The music video "neon-rain" in its own workspace – a song of 180 seconds, its
 * 12-second post-credits track built (unless `withScene` is false), and a
 * storyboard of `shots` – with the workspace as the working directory, so its
 * files are the render's public files.
 */
async function neonRain(shots: unknown[], { withScene = true }: { withScene?: boolean } = {}): Promise<string> {
  const workspace = await mkdtemp(join(tmpdir(), 'coreslopper-post-credits-render-'));
  temporary.push(workspace);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(workspace, folder), { recursive: true });
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  // The repository's ffmpeg, for the commands that look for it under the workspace.
  if (existsSync(join(root, '.tools'))) await symlink(join(root, '.tools'), join(workspace, '.tools'), 'dir');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const projectDir = await createProject({ root: workspace, slug: 'neon-rain', budget: 10 });
  vi.restoreAllMocks();
  await mkdir(join(projectDir, 'audio', 'lines'), { recursive: true });
  await copyFile(songWav(), join(projectDir, 'audio', 'song.wav'));
  await writeFile(join(projectDir, 'timing.json'), `${JSON.stringify(SONG_TIMING, null, 2)}\n`);
  await writeFile(join(projectDir, 'style.yaml'), stringify(StyleBibleSchema.parse({ name: 'neon', palette: { background: '#101010', text: '#ffffff' }, typography: {} })));
  await writeFile(join(projectDir, 'characters.yaml'), stringify(CharacterBibleSchema.parse({ version: 1, characters: [] })));
  if (withScene) {
    await scene(projectDir, KNOCK_WAIT_SLAM);
    await buildTrack(projectDir);
  }
  await writeStoryboard(projectDir, shots);
  // A finished storyboard (ST-133): without Short openers it only warns.
  const loaded = await loadProject(projectDir);
  loaded.state.stages.storyboard = { status: 'done', outputs: [], attempts: 1 };
  await saveState(loaded.paths.state, loaded.state);
  process.chdir(workspace);
  return projectDir;
}

describe.skipIf(!hasFfmpeg())('the render of a music video with a post-credits scene', FFMPEG_TIMEOUT, () => {
  it('ST-099: The render plays the scene after the song', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);

    const { props } = await buildVideoProps({ projectDir, requireAudio: true });
    expect(props.durationInFrames).toBe(192 * props.fps);
    expect(props.postCredits).toEqual({ src: 'projects/neon-rain/audio/post-credits.wav', fromFrame: 180 * props.fps });

    // The segments as Remotion renders them, muted: a black picture of the whole video.
    const work = join(projectDir, '..', '..', '.cache', 'render', 'test');
    await mkdir(work, { recursive: true });
    const segment = join(work, 'seg-0.mp4');
    ffmpeg(['-f', 'lavfi', '-i', `color=c=black:s=64x36:r=${props.fps}`, '-frames:v', String(props.durationInFrames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', segment]);
    const output = join(projectDir, 'renders', '16x9.mp4');
    await joinAndMux({ segmentFiles: [segment], workDir: work, props, root: process.cwd(), first: 0, last: props.durationInFrames - 1, output });

    expect(seconds(output)).toBeCloseTo(192, 1);
    expect(seconds(output, 'a')).toBeCloseTo(192, 1);
    // The song up to 180 s, then the track: knocks, the pause, the slam.
    expect(loudnessBetween(output, 170, 179.5)).toBeGreaterThan(-50);
    expect(loudnessBetween(output, 180.5, 183.5)).toBeGreaterThan(-50);
    expect(loudnessBetween(output, 184.5, 187.5)).not.toBeGreaterThan(-70);
    expect(loudnessBetween(output, 188.5, 191.5)).toBeGreaterThan(-50);
  });

  it('ST-099: A storyboard that ends with the song is refused', async () => {
    const projectDir = await neonRain(SONG_ONLY);

    const error = await renderProject({ projectDir, requireAudio: true }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toMatch(/[Ss]toryboard ends at 180\.000 s.*the video ends at 192\.000 s/);
  });

  it('ST-099: A changed scene makes the render stale', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    // The master as the render recorded it.
    const { props } = await buildVideoProps({ projectDir, format: '16x9' });
    await mkdir(join(projectDir, 'renders'), { recursive: true });
    await writeFile(join(projectDir, 'renders', '16x9.mp4'), 'the master');
    const project = await loadProject(projectDir);
    const keys = renderArtifactKeys('renders/16x9.mp4');
    project.state.artifacts[keys.inputs] = await renderInputsHash(props);
    await saveState(project.paths.state, project.state);

    // The door is now kicked shut: the hook records the changed line, its new take sounds different,
    // and the track is built again – with the same timing, so only the track's sound tells the scenes apart.
    await scene(projectDir, [KNOCK_WAIT_SLAM[0]!, KNOCK_WAIT_SLAM[1]!, { ...KNOCK_WAIT_SLAM[2]!, prompt: 'a door is kicked shut' } as ScriptLine], 660);
    await buildTrack(projectDir);
    await writeStoryboard(projectDir, SONG_AND_SCENE);

    // Fake media tools; the inputs hash is release's own, from the render's props.
    const { inputsHash: _fake, ...deps } = fakeDeps();
    await buildRelease({ projectDir, root: process.cwd(), stills: false, deps });

    expect(deps.renders).toContain('16x9');
  });
});

/** Record the 16x9 master of `projectDir` as the render would: its file and its inputs hash. */
async function recordMaster(projectDir: string): Promise<void> {
  const { props } = await buildVideoProps({ projectDir, format: '16x9' });
  await mkdir(join(projectDir, 'renders'), { recursive: true });
  await writeFile(join(projectDir, 'renders', '16x9.mp4'), 'the master');
  const project = await loadProject(projectDir);
  project.state.artifacts[renderArtifactKeys('renders/16x9.mp4').inputs] = await renderInputsHash(props);
  await saveState(project.paths.state, project.state);
}

describe.skipIf(!hasFfmpeg())('the release of a recorded master and its post-credits scene', FFMPEG_TIMEOUT, () => {
  it('lists a master whose scene changed after its track was built as a TODO that quotes the refusal', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    await recordMaster(projectDir);
    // The hook records a changed scene; its track is not built again yet.
    await scene(projectDir, [KNOCK_WAIT_SLAM[0]!, KNOCK_WAIT_SLAM[2]!]);

    // Fake media tools; the inputs hash is release's own, from the render's props.
    const { inputsHash: _fake, ...deps } = fakeDeps();
    const result = await buildRelease({ projectDir, root: process.cwd(), stills: false, render: false, deps });

    // The render's own refusal, word for word.
    const refusal = await buildVideoProps({ projectDir, format: '16x9' }).catch((caught: unknown) => caught);
    expect(refusal).toBeInstanceOf(ValidationError);
    const todo = result.todos.find((entry) => entry.startsWith('renders/16x9.mp4'));
    expect(todo).toContain(`renders/16x9.mp4 is not current: the render refuses its inputs (${(refusal as Error).message})`);
    expect(result.manifest.files.map((file) => file.path)).not.toContain('video/neon-rain-16x9.mp4');
    expect(deps.renders).toEqual([]);
  });

  it('keeps a master whose inputs are unchanged current', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    await recordMaster(projectDir);

    const { inputsHash: _fake, ...deps } = fakeDeps();
    const result = await buildRelease({ projectDir, root: process.cwd(), stills: false, render: false, deps });

    expect(result.todos.filter((entry) => entry.startsWith('renders/16x9.mp4'))).toEqual([]);
    expect(result.manifest.files.map((file) => file.path)).toContain('video/neon-rain-16x9.mp4');
    expect(deps.renders).toEqual([]);
  });
});

describe.skipIf(!hasFfmpeg())('a post-credits scene without its track', FFMPEG_TIMEOUT, () => {
  it('is refused before the render, so no render leaves the scene out', async () => {
    const projectDir = await neonRain(SONG_ONLY);
    // The hook records a changed scene; its track is not built again yet.
    await scene(projectDir, [KNOCK_WAIT_SLAM[0]!, KNOCK_WAIT_SLAM[2]!]);
    // Recording the scene resets the stages after it; the storyboard is still the finished one (ST-133).
    const loaded = await loadProject(projectDir);
    loaded.state.stages.storyboard = { status: 'done', outputs: [], attempts: 1 };
    await saveState(loaded.paths.state, loaded.state);

    await expect(buildVideoProps({ projectDir })).rejects.toThrow(/has a post-credits scene, but its track is not built from it/);
  });

  // ST-105: a silent scene is never wanted, so a deleted track file is refused even without --require-audio.
  it('is refused when its track file was deleted, naming the file and post-credits-track, and writes no render', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    await rm(join(projectDir, 'audio', 'post-credits.wav'));

    const error = await renderProject({ projectDir }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toContain(join(projectDir, 'audio', 'post-credits.wav'));
    expect((error as ValidationError).message).toContain('post-credits-track');
    expect(existsSync(join(projectDir, 'renders', '16x9.mp4'))).toBe(false);
  });

  it('plays the track file it finds whether audio is required or not', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);

    const { props } = await buildVideoProps({ projectDir });

    expect(props.postCredits).toEqual({ src: 'projects/neon-rain/audio/post-credits.wav', fromFrame: 180 * props.fps });
  });
});

describe.skipIf(!hasFfmpeg())('a music video without a post-credits scene', FFMPEG_TIMEOUT, () => {
  it('builds its render without its song file as before, unless audio is required', async () => {
    const projectDir = await neonRain(SONG_ONLY, { withScene: false });
    await rm(join(projectDir, 'audio', 'song.wav'));

    const { props } = await buildVideoProps({ projectDir });

    expect(props.audioSrc).toBeUndefined();
    expect(props.postCredits).toBeUndefined();
    expect(props.durationInFrames).toBe(180 * props.fps);
    await expect(buildVideoProps({ projectDir, requireAudio: true })).rejects.toThrow(/Missing .*song\.wav\. Import the song before rendering\./);
  });
});

describe.skipIf(!hasFfmpeg())('the Shorts and the board of a music video with a post-credits scene', FFMPEG_TIMEOUT, () => {
  it('refuses a Short that ends after the song, naming the song\'s end', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    await mkdir(join(projectDir, 'renders'), { recursive: true });
    await writeFile(join(projectDir, 'renders', '9x16.mp4'), 'the 9:16 render');

    await expect(cutShort({ projectDir, from: 'section:chorus:start+60', to: 'section:after:end', name: 'N1-after' })).rejects.toThrow(
      /ends at 192\.00 s, after the song ends at 180\.00 s/,
    );
  });

  it('shows the scene\'s length on the project card, and nothing for a music video without one', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    expect((await productionDetail(projectDir)).postCredits).toEqual({ seconds: 12 });

    // Removed, the scene leaves the card.
    await rm(join(projectDir, 'script.yaml'));
    expect((await productionDetail(projectDir)).postCredits).toBeUndefined();
  });

  it('marks the scene\'s shots on the contact sheet', async () => {
    const projectDir = await neonRain(SONG_AND_SCENE);
    const sheet = await contactSheet(projectDir);
    if (sheet.status !== 'ok') throw new Error(`expected a grid, got ${JSON.stringify(sheet)}`);
    expect(sheet.cards.map((card) => [card.id, card.postCredits ?? false])).toEqual([
      ['shot-001', false],
      ['shot-002', true],
    ]);
  });
});

describe('the soundtrack of a render', () => {
  const cue = { src: 'p/audio/lines/ping.wav', delay: 1, skip: 0, maxSeconds: 0.5, gainDb: 0 };

  it('muxes a song without a scene and without cues as it is', () => {
    expect(soundtrack({ root: '/r', fps: 30, first: 0, last: 299, song: 'p/song.wav', cues: [], truePeakDbtp: -1 })).toEqual({
      inputs: ['-ss', '0.000000', '-t', '10.000000', '-i', '/r/p/song.wav'],
      map: ['-map', '1:a:0'],
    });
  });

  it('places the track at the song end frame and limits the whole', () => {
    const plan = soundtrack({ root: '/r', fps: 30, first: 0, last: 359, song: 'p/song.wav', scene: { src: 'p/scene.wav', fromFrame: 300 }, cues: [cue], truePeakDbtp: -1 })!;
    expect(plan.inputs).toEqual(['-ss', '0.000000', '-t', '10.000000', '-i', '/r/p/song.wav', '-i', '/r/p/scene.wav', '-i', '/r/p/audio/lines/ping.wav']);
    expect(plan.map).toEqual(['-filter_complex', expect.any(String), '-map', '[aout]']);
    const filter = plan.map[1]!;
    expect(filter).toContain('[2:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=10000:all=1[scene]');
    expect(filter).toContain('[3:a]atrim=');
    expect(filter).toContain('[song][scene][cue0]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0,aresample=192000,alimiter=');
  });

  it('plays only the track in a passage after the song', () => {
    const plan = soundtrack({ root: '/r', fps: 30, first: 330, last: 359, song: 'p/song.wav', scene: { src: 'p/scene.wav', fromFrame: 300 }, cues: [], truePeakDbtp: -1 })!;
    expect(plan.inputs).toEqual(['-ss', '1.000000', '-i', '/r/p/scene.wav']);
    expect(plan.map[1]).toContain('[1:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=0:all=1[scene]');
  });

  it('leaves the track out of a passage that ends before it', () => {
    expect(soundtrack({ root: '/r', fps: 30, first: 0, last: 149, song: 'p/song.wav', scene: { src: 'p/scene.wav', fromFrame: 300 }, cues: [], truePeakDbtp: -1 })).toEqual({
      inputs: ['-ss', '0.000000', '-t', '5.000000', '-i', '/r/p/song.wav'],
      map: ['-map', '1:a:0'],
    });
  });
});
