import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { ValidationError, loadDefaults, loadProject, takeSource, type ScriptLine } from '@coreslopper/core';
import { createProject } from '../packages/cli/src/new-project.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { textHash } from '../packages/cli/src/takes.ts';
import { measureLoudness } from '../packages/cli/src/episode-track.ts';
import { postCreditsTrack } from '../packages/cli/src/post-credits-track.ts';

// ST-098: a music video's post-credits scene gets its own track after the song (ADR 0063).

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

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

/** The music video "neon-rain": a song of 180 seconds at -9 LUFS, analysed. */
async function musicVideo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-post-credits-track-'));
  temporary.push(dir);
  await cp(join(root, 'config'), join(dir, 'config'), { recursive: true });
  await cp(join(root, 'templates'), join(dir, 'templates'), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const projectDir = await createProject({ root: dir, slug: 'neon-rain', budget: 10 });
  vi.restoreAllMocks();
  await writeFile(join(projectDir, 'lyrics.txt'), '[Verse 1]\nCity lights are calling\n\n[Chorus]\nWe are electric\n');
  await mkdir(join(projectDir, 'audio', 'lines'), { recursive: true });
  await copyFile(await songWav(), join(projectDir, 'audio', 'song.wav'));
  await writeFile(join(projectDir, 'timing.json'), `${JSON.stringify(SONG_TIMING, null, 2)}\n`);
  return projectDir;
}

/**
 * A post-credits scene "after" the hook accepted, with a current take for every
 * audible line: a tone of `takes[id]` seconds, registered in takes.json.
 */
async function sceneWithTakes(projectDir: string, lines: ScriptLine[], takes: Record<string, number>): Promise<void> {
  await writeFile(
    join(projectDir, 'script.yaml'),
    stringify({ version: 1, scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back for her keys.', lines }] }),
  );
  await validateChangedFile(join(projectDir, 'script.yaml'));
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
  { id: 'hello', kind: 'dialogue', speaker: 'mila', text_de: 'Hallo? Ist da wer?' } as ScriptLine,
];

async function build(projectDir: string): Promise<void> {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await postCreditsTrack(projectDir);
  vi.restoreAllMocks();
}

describe.skipIf(!hasFfmpeg())('the post-credits track', () => {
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
      [{ id: 'wait', kind: 'pause', duration: 20 } as ScriptLine, { id: 'hello', kind: 'dialogue', speaker: 'mila', text_de: 'Hallo? Ist da wer?' } as ScriptLine],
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

  it('leaves the track of an older scene out of the effective timing', async () => {
    const projectDir = await musicVideo();
    await sceneWithTakes(projectDir, KNOCK_AND_HELLO, { knock: 2, hello: 3 });
    await build(projectDir);

    // The agent changes a line; the hook records the new scene, the track is not built again yet.
    await sceneWithTakes(projectDir, [KNOCK_AND_HELLO[0]!, { ...KNOCK_AND_HELLO[1]!, text_de: 'Hallo? Wer ist da?' } as ScriptLine], { knock: 2, hello: 3 });

    const { effectiveTiming, postCreditsTiming } = await loadProject(projectDir);
    expect(postCreditsTiming).toBeUndefined();
    expect(effectiveTiming!.audio.duration).toBe(180);
    expect(effectiveTiming!.sections.map((section) => section.id)).toEqual(['verse-1', 'chorus']);
  });
});

