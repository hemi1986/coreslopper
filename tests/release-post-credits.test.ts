import { afterEach, describe, expect, it, vi } from 'vitest';

// The release reads config/channel.yaml of the repo it runs in; a workspace's
// own channel must not change these results.
vi.mock('@coreslopper/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@coreslopper/core')>()),
  loadChannel: async () => undefined,
}));
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { POST_CREDITS_SCENE_ARTIFACT, ScriptSchema, ValidationError, chaptersFromSections, missingSceneChapter, postCreditsSceneHash, type Timing } from '../packages/core/src/index.ts';
import { buildRelease } from '../packages/cli/src/release.ts';
import { releaseChecks } from '../packages/cli/src/release-qa.ts';
import { loadReleaseFacts } from '../packages/cli/src/release-facts.ts';
import { cleanupFixtures, fakeDeps, fixture, fixtureProbe, uploadYaml, videoProbe, wavProbe } from './helpers/release-fixture.ts';

// ST-100: the release keeps the song apart from the post-credits scene (ADR 0063).

afterEach(cleanupFixtures);

type Result = Awaited<ReturnType<typeof buildRelease>>;

const timing = (seconds: number, sections: Timing['sections'], lines: Timing['lines'], meta: Timing['meta'] = {}): Timing => ({
  version: 1,
  audio: { path: 'audio/song.wav', duration: seconds, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 93.75, values: [0] },
  sections,
  lines,
  meta,
});

const section = (id: string, label: string, start: number, end: number) => ({ id, label, start, end, confidence: 1, sources: [] });
const line = (id: string, sectionId: string, start: number, end: number, text: string) => ({ id, section: sectionId, start, end, text, words: [] });

/**
 * The fixture's music video as a song of `songSeconds` – a verse, a chorus
 * (the canvas's first chorus is at its start, without lyrics) and a last
 * chorus, each with one sung line – and a post-credits scene "after" of
 * `sceneSeconds` the hook accepted, its track built: Mila asks who is there.
 */
async function musicVideoWithScene(songSeconds: number, sceneSeconds: number): Promise<string> {
  const dir = await fixture();
  const third = songSeconds / 3;
  const song = timing(
    songSeconds,
    [section('verse_1', 'Verse 1', 0, third), section('chorus_1', 'Chorus 1', third, 2 * third), section('chorus_2', 'Chorus 2', 2 * third, songSeconds)],
    [line('l1', 'verse_1', 5, 8, 'City lights are calling'), line('l2', 'chorus_1', third + 20, third + 24, 'We are electric'), line('l3', 'chorus_2', 2 * third + 5, 2 * third + 9, 'Neon hearts')],
  );
  await writeFile(join(dir, 'timing.json'), JSON.stringify(song));
  const songJson = JSON.parse(await readFile(join(dir, 'song.json'), 'utf8')) as Record<string, unknown>;
  await writeFile(join(dir, 'song.json'), JSON.stringify({ ...songJson, duration: songSeconds }));
  const script = ScriptSchema.parse({
    version: 1,
    scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back for her keys.', lines: [{ id: 'hello', kind: 'dialogue', speaker: 'mila', text: 'Hallo? Ist da wer?' }] }],
  });
  await writeFile(join(dir, 'script.yaml'), stringify(script));
  const hash = postCreditsSceneHash(script);
  const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as { artifacts: Record<string, string> };
  state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = hash;
  await writeFile(join(dir, 'state.json'), JSON.stringify(state));
  const scene = timing(sceneSeconds, [section('after', 'after', 0, sceneSeconds)], [line('hello', 'after', 1, 3, 'Hallo? Ist da wer?')], { generator: 'post-credits-track', scene: hash });
  scene.audio.path = 'audio/post-credits.wav';
  await writeFile(join(dir, 'timing.post-credits.json'), JSON.stringify(scene));
  await writeFile(join(dir, 'audio', 'post-credits.wav'), 'RIFF scene');
  return dir;
}

/** Probes of renders that run on into the scene (`videoSeconds`) and a song WAV of `songSeconds`. */
function probes(videoSeconds: number, songSeconds: number) {
  return {
    '16x9': videoProbe(1920, 1080, videoSeconds),
    '9x16': videoProbe(1080, 1920, videoSeconds),
    '1x1': videoProbe(1080, 1080, videoSeconds),
    '.wav': wavProbe('pcm_s24le', '48000', 2, songSeconds),
  };
}

