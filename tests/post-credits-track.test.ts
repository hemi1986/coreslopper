import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { TimingSchema, ValidationError, loadDefaults, loadProject, takeSource, withPostCredits, type ScriptLine } from '@coreslopper/core';
import { clipAudioTake } from '../packages/cli/src/clip-audio.ts';
import { createProject } from '../packages/cli/src/new-project.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { requireEpisode, textHash } from '../packages/cli/src/takes.ts';
import { measureLoudness } from '../packages/cli/src/episode-track.ts';
import { postCreditsTrack } from '../packages/cli/src/post-credits-track.ts';
import { assertRecordedScene, removePostCreditsScene } from '../packages/cli/src/post-credits.ts';
import { validateProject } from '../packages/cli/src/validate.ts';

// ST-098: a music video's post-credits scene gets its own track after the song (ADR 0063).

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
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

function seconds(file: string): number {
  return Number(
    execFileSync(resolveBinary('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }),
  );
}

/** A 48 kHz mono tone of the given length, as a take. */
function tone(file: string, length: number): void {
  ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${length}`, '-ac', '1', file]);
}

/** A stereo song of 180 seconds at -9 LUFS integrated, made once for every test. */
let songCache: string | undefined;
async function songWav(): Promise<string> {
  if (songCache) return songCache;
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-song-'));
  const raw = join(dir, 'raw.wav');
  const song = join(dir, 'song.wav');
  const sine = ['-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=180', '-ac', '2'];
  ffmpeg([...sine, raw]);
  const gain = -9 - measureLoudness(raw).lufs;
  ffmpeg([...sine, '-af', `volume=${gain.toFixed(2)}dB`, song]);
  songCache = song;
  return song;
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

/** The music video "neon-rain": a song of 180 seconds at -9 LUFS, analysed; `song: false` leaves its WAV out (no ffmpeg). */
async function musicVideo({ song = true }: { song?: boolean } = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-post-credits-track-'));
  temporary.push(dir);
  await cp(join(root, 'config'), join(dir, 'config'), { recursive: true });
  await cp(join(root, 'templates'), join(dir, 'templates'), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const projectDir = await createProject({ root: dir, slug: 'neon-rain', budget: 10 });
  vi.restoreAllMocks();
  await writeFile(join(projectDir, 'lyrics.txt'), '[Verse 1]\nCity lights are calling\n\n[Chorus]\nWe are electric\n');
  await mkdir(join(projectDir, 'audio', 'lines'), { recursive: true });
  if (song) await copyFile(await songWav(), join(projectDir, 'audio', 'song.wav'));
  await writeFile(join(projectDir, 'timing.json'), `${JSON.stringify(SONG_TIMING, null, 2)}\n`);
  return projectDir;
}

/** A post-credits scene "after" the hook accepted, without takes. */
async function scene(projectDir: string, lines: ScriptLine[]): Promise<void> {
  await writeFile(
    join(projectDir, 'script.yaml'),
    stringify({ version: 1, scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back for her keys.', lines }] }),
  );
  await validateChangedFile(join(projectDir, 'script.yaml'));
}

/**
 * A post-credits scene "after" the hook accepted, with a current take for every
 * audible line: a tone of `takes[id]` seconds, registered in takes.json.
 */
async function sceneWithTakes(projectDir: string, lines: ScriptLine[], takes: Record<string, number>): Promise<void> {
  await scene(projectDir, lines);
  const registry: Record<string, unknown> = {};
  for (const line of lines) {
    if (!(line.id in takes)) continue;
    tone(join(projectDir, 'audio', 'lines', `${line.id}.wav`), takes[line.id]!);
    registry[line.id] = { source: 'imported', duration: takes[line.id], text_hash: textHash(takeSource(line)) };
  }
  await writeFile(join(projectDir, 'takes.json'), JSON.stringify({ version: 1, takes: registry, ambience: {} }));
}

/** Three knocks of 2 seconds, then Mila's line of 3 seconds. */
const KNOCK_AND_HELLO: ScriptLine[] = [
  { id: 'knock', kind: 'sfx', prompt: 'three knocks on a door', duration: 2 } as ScriptLine,
  { id: 'hello', kind: 'dialogue', speaker: 'mila', text: 'Hallo? Ist da wer?' } as ScriptLine,
];

async function build(projectDir: string): Promise<void> {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await postCreditsTrack(projectDir);
  vi.restoreAllMocks();
}

describe.skipIf(!hasFfmpeg())('the post-credits track', FFMPEG_TIMEOUT, () => {
  it("ST-098: The scene's track follows the song", async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });
    const songTiming = await readFile(join(projectDir, 'timing.json'), 'utf8');

    await build(projectDir);

    const { effectiveTiming } = await loadProject(projectDir);
    const track = seconds(join(projectDir, 'audio', 'post-credits.wav'));
    expect(track).toBeCloseTo(5, 3);
    expect(effectiveTiming!.sections.find((section) => section.id === 'after')!.start).toBeCloseTo(180, 3);
    expect(effectiveTiming!.audio.duration).toBeCloseTo(180 + track, 3);
    expect(effectiveTiming!.sections.at(-1)!.end).toBeCloseTo(180 + track, 3);
    expect(await readFile(join(projectDir, 'timing.json'), 'utf8')).toBe(songTiming);
  });

  it("clip-audio replaces an effect of the scene with the sound of the scene's clip", async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });
    await build(projectDir);
    await mkdir(join(projectDir, 'assets', 'clips'), { recursive: true });
    ffmpeg([
      '-f', 'lavfi', '-i', 'color=gray:s=320x180:d=6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      join(projectDir, 'assets', 'clips', 'door.mp4'),
    ]);
    const edge = (id: string, at: 'start' | 'end') => ({ type: 'section', id, edge: at, offset: 0 });
    const shot = (id: string, section: string, from: string, to: string, more: object) => ({
      id, section, start: edge(from, 'start'), end: edge(to, 'end'), description: 'A door.', ...more,
    });
    await writeFile(
      join(projectDir, 'storyboard.yaml'),
      stringify({
        version: 1,
        shots: [
          shot('shot-001', 'verse-1', 'verse-1', 'chorus', { source: 'motion', motion: { component: 'Grid', props: {} } }),
          shot('shot-002', 'after', 'after', 'after', { source: 'ai-clip', asset: 'assets/clips/door.mp4' }),
        ],
      }),
    );

    await writeFile(join(projectDir, 'characters.yaml'), stringify({ version: 1, characters: [] }));
    await writeFile(join(projectDir, 'sets.yaml'), stringify({ version: 1, sets: [{ id: 'hallway', name: 'Hallway', description: 'A narrow hallway.', prompt: 'a narrow hallway' }] }));

    const result = await clipAudioTake(projectDir, { line: 'knock' });
    expect(result.pieces).toMatchObject([{ shot: 'shot-002', offset: 0, from: 0, length: 2 }]);
    const takes = JSON.parse(await readFile(join(projectDir, 'takes.json'), 'utf8'));
    expect(takes.takes.knock.source).toBe('imported');
  });

  it("the take commands accept a music video's post-credits scene, episode-track does not (ST-098)", async () => {
    const projectDir = await musicVideo({ song: false });
    // Without a scene the take commands name what is missing.
    const bare = await loadProject(projectDir);
    expect(() => requireEpisode(bare, 'voice-track', { postCredits: true })).toThrow(/no post-credits scene/);
    await scene(projectDir, KNOCK_AND_HELLO);
    const project = await loadProject(projectDir);
    // The kind passes; what can still be missing are the bibles style-character writes into the project.
    let message = '';
    try {
      requireEpisode(project, 'voice-track', { postCredits: true });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toMatch(/works on episode and meme projects/);
    if (message) expect(message).toMatch(/Finish the style-character stage first/);
    expect(() => requireEpisode(project, 'episode-track')).toThrow(/works on episode and meme projects; .* is a music-video/);
  });

  it('ST-098: The track is as loud as the song', async () => {
    const projectDir = await musicVideo();
    expect(measureLoudness(join(projectDir, 'audio', 'song.wav')).lufs).toBeCloseTo(-9, 0);
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });

    await build(projectDir);

    const track = measureLoudness(join(projectDir, 'audio', 'post-credits.wav'));
    expect(Math.abs(track.lufs - -9)).toBeLessThanOrEqual(1);
    expect(track.truePeak).toBeLessThan((await loadDefaults()).render.true_peak_dbtp);
  });

  it('ST-098: A track over 30 seconds stops the pipeline', async () => {
    const projectDir = await musicVideo();
    // The script knows 20 seconds of pause; Mila's take of 14 seconds makes it 34.
    await sceneWithTakes(
      projectDir,
      [{ id: 'wait', kind: 'pause', duration: 20 } as ScriptLine, { id: 'hello', kind: 'dialogue', speaker: 'mila', text: 'Hallo? Ist da wer?' } as ScriptLine],
      { hello: 14 },
    );

    const error = await postCreditsTrack(projectDir).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toMatch(/lasts 34\.000 s; a post-credits scene lasts at most 30 s/);
    expect(existsSync(join(projectDir, 'audio', 'post-credits.wav'))).toBe(false);
    expect(existsSync(join(projectDir, 'audio', 'stems', 'post-credits'))).toBe(false);
    expect(existsSync(join(projectDir, 'timing.post-credits.json'))).toBe(false);
  });

  it('ST-098: A speaking character gets a stem for lip-sync', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });

    await build(projectDir);

    const stem = join(projectDir, 'audio', 'stems', 'post-credits', 'mila.wav');
    expect(existsSync(stem)).toBe(true);
    expect(seconds(stem)).toBeCloseTo(seconds(join(projectDir, 'audio', 'post-credits.wav')), 3);
    // The stem carries Mila's line, where the track places it after the knocks.
    const { postCreditsTiming } = await loadProject(projectDir);
    expect(postCreditsTiming!.lines.find((line) => line.id === 'hello')).toMatchObject({ start: 2, end: 5 });
    expect(measureLoudness(stem).lufs).toBeGreaterThan(-40);
    expect(existsSync(join(projectDir, 'audio', 'stems', 'post-credits', 'knock.wav'))).toBe(false);
  });

  it('builds a scene of pauses only as silence, without levelling it', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, [{ id: 'wait', kind: 'pause', duration: 3 } as ScriptLine], {});

    const logged: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
    await postCreditsTrack(projectDir);
    vi.restoreAllMocks();

    // ST-103: the log says the track is silent; it has no true peak to print.
    expect(logged.join('\n')).not.toMatch(/NaN/);
    expect(logged.join('\n')).toMatch(/silent \(song -?\d+\.\d LUFS\), true peak silent/);
    const wav = join(projectDir, 'audio', 'post-credits.wav');
    expect(seconds(wav)).toBeCloseTo(3, 3);
    expect(Number.isFinite(measureLoudness(wav).lufs)).toBe(false);
    const { effectiveTiming, postCreditsTiming } = await loadProject(projectDir);
    expect(effectiveTiming!.audio.duration).toBeCloseTo(183, 3);
    expect(postCreditsTiming!.meta.speakers).toEqual({});
    expect(postCreditsTiming!.meta.loudness).toMatchObject({ lufs: null, true_peak_dbtp: null });
  });

  it('leaves the track of an older scene out of the effective timing', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });
    await build(projectDir);

    // The agent changes a line; the hook records the new scene, the track is not built again yet.
    await sceneWithTakes(projectDir, [KNOCK_AND_HELLO[0]!, { ...KNOCK_AND_HELLO[1]!, text: 'Hallo? Wer ist da?' } as ScriptLine], { knock: 2, hello: 3 });

    const { effectiveTiming, postCreditsTiming } = await loadProject(projectDir);
    expect(postCreditsTiming).toBeUndefined();
    expect(effectiveTiming!.audio.duration).toBe(180);
    expect(effectiveTiming!.sections.map((section) => section.id)).toEqual(['verse-1', 'chorus']);
  });
});

/** The knocks and Mila's line, then a 2-second pause: room to move her line by an override. */
const WITH_PAUSE: ScriptLine[] = [...KNOCK_AND_HELLO, { id: 'wait', kind: 'pause', duration: 2 } as ScriptLine];

async function override(projectDir: string, lines: Array<{ id: string; start: number; end: number }>): Promise<void> {
  await writeFile(join(projectDir, 'timing.overrides.json'), JSON.stringify({ version: 1, sections: [], lines, words: [] }));
}

/** Integrated loudness of a span of a file in LUFS; NaN for silence. */
function loudnessBetween(file: string, from: number, to: number): number {
  return measureLoudness(file, 0, `atrim=${from}:${to}`).lufs;
}

describe.skipIf(!hasFfmpeg())('timing overrides on the post-credits scene', FFMPEG_TIMEOUT, () => {
  it("moves the line's sound with an override inside the scene", async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, WITH_PAUSE, { knock: 2, hello: 3 });
    // Mila's line plays at 2–5 s of the track; the override moves it to 3.5–6.5 s, in video seconds.
    await override(projectDir, [{ id: 'hello', start: 183.5, end: 186.5 }]);

    await build(projectDir);

    const stem = join(projectDir, 'audio', 'stems', 'post-credits', 'mila.wav');
    expect(loudnessBetween(stem, 2, 3.4)).not.toBeGreaterThan(-70);
    expect(loudnessBetween(stem, 4, 6)).toBeGreaterThan(-40);
    const { effectiveTiming } = await loadProject(projectDir);
    expect(effectiveTiming!.lines.find((line) => line.id === 'hello')).toMatchObject({ start: 183.5, end: 186.5 });
  });

  it('lets an override of the scene wait while the scene changes, and after it is removed', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, WITH_PAUSE, { knock: 2, hello: 3 });
    await build(projectDir);
    await override(projectDir, [{ id: 'hello', start: 183.5, end: 186.5 }]);

    // The agent changes Mila's line: the hook accepts it, the track is not built again yet.
    const changed = [WITH_PAUSE[0]!, { ...WITH_PAUSE[1]!, text: 'Hallo? Wer ist da?' } as ScriptLine, WITH_PAUSE[2]!];
    await sceneWithTakes(projectDir, changed, { knock: 2, hello: 3 });
    const waiting = await loadProject(projectDir);
    expect(waiting.waitingSceneOverrides).toEqual(['hello']);
    expect(waiting.effectiveTiming!.audio.duration).toBe(180);
    const warnings: string[] = [];
    vi.spyOn(console, 'warn').mockImplementation((line: unknown) => void warnings.push(String(line)));
    await assertRecordedScene(waiting);
    vi.restoreAllMocks();
    expect(warnings).toEqual([expect.stringMatching(/overrides for the post-credits scene are not applied .*: hello/)]);

    // The track is built again, and the override applies to it.
    await build(projectDir);
    const rebuilt = await loadProject(projectDir);
    expect(rebuilt.waitingSceneOverrides).toBeUndefined();
    expect(rebuilt.effectiveTiming!.lines.find((line) => line.id === 'hello')).toMatchObject({ start: 183.5, end: 186.5 });

    // The scene is removed; the project still loads, and validate names the override that lost its line.
    await removePostCreditsScene(projectDir);
    const removed = await loadProject(projectDir);
    expect(removed.effectiveTiming!.audio.duration).toBe(180);
    expect(removed.unknownOverrides).toEqual(['hello']);
    // ST-103: the project has no scene any more, so the message names only the song.
    await expect(assertRecordedScene(removed)).rejects.toMatchObject({
      details: ['"hello" is no section or line of the song'],
    });
  });

  it('builds the track after an overridden line left the scene, and keeps the project open', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, WITH_PAUSE, { knock: 2, hello: 3 });
    await build(projectDir);
    await override(projectDir, [{ id: 'hello', start: 183.5, end: 186.5 }]);
    // The agent renames Mila's line "hello" to "hi"; the hook accepts it.
    const renamed = [WITH_PAUSE[0]!, { ...WITH_PAUSE[1]!, id: 'hi' } as ScriptLine, WITH_PAUSE[2]!];
    await sceneWithTakes(projectDir, renamed, { knock: 2, hi: 3 });

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await build(projectDir);

    const project = await loadProject(projectDir);
    expect(project.postCreditsTiming!.lines.map((line) => line.id)).toEqual(['knock', 'hi', 'wait']);
    expect(project.effectiveTiming!.lines.find((line) => line.id === 'hi')).toMatchObject({ start: 182, end: 185 });
    expect(project.unknownOverrides).toEqual(['hello']);
    const written = TimingSchema.parse(JSON.parse(await readFile(join(projectDir, 'timing.effective.json'), 'utf8')));
    expect(written.lines.map((line) => line.id)).toEqual(['knock', 'hi', 'wait']);
    // validate names the override instead of failing on it; the scene can still be removed.
    await expect(assertRecordedScene(project)).rejects.toMatchObject({
      details: ['"hello" is no section or line of the song or of the post-credits scene'],
    });
    await expect(removePostCreditsScene(projectDir)).resolves.toEqual({ removed: true });
    expect((await loadProject(projectDir)).unknownOverrides).toEqual(['hello']);
  });

  it('refuses an override that moves a line of the scene into the song', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, WITH_PAUSE, { knock: 2, hello: 3 });
    await build(projectDir);
    await override(projectDir, [{ id: 'hello', start: 178, end: 181 }]);

    const error = await postCreditsTrack(projectDir).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toMatch(/never overlaps it/);
    expect((error as ValidationError).details).toEqual(['line "hello" of the post-credits scene starts at 178.000 s, before the song ends at 180.000 s']);
    // validate names it as well.
    await expect(assertRecordedScene(await loadProject(projectDir))).rejects.toMatchObject({
      details: ['line "hello" of the post-credits scene starts at 178.000 s, before the song ends at 180.000 s'],
    });
  });

  it("refuses an override that stretches the song into the scene", async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, WITH_PAUSE, { knock: 2, hello: 3 });
    await build(projectDir);
    const built = await readFile(join(projectDir, 'timing.post-credits.json'), 'utf8');
    await writeFile(
      join(projectDir, 'timing.overrides.json'),
      JSON.stringify({ version: 1, sections: [{ id: 'chorus', start: 90, end: 183 }, { id: 'after', start: 183, end: 187 }], lines: [], words: [] }),
    );
    const details = ['section "chorus" of the song ends at 183.000 s, after the song ends at 180.000 s'];

    const error = await postCreditsTrack(projectDir).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toMatch(/never overlaps it/);
    expect((error as ValidationError).details).toEqual(details);
    expect(await readFile(join(projectDir, 'timing.post-credits.json'), 'utf8')).toBe(built);
    await expect(assertRecordedScene(await loadProject(projectDir))).rejects.toMatchObject({ details });
  });
});

describe("the song's ids", () => {
  it.skipIf(!hasFfmpeg())("refuses a scene line that takes the id of a line of the song's lyrics", async () => {
    const projectDir = await musicVideo();
    await writeFile(
      join(projectDir, 'script.yaml'),
      stringify({
        version: 1,
        scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back.', lines: [{ id: 'l1', kind: 'pause', duration: 2 }] }],
      }),
    );

    const error = await validateChangedFile(join(projectDir, 'script.yaml')).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details).toEqual([
      expect.stringMatching(/line "l1" .* has the id of a line of the song's lyrics; give the post-credits scene its own line ids/),
    ]);
  });

  it("refuses a scene timing that shares an id with the song's timing", () => {
    const song = TimingSchema.parse({ ...SONG_TIMING, lines: [{ id: 'l1', section: 'chorus', start: 90, end: 92, text: 'We are electric' }] });
    const scene = TimingSchema.parse({
      ...SONG_TIMING,
      audio: { path: 'audio/post-credits.wav', duration: 2, sampleRate: 48_000 },
      sections: [{ id: 'chorus', label: 'After', start: 0, end: 2 }],
      lines: [{ id: 'l1', section: 'chorus', start: 0, end: 2, text: '' }],
    });

    expect(() => withPostCredits(song, scene)).toThrow(
      expect.objectContaining({ constructor: ValidationError, details: ['section "chorus"', 'line "l1"'] }),
    );
  });
});


// ST-103: a mistyped override is named, not reported as a gap of the section it was meant to meet.
describe('a mistyped override', () => {
  const MISTYPED = { version: 1, sections: [{ id: 'verse-1', start: 0, end: 80 }, { id: 'chrous', start: 80, end: 180 }], lines: [], words: [] };

  it('names the unknown section of a music video without a scene, and no gap', async () => {
    const projectDir = await musicVideo({ song: false });
    await writeFile(join(projectDir, 'timing.overrides.json'), JSON.stringify(MISTYPED));

    const error = await validateProject(projectDir).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    const { message, details } = error as ValidationError;
    expect(details).toEqual(['"chrous" is no section or line of the song']);
    expect([message, ...details].join('\n')).not.toMatch(/gap|post-credits/);
  });

  it("says in a music video with a post-credits scene that it is neither the song's nor the scene's", async () => {
    const projectDir = await musicVideo({ song: false });
    await scene(projectDir, KNOCK_AND_HELLO);
    await writeFile(join(projectDir, 'timing.overrides.json'), JSON.stringify(MISTYPED));

    const error = await validateProject(projectDir).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    const { message, details } = error as ValidationError;
    expect(details).toEqual(['"chrous" is no section or line of the song or of the post-credits scene']);
    expect([message, ...details].join('\n')).not.toMatch(/gap/);
  });
});