/** The chapter lines of the main video's YouTube description, as `m:ss Title`. */
function chapterLines(result: Result): string[] {
  const youtube = result.manifest.plan!.posts.find((post) => post.id === 'youtube')!;
  return String(youtube.texts.description?.value ?? '')
    .split('\n')
    .filter((entry) => /^\d+:\d\d /.test(entry));
}

describe('the release of a music video with a post-credits scene', () => {
  it("ST-100: The song's WAV is song only", async () => {
    const dir = await musicVideoWithScene(180, 12);
    const deps = fakeDeps({}, probes(192, 180));

    const result = await buildRelease({ projectDir: dir, deps, render: false });

    const wav = result.manifest.files.find((file) => file.kind === 'audio')!;
    expect(wav.source).toBe('audio/song.wav');
    expect(wav.spec.duration).toBe(180);
    const videos = result.manifest.files.filter((file) => file.kind === 'video');
    expect(videos.map((file) => file.path).sort()).toEqual(['video/neon-16x9.mp4', 'video/neon-1x1.mp4', 'video/neon-9x16.mp4']);
    for (const video of videos) expect(video.spec.duration).toBe(192);
    // QA measures the same: the WAV against the song, every video against the render.
    const checks = await releaseChecks(dir, fixtureProbe(probes(192, 180)));
    expect(checks.find((check) => check.name === 'Release audio')).toMatchObject({ result: 'PASS' });
    expect(checks.find((check) => check.name === 'Release formats')).toMatchObject({ result: 'PASS' });
  });

  it('ST-100: A scene of 10 seconds or more is the last chapter', async () => {
    const dir = await musicVideoWithScene(180, 12);

    const result = await buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(192, 180)), render: false });

    expect(chapterLines(result)).toEqual(['0:00 Verse 1', '1:00 Chorus 1', '2:00 Chorus 2', '3:00 Post-Credits-Szene']);
    expect(result.errors).toEqual([]);
  });

  it('ST-100: A shorter scene runs in the last song chapter', async () => {
    const dir = await musicVideoWithScene(180, 6);

    const result = await buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(186, 180)), render: false });

    expect(chapterLines(result)).toEqual(['0:00 Verse 1', '1:00 Chorus 1', '2:00 Chorus 2']);
  });

  it('ST-100: The Reel counts the scene', async () => {
    const dir = await musicVideoWithScene(175, 10);

    const result = await buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(185, 175)), render: false });

    expect(result.manifest.plan!.posts.find((post) => post.id === 'instagram-post')).toBeUndefined();
  });
});

describe('the song-only files of a music video with a post-credits scene', () => {
  it('keep the lyrics, the subtitles and the canvas inside the song', async () => {
    const dir = await musicVideoWithScene(180, 12);
    const deps = fakeDeps({}, probes(192, 180));

    const result = await buildRelease({ projectDir: dir, deps, render: false });

    const lrc = await readFile(join(result.dir, 'streaming', 'lyrics.lrc'), 'utf8');
    expect(lrc).toContain('[length:03:00]');
    expect(lrc).toContain('Neon hearts');
    expect(lrc).not.toContain('Hallo?');
    const srt = await readFile(join(result.dir, 'video', 'neon.de.srt'), 'utf8');
    expect(srt).toContain('Neon hearts');
    expect(srt).not.toContain('Hallo?');
    const canvas = result.manifest.files.find((file) => file.kind === 'canvas')!;
    expect(Number(canvas.spec.start) + Number(canvas.spec.seconds)).toBeLessThanOrEqual(180);
  });

  it('refuse a canvas asked to start in the scene', async () => {
    const dir = await musicVideoWithScene(180, 12);

    const release = buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(192, 180)), render: false, canvasFrom: '185' });

    await expect(release).rejects.toThrow(/--canvas-from 185: .*outside 0\.\.180\.000s/);
  });

  it('say why a canvas start in the scene is refused: the canvas is cut from the song only', async () => {
    const dir = await musicVideoWithScene(180, 12);

    for (const canvasFrom of ['185', 'section:after']) {
      const release = buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(192, 180)), render: false, canvasFrom });
      await expect(release).rejects.toThrow(/the canvas is cut from the song only, which ends at 180\.000 s; the post-credits scene follows it/);
    }
  });

  it('refuse a canvas start past a song without a scene, without naming a scene', async () => {
    const dir = await fixture();

    const error = await buildRelease({ projectDir: dir, deps: fakeDeps(), render: false, canvasFrom: '9999' }).catch((caught: unknown) => caught);

    expect((error as Error).message).toMatch(/--canvas-from 9999: .*outside 0\.\./);
    expect((error as Error).message).not.toMatch(/post-credits/);
  });

  it('give the board the same chapters as the release folder', async () => {
    const dir = await musicVideoWithScene(180, 12);
    await buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(192, 180)), render: false });

    const facts = await loadReleaseFacts(dir, process.cwd());

    expect(facts.input.chapters.at(-1)).toEqual({ start: 180, title: 'Post-Credits-Szene' });
  });

  it('take the chapter label in English for English texts', async () => {
    const dir = await musicVideoWithScene(180, 12);
    const config = await readFile(join(dir, 'project.yaml'), 'utf8');
    await writeFile(join(dir, 'project.yaml'), config.replace(/language: de/, 'language: en'));
    await writeFile(join(dir, 'review', 'upload.yaml'), stringify({ ...uploadYaml(), language: 'en' }));

    const result = await buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(192, 180)), render: false });

    expect(chapterLines(result).at(-1)).toBe('3:00 Post-Credits Scene');
  });
});

describe('explicit chapters of a music video with a post-credits scene', () => {
  // ST-106: explicit chapters stay as written; a missing scene chapter is a warning, not an error.
  const SONG_CHAPTERS = [
    { start: 0, title: 'Verse 1' },
    { start: 60, title: 'Chorus 1' },
    { start: 120, title: 'Chorus 2' },
  ];

  async function withChapters(sceneSeconds: number, chapters: { start: number; title: string }[]): Promise<Result> {
    const dir = await musicVideoWithScene(180, sceneSeconds);
    const data = uploadYaml();
    await writeFile(join(dir, 'review', 'upload.yaml'), stringify({ ...data, main: { ...data.main, chapters } }));
    return buildRelease({ projectDir: dir, deps: fakeDeps({}, probes(180 + sceneSeconds, 180)), render: false });
  }

  const sceneWarnings = (result: Result) => result.warnings.filter((warning) => warning.includes('post-credits scene'));

  it("warn that a 12-second scene's chapter at 3:00 is missing, and keep the chapters as given", async () => {
    const result = await withChapters(12, SONG_CHAPTERS);

    expect(sceneWarnings(result)).toEqual([
      'youtube chapters: the post-credits scene has no chapter; add "Post-Credits-Szene" at 3:00 to main.chapters in review/upload.yaml',
    ]);
    expect(chapterLines(result)).toEqual(['0:00 Verse 1', '1:00 Chorus 1', '2:00 Chorus 2']);
    expect(result.errors).toEqual([]);
  });

  it('do not warn when a chapter starts at the song\'s end', async () => {
    const result = await withChapters(12, [...SONG_CHAPTERS, { start: 180, title: 'Abspann' }]);

    expect(sceneWarnings(result)).toEqual([]);
    expect(chapterLines(result)).toEqual(['0:00 Verse 1', '1:00 Chorus 1', '2:00 Chorus 2', '3:00 Abspann']);
  });

  it('do not warn for a scene shorter than 10 seconds', async () => {
    const result = await withChapters(6, SONG_CHAPTERS);

    expect(sceneWarnings(result)).toEqual([]);
  });

  it('compare the starts in whole seconds, as YouTube reads them, and leave no chapters at all alone', () => {
    const song = timing(180.4, [section('verse', 'verse', 0, 180.4)], []);
    const timings = { video: song, song, sceneSeconds: 12 };
    expect(missingSceneChapter([...SONG_CHAPTERS, { start: 180, title: 'Abspann' }], timings, 'Post-Credits Scene')).toBeUndefined();
    expect(missingSceneChapter(SONG_CHAPTERS, timings, 'Post-Credits Scene')).toEqual({ start: 180.4, title: 'Post-Credits Scene' });
    expect(missingSceneChapter([], timings, 'Post-Credits Scene')).toBeUndefined();
  });
});

describe('the chapters of a video with a post-credits scene', () => {
  const song = (sections: [string, number, number][]): Timing =>
    timing(sections.at(-1)![2], sections.map(([id, start, end]) => section(id, id, start, end)), []);

  it('make a scene of 10 seconds a third chapter after two song chapters', () => {
    expect(chaptersFromSections(song([['verse', 0, 40], ['chorus', 40, 80]]), { seconds: 10, title: 'Post-Credits Scene' })).toEqual([
      { start: 0, title: 'verse' },
      { start: 40, title: 'chorus' },
      { start: 80, title: 'Post-Credits Scene' },
    ]);
  });

  it('count a shorter scene to the last song chapter', () => {
    const sections: [string, number, number][] = [['verse', 0, 40], ['chorus', 40, 80], ['tag', 80, 88]];
    // Without the scene the 8-second tag joins the chorus; with 6 seconds of scene it lasts 14 seconds on YouTube.
    expect(chaptersFromSections(song(sections)).map((chapter) => chapter.title)).toEqual([]);
    expect(chaptersFromSections(song(sections), { seconds: 6, title: 'Post-Credits Scene' })).toEqual([
      { start: 0, title: 'verse' },
      { start: 40, title: 'chorus' },
      { start: 80, title: 'tag' },
    ]);
  });
});

describe('a recorded master the render would now refuse', () => {
  /** The scene's music video with its master recorded under `hash`. */
  async function recordedMaster(hash: string): Promise<string> {
    const dir = await musicVideoWithScene(180, 12);
    const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as { artifacts: Record<string, string> };
    state.artifacts['render:renders/16x9.mp4:inputs'] = hash;
    await writeFile(join(dir, 'state.json'), JSON.stringify(state));
    return dir;
  }

  const refusal = 'has a post-credits scene, but its track is not built from it. Run post-credits-track before rendering.';

  it('is a TODO that quotes the refusal, and the old master is not placed as current', async () => {
    const dir = await recordedMaster('recorded');
    const deps = fakeDeps(
      {
        inputsHash: async (_projectDir, format) => {
          if (format === '16x9') throw new ValidationError(`${dir} ${refusal}`);
          return undefined;
        },
      },
      probes(192, 180),
    );

    const result = await buildRelease({ projectDir: dir, deps, render: false });

    const todo = result.todos.find((entry) => entry.startsWith('renders/16x9.mp4'));
    expect(todo).toContain(refusal);
    expect(todo).toContain('--format 16x9');
    expect(result.manifest.files.map((file) => file.path)).not.toContain('video/neon-16x9.mp4');
    expect(deps.renders).toEqual([]);
  });

  it("is rendered without --no-render, and the render's own refusal stops the release", async () => {
    const dir = await recordedMaster('recorded');
    const deps = fakeDeps(
      {
        inputsHash: async () => {
          throw new ValidationError(`${dir} ${refusal}`);
        },
        render: async () => {
          throw new ValidationError(`${dir} ${refusal}`);
        },
      },
      probes(192, 180),
    );

    await expect(buildRelease({ projectDir: dir, deps })).rejects.toThrow(refusal);
  });

  it('stays current while its inputs are unchanged', async () => {
    const dir = await recordedMaster('same');
    const deps = fakeDeps({ inputsHash: async () => 'same' }, probes(192, 180));

    const result = await buildRelease({ projectDir: dir, deps, render: false });

    expect(result.todos.filter((entry) => entry.startsWith('renders/16x9.mp4'))).toEqual([]);
    expect(result.manifest.files.map((file) => file.path)).toContain('video/neon-16x9.mp4');
    expect(deps.renders).toEqual([]);
  });

  it('keeps today\'s behaviour for an error that is no refusal: the master counts as current', async () => {
    const dir = await recordedMaster('recorded');
    const deps = fakeDeps({ inputsHash: async () => undefined }, probes(192, 180));

    const result = await buildRelease({ projectDir: dir, deps, render: false });

    expect(result.manifest.files.map((file) => file.path)).toContain('video/neon-16x9.mp4');
  });
});
