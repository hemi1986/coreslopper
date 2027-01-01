import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import {
  BUILTIN_MOTION,
  LOTTIE_SRC,
  ValidationError,
  ensureDir,
  formatId,
  hasPostCreditsScene,
  hashFileStream,
  isScriptedKind,
  loadProject,
  saveState,
  loadBrand,
  loadDefaults,
  localRenderValues,
  projectAudioPath,
  repoRoot,
  scriptLines,
  subtitleCues,
  subtitleLanguage,
  usesThreeD,
  playedWorldClip,
  type LoadedProject,
  type MotionManifest,
  type ProjectConfig,
  type ProjectPaths,
  type ResolvedShot,
  type ResolvedStoryboard,
  kindProfile,
} from '@coreslopper/core';
import type { BrandFont, ChatMessage, FormatId, VideoProps } from '../../remotion/src/types.js';
import { webpackOverrideFor } from '../../remotion/webpack-override.js';
import { clipAssetMessages, clipAssetProblems, clipAssetReport, projectArgument } from './clip-assets.js';
import { probeDuration, resolveBinary, truePeakLimiter } from './media.js';
import { startProgress } from './render-progress.js';
import { validateProject } from './validate.js';

export interface RenderOptions {
  projectDir: string;
  format?: FormatId;
  preview?: boolean;
  stillFrame?: number;
  stillScale?: number;
  out?: string;
  requireAudio?: boolean;
  /** Inclusive frame range, for test renders. */
  frames?: [number, number];
  /** Burn in English subtitles (only `en`, an episode's; a meme burns in its project's setting); the render is named `<format>.en.mp4`. */
  subtitles?: 'en';
}

export const FORMAT_IDS: FormatId[] = ['16x9', '9x16', '1x1', '4x5'];

/** The master format ID, derived from `formats.master.aspect` ("9:16" -> "9x16"). */
export function masterFormatId(config: Pick<ProjectConfig, 'formats'>): FormatId {
  const id = formatId(config.formats.master.aspect);
  if (!FORMAT_IDS.includes(id as FormatId)) {
    throw new ValidationError(
      `The master aspect ${config.formats.master.aspect} has no render format. Use one of ${FORMAT_IDS.join(', ')}.`,
    );
  }
  return id as FormatId;
}

/** Size and frame rate of a format: the master, or a derivative with the same aspect ID. */
export function formatConfig(config: Pick<ProjectConfig, 'formats'>, id: FormatId) {
  const master = config.formats.master;
  if (id === masterFormatId(config)) {
    return { width: master.width, height: master.height, fps: master.fps };
  }
  const derivative = config.formats.derivatives.find((item) => formatId(item.aspect) === id);
  if (!derivative) {
    const known = [masterFormatId(config), ...config.formats.derivatives.map((item) => formatId(item.aspect))];
    throw new ValidationError(`Format ${id} is not configured for this project. Configured: ${known.join(', ')}.`);
  }
  return { width: derivative.width, height: derivative.height, fps: master.fps };
}

/** An episode's chat lines with their sender names and effective times, for ChatWindow. */
function chatProps(project: LoadedProject): VideoProps['chat'] {
  const { script, effectiveTiming, characters } = project;
  if (!script?.chat || !effectiveTiming) return undefined;
  const messages: ChatMessage[] = [];
  for (const { line } of scriptLines(script)) {
    if (line.kind !== 'chat') continue;
    const timed = effectiveTiming.lines.find((candidate) => candidate.id === line.id);
    if (!timed) continue;
    const sender = characters?.characters.find((character) => character.id === line.speaker)?.name ?? line.speaker;
    messages.push({ id: line.id, sender, text: line.text, start: timed.start, end: timed.end });
  }
  return { cps: script.chat.cps, hold: script.chat.hold, messages };
}

export function publicAsset(path: string | undefined, projectRoot: string, root: string): string | undefined {
  if (!path) return undefined;
  const absolute = isAbsolute(path) ? path : resolve(projectRoot, path);
  const relativePath = relative(root, absolute);
  if (relativePath.startsWith('..')) {
    throw new ValidationError(`Asset ${path} is outside the repository; Remotion cannot serve it.`);
  }
  return relativePath.split(sep).join('/');
}

/**
 * `motion.props.chimes[].src` (project-relative audio files) and `motion.props.src` (a LottieLayer's file) as public
 * paths, so Remotion can serve them.
 */
function withPublicMotionFiles(motion: ResolvedShot['motion'], projectRoot: string, root: string): ResolvedShot['motion'] {
  const chimes = motion?.props?.chimes;
  const lottie = motion?.props?.src;
  const src = typeof lottie === 'string' && LOTTIE_SRC.test(lottie) ? lottie : undefined;
  if (!motion || (!Array.isArray(chimes) && !src)) return motion;
  return {
    ...motion,
    props: {
      ...motion.props,
      ...(src ? { src: publicAsset(src, projectRoot, root) } : {}),
      ...(Array.isArray(chimes) ? { chimes: chimes.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return entry;
        const cue = entry as Record<string, unknown>;
        return typeof cue.src === 'string' && cue.src.length > 0 ? { ...cue, src: publicAsset(cue.src, projectRoot, root) } : cue;
      }) } : {}),
    },
  };
}

/** A world shot with its world render's clip as its asset; without a clip it has none and draws the pending card. */
function withWorldClips(shots: ResolvedShot[], projectRoot: string, format: { width: number; height: number }): ResolvedShot[] {
  return shots.map((shot) =>
    shot.source === 'world'
      ? { ...shot, asset: playedWorldClip(shot.id, format, (file) => existsSync(join(projectRoot, file))) }
      : shot,
  );
}

/** The format id in a sibling file's name: `clip.9x16.mp4` beside `clip.mp4` is that shot's own picture for 9:16. */
function formatSuffix(format: { width: number; height: number }): string | undefined {
  const ratio = format.width / format.height;
  return ([['16x9', 16 / 9], ['9x16', 9 / 16], ['1x1', 1], ['4x5', 4 / 5]] as const).find(([, r]) => Math.abs(ratio - r) < 0.01)?.[0];
}

/** A footage shot with a file rendered for this format (`<asset>.<format>.<ext>`) plays that file instead of a crop. */
export function withFormatFootage(shots: ResolvedShot[], projectRoot: string, format: { width: number; height: number }): ResolvedShot[] {
  const id = formatSuffix(format);
  if (!id) return shots;
  return shots.map((shot) => {
    if (shot.source !== 'footage' || !shot.asset) return shot;
    const sibling = shot.asset.replace(/(\.[a-z0-9]+)$/i, `.${id}$1`);
    return sibling !== shot.asset && existsSync(join(projectRoot, sibling)) ? { ...shot, asset: sibling } : shot;
  });
}

function withPublicAssets(
  shots: ResolvedShot[],
  projectRoot: string,
  root: string,
): ResolvedShot[] {
  return shots.map((shot) => ({
    ...shot,
    asset: publicAsset(shot.asset, projectRoot, root),
    motion: withPublicMotionFiles(shot.motion, projectRoot, root),
    layers: shot.layers?.map((layer) => ({
      ...layer,
      asset: publicAsset(layer.asset, projectRoot, root),
    })),
  }));
}

/**
 * Fonts of the project's brand kit (project-local `brand/` wins over
 * `brand/<project.brand>/`), as public URLs. A family with a single file gets
 * the full weight range so variable fonts work; extra files default to 400.
 */
export async function brandFonts(projectDir: string, brandId: string, root: string): Promise<BrandFont[]> {
  const brand = await loadBrand(projectDir, brandId, root);
  if (!brand) return [];
  const counts = new Map<string, number>();
  for (const font of brand.kit.fonts) counts.set(font.family, (counts.get(font.family) ?? 0) + 1);
  const fonts: BrandFont[] = [];
  for (const font of brand.kit.fonts) {
    const absolute = resolve(brand.dir, font.file);
    if (!existsSync(absolute)) {
      console.warn(`Brand font ${font.family} is missing: ${absolute}`);
      continue;
    }
    const weight =
      font.weight !== undefined ? String(font.weight) : (counts.get(font.family) ?? 1) > 1 ? '400' : '100 900';
    fonts.push({ family: font.family, url: publicAsset(absolute, brand.dir, root)!, weight, style: font.style ?? 'normal' });
  }
  return fonts;
}

/**
 * A music video's post-credits track as the render plays it (ADR 0063): from
 * the song's end frame, while the track is built from the recorded scene. A
 * recorded scene without its built track, or whose built track's audio file is
 * missing, is refused whether audio is required or not, so no render leaves the
 * scene out or plays it silent. Only a missing song is tolerated without
 * `requireAudio`.
 */
function postCreditsSound(project: LoadedProject, root: string, fps: number): VideoProps['postCredits'] {
  const { config, state, timing, postCreditsTiming, paths } = project;
  if (config.kind !== 'music-video' || !hasPostCreditsScene(state)) return undefined;
  if (!postCreditsTiming || !timing) {
    throw new ValidationError(
      `${paths.root} has a post-credits scene, but its track is not built from it. Run post-credits-track before rendering.`,
    );
  }
  const file = join(paths.root, postCreditsTiming.audio.path);
  if (!existsSync(file)) throw new ValidationError(`Missing ${file}. Run post-credits-track before rendering.`);
  return { src: publicAsset(file, paths.root, root)!, fromFrame: Math.round(timing.audio.duration * fps) };
}

/**
 * A shot with a clip in-point (ST-217, ADR 0072): its clip must run from the in-point until the shot ends. The clip's
 * length is read from the file before the render starts; without `clipIn` nothing is read.
 */
function assertClipInPoints(shots: ResolvedShot[], projectRoot: string, fps: number): void {
  for (const shot of shots) {
    if (shot.clipIn === undefined || !shot.asset) continue;
    const file = isAbsolute(shot.asset) ? shot.asset : resolve(projectRoot, shot.asset);
    if (!existsSync(file)) throw new ValidationError(`${shot.id}: its clip ${shot.asset} is missing`);
    const clipSeconds = probeDuration(file);
    const missing = shot.clipIn + shot.durationInFrames / fps - clipSeconds;
    if (missing > 0) {
      throw new ValidationError(
        `${shot.id}: its clip ends ${missing.toFixed(2)} s before the shot does (clipIn ${shot.clipIn})`,
      );
    }
  }
}

export async function buildVideoProps(
  options: RenderOptions,
): Promise<{ props: VideoProps; resolved: ResolvedStoryboard; paths: ProjectPaths; motion: MotionManifest }> {
  const { project, resolved, inkLyrics, motion, localData, terminalRecordings } = await validateProject(options.projectDir);
  const root = repoRoot();
  const format = options.format ?? masterFormatId(project.config);
  const size = formatConfig(project.config, format);
  const paths = project.paths;
  assertClipInPoints(resolved.shots, paths.root, size.fps);

  const audioPath = join(paths.root, projectAudioPath(project.config));
  const hasAudio = existsSync(audioPath);
  if (options.requireAudio && !hasAudio) {
    throw new ValidationError(
      `Missing ${audioPath}. ${isScriptedKind(project.config.kind) ? 'Run episode-track' : 'Import the song'} before rendering.`,
    );
  }
  const audioSrc = hasAudio ? publicAsset(audioPath, paths.root, root) : undefined;
  const postCredits = postCreditsSound(project, root, size.fps);

  let subtitles: VideoProps['subtitles'];
  // The project's subtitle setting decides the cues: a meme burns them in, an episode only with --subtitles en,
  // and `off` means none (HS-263).
  const setting = subtitleLanguage(project.config);
  const language = options.subtitles ?? (kindProfile(project.config.kind).subtitleDefault === 'spoken' && setting !== 'off' ? setting : undefined);
  if (language) {
    // A music video's script is its post-credits scene, which has no subtitles (ADR 0063).
    if (project.config.kind === 'music-video') {
      throw new ValidationError('A music video has no burned-in subtitles; its post-credits scene has none either.');
    }
    if (!project.script || !project.effectiveTiming) {
      throw new ValidationError('Burned-in subtitles come from a script; this project has none.');
    }
    if (setting === 'off') {
      throw new ValidationError('The project sets subtitles off; remove "subtitles: off" from project.yaml to burn them in.');
    }
    if (options.subtitles && options.subtitles !== setting) {
      throw new ValidationError(`The project's subtitles are ${setting}; --subtitles ${options.subtitles} does not match it.`);
    }
    subtitles = subtitleCues(project.script, project.effectiveTiming, setting, project.config.release?.language).map(({ start, end, text }) => ({ start, end, text }));
  }

  // The local motion kit's data, props and files (ADR 0065); a project with none of them gets no key for them.
  const { shots, ...local } = localRenderValues(resolved.shots, motion.manifest, localData, (file) => publicAsset(file, paths.root, root)!);

  const props: VideoProps = {
    project: { slug: project.config.slug, title: project.config.title },
    format,
    width: size.width,
    height: size.height,
    fps: size.fps,
    durationInFrames: resolved.durationInFrames,
    audioSrc,
    ...(postCredits ? { postCredits } : {}),
    style: project.style!,
    characters: project.characters!,
    timing: project.effectiveTiming!,
    shots: withPublicAssets(withFormatFootage(withWorldClips(shots, paths.root, size), paths.root, size), paths.root, root),
    ...local,
    ...(isScriptedKind(project.config.kind) ? { chat: chatProps(project) } : {}),
    ...(Object.keys(terminalRecordings).length > 0 ? { terminalRecordings } : {}),
    ...(subtitles ? { subtitles } : {}),
    ...(inkLyrics ? { inkLyrics } : {}),
  };
  props.fonts = await brandFonts(paths.root, project.config.brand, root);
  return { props, resolved, paths, motion: motion.manifest };
}

export function outputPath(paths: Pick<ProjectPaths, 'renders'>, format: FormatId, preview: boolean, subtitles?: 'en'): string {
  return join(paths.renders, `${preview ? 'preview-' : ''}${format}${subtitles ? `.${subtitles}` : ''}.mp4`);
}

/**
 * Memory limits. Remotion's defaults size the <OffthreadVideo> frame cache and
 * the in-browser media cache at half of the free system memory each, which
 * fills a 48 GB WSL VM. All values can be overridden through the environment.
 */
const MB = 1024 * 1024;
function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}
/**
 * The browser's GL for a render: software GL (swangle) when any shot renders a 3D component of the registry, else
 * angle.
 */
export function renderGl(props: Pick<VideoProps, 'shots'>, motion: MotionManifest = BUILTIN_MOTION): 'swangle' | 'angle' {
  return usesThreeD(props.shots, motion) ? 'swangle' : 'angle';
}

/** The GL of one frame: what the segment that holds it renders with, so a still shows the pixels of the full render. */
export function frameGl(props: Pick<VideoProps, 'shots'>, motion: MotionManifest, frame: number): 'swangle' | 'angle' {
  return renderGl({ shots: props.shots.filter((shot) => shot.startFrame <= frame && shot.endFrame > frame) }, motion);
}

export interface RenderSegment {
  start: number;
  /** The last frame, included. */
  end: number;
  gl: 'swangle' | 'angle';
}

/**
 * The segments of a render, at most `segmentFrames` long. They also break where a 3D shot starts and ends, so only the
 * frames of 3D shots pay for software GL.
 */
export function renderSegments(
  props: Pick<VideoProps, 'shots'>,
  motion: MotionManifest,
  [first, last]: [number, number],
  segmentFrames: number,
): RenderSegment[] {
  const cuts = props.shots
    .filter((shot) => usesThreeD([shot], motion))
    .flatMap((shot) => [shot.startFrame, shot.endFrame])
    .sort((a, b) => a - b);
  const segments: RenderSegment[] = [];
  for (let start = first; start <= last; ) {
    const next = Math.min(last + 1, start + segmentFrames, cuts.find((cut) => cut > start) ?? Infinity);
    segments.push({ start, end: next - 1, gl: frameGl(props, motion, start) });
    start = next;
  }
  return segments;
}

export const renderLimits = () => ({
  // Every Chrome tab holds its own decoded frames, so memory scales with it: clamp to 2–4.
  concurrency: Math.min(4, Math.max(2, envInt('CORESLOPPER_RENDER_CONCURRENCY', 4))),
  offthreadVideoCacheSizeInBytes: envInt('CORESLOPPER_VIDEO_CACHE_MB', 2048) * MB,
  mediaCacheSizeInBytes: envInt('CORESLOPPER_MEDIA_CACHE_MB', 512) * MB,
  offthreadVideoThreads: 2,
  segmentSeconds: envInt('CORESLOPPER_SEGMENT_SECONDS', 60),
});

const STAGED_FILE = /\.(png|jpe?g|webp|avif|gif|svg|mp4|webm|mov|mkv|wav|mp3|m4a|aac|ogg|flac|ttf|otf|woff2?|json)$/i;

/** What a render's props can name files in, and the values that never do. */
type StagedProps = Partial<Pick<VideoProps, 'shots' | 'localFiles' | 'localData' | 'localProps' | 'terminalRecordings'>>;

/**
 * A shot without the values of its local components: those name files only at the manifest's asset paths, which
 * `localFiles` lists.
 */
function withoutLocalValues(shot: VideoProps['shots'][number]): unknown {
  if (!shot.motion) return shot;
  const { local: _local, props, ...motion } = shot.motion;
  const overlay = props?.overlay;
  const builtin = (entry: unknown): boolean => Object.hasOwn(BUILTIN_MOTION, String((entry as { component?: unknown } | null)?.component));
  return { ...shot, motion: { ...motion, props: Array.isArray(overlay) ? { ...props, overlay: overlay.filter(builtin) } : props } };
}

/**
 * Build a minimal public directory that exposes only the folders of the files
 * this render references, as symlinks: the files of a known type its props name, and every file of `localFiles`,
 * which a local motion component may draw whatever its type. Remotion copies its public directory into every
 * bundle; using the repository root copied node_modules, .git, .cache and all
 * projects (several GB) on each render. A terminal recording is text on screen and names no file, and a text that
 * spells a file of the root itself stays text: the root cannot be linked into its own public directory.
 */
export async function stagePublicDir(props: StagedProps, root: string, dir: string): Promise<number> {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const files = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      const file = normalize(value);
      if (STAGED_FILE.test(file) && !isAbsolute(file) && !file.startsWith('..') && dirname(file) !== '.' && existsSync(join(root, file))) {
        files.add(file);
      }
    } else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  const { terminalRecordings: _text, localData: _data, localProps: _props, shots, ...naming } = props;
  walk(naming);
  walk(shots?.map(withoutLocalValues));
  for (const file of props.localFiles ?? []) files.add(file);
  // Remotion's file server refuses symlinked files but follows symlinked
  // directories, so link the folders that hold the referenced files (the
  // outermost one wins when folders are nested).
  const folders = [...new Set([...files].map((file) => dirname(file)))].sort((a, b) => a.length - b.length);
  const linked: string[] = [];
  for (const folder of folders) {
    if (linked.some((parent) => folder === parent || folder.startsWith(`${parent}/`))) continue;
    linked.push(folder);
    const link = join(dir, folder);
    await mkdir(dirname(link), { recursive: true });
    await symlink(await realpath(join(root, folder)), link, 'dir');
  }
  return files.size;
}

/** Bundle the Remotion entry point with a public dir holding only the files `props` references. */
export async function bundleFor(
  props: StagedProps & { project: { slug: string } },
  root: string,
  workDir: string,
): Promise<string> {
  const publicDir = join(workDir, 'public');
  const staged = await stagePublicDir(props, root, publicDir);
  console.log(`Bundling Remotion composition for ${props.project.slug} (${staged} public files)...`);
  return bundle({
    entryPoint: join(root, 'packages/remotion/src/index.ts'),
    publicDir,
    symlinkPublicDir: true,
    webpackOverride: webpackOverrideFor(root),
  });
}

/** A one-shot sound of a shot (`motion.props.chimes`) on the render's timeline. */
export interface SoundCue {
  /** Public (repository-relative) path of the audio file. */
  src: string;
  /** Seconds from the start of the rendered range. */
  delay: number;
  /** Seconds to skip at the head of the file (`from`, plus the part before the range). */
  skip: number;
  /** Longest it may play: until its shot ends, its `duration` is over, or the range ends. */
  maxSeconds: number;
  gainDb: number;
}

/**
 * Sound cues of every shot's `motion.props.chimes` [{src, at (s from shot start), gainDb,
 * from? (s into the file), duration? (s it plays at most)}] inside the frame range
 * `first`..`last`. Remotion plays them as <Sequence>+<Audio> (`ShotChimes`); the segmented
 * render is muted, so the mux mixes the same cues into the soundtrack.
 */
export function soundCues(shots: VideoProps['shots'], fps: number, first: number, last: number): SoundCue[] {
  const rangeStart = first / fps;
  const rangeEnd = (last + 1) / fps;
  const cues: SoundCue[] = [];
  for (const shot of shots) {
    const chimes = shot.motion?.props?.chimes;
    if (!Array.isArray(chimes)) continue;
    const shotEnd = (shot.startFrame + shot.durationInFrames) / fps;
    for (const entry of chimes) {
      if (!entry || typeof entry !== 'object') continue;
      const { src, at, gainDb, from, duration } = entry as Record<string, unknown>;
      if (typeof src !== 'string' || src.length === 0) continue;
      const start = shot.startFrame / fps + (typeof at === 'number' && at > 0 ? at : 0);
      // `duration` caps a cue (a slice of a longer take); `from` skips into the file.
      const cap = typeof duration === 'number' && duration > 0 ? start + duration : Number.POSITIVE_INFINITY;
      const end = Math.min(shotEnd, rangeEnd, cap);
      if (start >= end || end <= rangeStart) continue;
      const skip = Math.max(0, rangeStart - start);
      const head = typeof from === 'number' && from > 0 ? from : 0;
      cues.push({
        src,
        delay: Math.max(0, start - rangeStart),
        skip: skip + head,
        maxSeconds: end - start - skip,
        gainDb: typeof gainDb === 'number' ? gainDb : 0,
      });
    }
  }
  return cues;
}

/**
 * ffmpeg inputs and filter that mix `cues` (inputs from index `firstInput`) over the soundtrack
 * at input 1. The soundtrack is mastered to the true-peak target already; a cue on top of a loud
 * passage would push the sum past it, so the mix ends in a true-peak limiter at `truePeakDbtp`.
 */
export function soundCueMix(cues: SoundCue[], root: string, firstInput = 2, truePeakDbtp = -1): { inputs: string[]; filter: string } {
  const inputs = cues.flatMap((cue) => ['-i', join(root, cue.src)]);
  const cueParts = cueFilters(cues, firstInput);
  const parts = ['[1:a]aformat=sample_rates=48000:channel_layouts=stereo[song]', ...cueParts.parts];
  const labels = ['[song]', ...cueParts.labels];
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0,${truePeakLimiter(truePeakDbtp)}[aout]`);
  return { inputs, filter: parts.join(';') };
}

/** One filter per cue, from input `firstInput` on: its slice, its gain, its delay. */
function cueFilters(cues: SoundCue[], firstInput: number): { parts: string[]; labels: string[] } {
  const parts: string[] = [];
  const labels: string[] = [];
  cues.forEach((cue, index) => {
    const label = `[cue${index}]`;
    const delayMs = Math.round(cue.delay * 1000);
    parts.push(
      `[${firstInput + index}:a]atrim=start=${cue.skip.toFixed(4)}:duration=${cue.maxSeconds.toFixed(4)},asetpts=PTS-STARTPTS,` +
        `aformat=sample_rates=48000:channel_layouts=stereo,volume=${cue.gainDb.toFixed(2)}dB,adelay=${delayMs}:all=1${label}`,
    );
    labels.push(label);
  });
  return { parts, labels };
}

export interface SoundtrackOptions {
  /** The repository root the public paths are relative to. */
  root: string;
  fps: number;
  /** The rendered frame range, inclusive. */
  first: number;
  last: number;
  /** Public path of the song (or an episode's or a meme's track). */
  song?: string;
  /** A music video's post-credits track and the song's end frame, where it starts (ADR 0063). */
  scene?: VideoProps['postCredits'];
  cues: SoundCue[];
  truePeakDbtp: number;
}

/**
 * The ffmpeg inputs (from index 1, after the joined video) and the mapping of a
 * render's sound in the frame range: the song up to its end frame, then the
 * post-credits track, plus the shots' sound cues. A song alone is muxed as it
 * is; anything mixed ends in the true-peak limiter, which covers the whole.
 * Undefined when the range has no sound.
 */
export function soundtrack(options: SoundtrackOptions): { inputs: string[]; map: string[] } | undefined {
  const { root, fps, first, last, song, scene, truePeakDbtp } = options;
  const rangeStart = first / fps;
  const duration = (last - first + 1) / fps;
  const rangeEnd = rangeStart + duration;
  const sceneStart = scene ? scene.fromFrame / fps : Number.POSITIVE_INFINITY;
  const inputs: string[] = [];
  const parts: string[] = [];
  const labels: string[] = [];
  let next = 1;
  if (song && rangeStart < sceneStart) {
    inputs.push('-ss', rangeStart.toFixed(6), '-t', Math.min(duration, sceneStart - rangeStart).toFixed(6), '-i', join(root, song));
    parts.push(`[${next}:a]aformat=sample_rates=48000:channel_layouts=stereo[song]`);
    labels.push('[song]');
    next += 1;
  }
  const playsScene = scene !== undefined && rangeEnd > sceneStart;
  if (playsScene) {
    const skip = Math.max(0, rangeStart - sceneStart);
    inputs.push(...(skip > 0 ? ['-ss', skip.toFixed(6)] : []), '-i', join(root, scene.src));
    const delayMs = Math.round(Math.max(0, sceneStart - rangeStart) * 1000);
    parts.push(`[${next}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${delayMs}:all=1[scene]`);
    labels.push('[scene]');
    next += 1;
  }
  if (labels.length === 0) return undefined;
  if (!playsScene) {
    if (options.cues.length === 0) return { inputs, map: ['-map', '1:a:0'] };
    const mix = soundCueMix(options.cues, root, next, truePeakDbtp);
    return { inputs: [...inputs, ...mix.inputs], map: ['-filter_complex', mix.filter, '-map', '[aout]'] };
  }
  const cues = cueFilters(options.cues, next);
  inputs.push(...options.cues.flatMap((cue) => ['-i', join(root, cue.src)]));
  const all = [...labels, ...cues.labels];
  const filter = [
    ...parts,
    ...cues.parts,
    `${all.join('')}amix=inputs=${all.length}:duration=longest:dropout_transition=0:normalize=0,${truePeakLimiter(truePeakDbtp)}[aout]`,
  ].join(';');
  return { inputs, map: ['-filter_complex', filter, '-map', '[aout]'] };
}

export interface JoinOptions {
  segmentFiles: string[];
  workDir: string;
  props: VideoProps;
  root: string;
  /** The rendered frame range, inclusive. */
  first: number;
  last: number;
  output: string;
}

/**
 * Join the muted segments with the concat demuxer (stream copy, no re-encode)
 * and add the render's sound in the same pass (`soundtrack`); the result is
 * written in `workDir` and then copied over `output`.
 */
export async function joinAndMux(options: JoinOptions): Promise<void> {
  const { segmentFiles, workDir, props, root, first, last, output } = options;
  console.log(`Joining ${segmentFiles.length} segment(s) and muxing audio...`);
  const listFile = join(workDir, 'segments.txt');
  await writeFile(listFile, segmentFiles.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join('\n') + '\n');
  await ensureDir(dirname(output));
  const duration = (last - first + 1) / props.fps;
  const scene = props.postCredits && existsSync(join(root, props.postCredits.src)) ? props.postCredits : undefined;
  const hasSound = Boolean(props.audioSrc || scene);
  // Per-shot sound cues (`motion.props.chimes`) are mixed over the soundtrack.
  const cues = hasSound ? soundCues(props.shots, props.fps, first, last).filter((cue) => existsSync(join(root, cue.src))) : [];
  if (cues.length > 0) console.log(`  mixing ${cues.length} sound cue(s)`);
  const sound = soundtrack({
    root,
    fps: props.fps,
    first,
    last,
    song: props.audioSrc,
    scene,
    cues,
    truePeakDbtp: cues.length > 0 || scene ? (await loadDefaults(root)).render.true_peak_dbtp : -1,
  });
  const tempOutput = join(workDir, 'joined.mp4');
  await runFfmpeg([
    '-threads', '6',
    '-f', 'concat', '-safe', '0', '-i', listFile,
    ...(sound?.inputs ?? []),
    '-map', '0:v:0',
    ...(sound ? [...sound.map, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : []),
    '-c:v', 'copy',
    '-t', duration.toFixed(6),
    '-movflags', '+faststart',
    tempOutput,
  ]);
  // Write locally first, then copy (streamed) to the possibly external renders/ folder.
  await rm(output, { force: true });
  await copyFile(tempOutput, output);
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    // Piped through this process, so a quiet render's log (command-log.ts) holds ffmpeg's errors too.
    const child = spawn(resolveBinary('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk: Buffer) => process.stdout.write(chunk));
    child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolvePromise() : reject(new Error(`ffmpeg exited with code ${code}`)),
    );
  });
}

/** The state.json artifact keys of a format's render: what it was made from, and the file it produced. */
export function renderArtifactKeys(file: string): { inputs: string; file: string } {
  return { inputs: `render:${file}:inputs`, file: `render:${file}:sha256` };
}

/**
 * A hash of everything that decides a full render's pixels and sound: the
 * props (storyboard, timing, style, assets, fonts), the audio file's bytes and
 * a post-credits track's bytes (ADR 0063), and the bytes of the world clips
 * the film plays, so a new world render makes the format renders stale
 * (ADR 0075). Without a track or a world clip the hash is the one of before,
 * so an existing render keeps its record.
 */
export async function renderInputsHash(props: VideoProps, root = repoRoot()): Promise<string> {
  const audio = props.audioSrc ? join(root, props.audioSrc) : undefined;
  const audioHash = audio && existsSync(audio) ? await hashFileStream(audio) : null;
  const track = props.postCredits ? join(root, props.postCredits.src) : undefined;
  const postCreditsHash = track ? (existsSync(track) ? await hashFileStream(track) : null) : undefined;
  const worldClipHashes: Record<string, string | null> = {};
  for (const shot of props.shots) {
    if (shot.source !== 'world' || !shot.asset) continue;
    const clip = join(root, shot.asset);
    worldClipHashes[shot.asset] = existsSync(clip) ? await hashFileStream(clip) : null;
  }
  const worlds = Object.keys(worldClipHashes).length > 0 ? { worldClipHashes } : {};
  return createHash('sha256')
    .update(JSON.stringify({ props, audioHash, crf: 18, ...(postCreditsHash !== undefined ? { postCreditsHash } : {}), ...worlds }))
    .digest('hex');
}

/** Record a finished full render in state.json, so `release` can tell a current render from a stale one. */
async function recordRender(projectDir: string, output: string, inputs: string): Promise<void> {
  const project = await loadProject(projectDir);
  const key = relative(project.paths.root, output).split(sep).join('/');
  if (key.startsWith('..')) return;
  const keys = renderArtifactKeys(key);
  project.state.artifacts[keys.inputs] = inputs;
  project.state.artifacts[keys.file] = await hashFileStream(output);
  project.state.updatedAt = new Date().toISOString();
  await saveState(project.paths.state, project.state);
}

export async function renderProject(options: RenderOptions): Promise<string> {
  const { props, paths, motion, resolved } = await buildVideoProps(options);
  // The storyboard alone says what a shot plays. There is no fallback to `assets/clips/<shot>.mp4` for a shot that
  // names nothing: the shot may play a still or another shot's clip on purpose, a mixed shot's layers could not tell
  // which of them the file belongs to, and QA, the contact sheet and the board read the storyboard, not the folder
  // (docs/pipeline.md, asset production). An AI shot without a file renders the ASSET PENDING placeholder, and the
  // render says so.
  const pending = clipAssetProblems(resolved.shots, (asset) => existsSync(resolve(paths.root, asset)));
  for (const message of clipAssetMessages(clipAssetReport(pending), projectArgument(paths.root))) console.warn(`! ${message}`);
  const root = repoRoot();
  const format = props.format;
  const preview = options.preview ?? false;
  const limits = renderLimits();
  const outputLocation = options.out
    ? resolve(process.cwd(), options.out)
    : outputPath(paths, format, preview, options.subtitles);
  await ensureDir(paths.renders);

  // Work files stay on the Linux filesystem (fast, never on a /mnt drive);
  // only the finished file is written to `renders/`.
  const workDir = join(
    root,
    '.cache',
    'render',
    `${props.project.slug}-${options.stillFrame !== undefined ? 'still' : `${format}${preview ? '-preview' : ''}${options.subtitles ? `-${options.subtitles}` : ''}`}`,
  );
  await mkdir(workDir, { recursive: true });
  const serveUrl = await bundleFor(props, root, workDir);
  try {
    const composition = await selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });

    if (options.stillFrame !== undefined) {
      const output = join(paths.renders, `still-${options.stillFrame}.png`);
      await renderStill({
        composition,
        serveUrl,
        output,
        frame: options.stillFrame,
        inputProps: props,
        imageFormat: 'png',
        scale: options.stillScale ?? 1,
        chromiumOptions: { gl: frameGl(props, motion, options.stillFrame) },
        overwrite: true,
        offthreadVideoCacheSizeInBytes: limits.offthreadVideoCacheSizeInBytes,
        mediaCacheSizeInBytes: limits.mediaCacheSizeInBytes,
      });
      console.log(`Still written to ${output}`);
      return output;
    }

    const [first, last] = options.frames ?? [0, props.durationInFrames - 1];
    const segmentFrames = limits.segmentSeconds * props.fps;
    const segments = renderSegments(props, motion, [first, last], segmentFrames);
    const software = segments.filter((segment) => segment.gl === 'swangle').length;
    console.log(
      `Rendering ${props.format} ${props.width}x${props.height} @ ${props.fps}fps, frames ${first}-${last} ` +
        `in ${segments.length} segment(s) of ≤${limits.segmentSeconds}s, concurrency ${limits.concurrency}` +
        `${software > 0 ? ` (${software} with 3D: software GL, concurrency 1)` : ''}...`,
    );

    // Segments are cached by a hash of everything that affects their pixels,
    // so an interrupted render resumes with the next missing segment.
    const settingsHash = createHash('sha256')
      .update(JSON.stringify({ props, preview, crf: preview ? 22 : 18 }))
      // The components too: a changed component must not resume from the segments of the old one.
      .update(existsSync(join(serveUrl, 'bundle.js')) ? await readFile(join(serveUrl, 'bundle.js')) : '')
      .digest('hex')
      .slice(0, 12);
    const segmentFiles: string[] = [];
    const progress = await startProgress(paths.review, outputLocation, last - first + 1);
    try {
      for (const [index, { start, end, gl }] of segments.entries()) {
        const file = join(workDir, `seg-${settingsHash}-${start}-${end}.mp4`);
        segmentFiles.push(file);
        const before = start - first;
        if (existsSync(`${file}.done`)) {
          console.log(`  segment ${index + 1}/${segments.length} (frames ${start}-${end}) cached`);
          await progress.update(before + end - start + 1);
          continue;
        }
        console.log(`  segment ${index + 1}/${segments.length} (frames ${start}-${end})${gl === 'swangle' ? ' 3D' : ''}`);
        let lastReported = -1;
        // A fresh browser and compositor per segment: caches and leaks never
        // outlive one segment. Video only; the song (and any sound cues) is muxed once at the end.
        await renderMedia({
          composition,
          serveUrl,
          codec: 'h264',
          outputLocation: file,
          inputProps: props,
          frameRange: [start, end],
          muted: true,
          crf: preview ? 22 : 18,
          pixelFormat: 'yuv420p',
          scale: preview ? 0.5 : 1,
          overwrite: true,
          concurrency: gl === 'swangle' ? 1 : limits.concurrency,
          offthreadVideoCacheSizeInBytes: limits.offthreadVideoCacheSizeInBytes,
          mediaCacheSizeInBytes: limits.mediaCacheSizeInBytes,
          offthreadVideoThreads: limits.offthreadVideoThreads,
          chromiumOptions: { gl },
          onProgress: ({ progress: share }) => {
            void progress.update(before + share * (end - start + 1));
            const percent = Math.round(share * 100);
            if (percent >= lastReported + 25) {
              lastReported = percent;
              console.log(`    ${percent}%`);
            }
          },
        });
        await writeFile(`${file}.done`, '');
      }

      await joinAndMux({ segmentFiles, workDir, props, root, first, last, output: outputLocation });
      await rm(workDir, { recursive: true, force: true });
      if (!preview && !options.frames && !options.out) {
        await recordRender(options.projectDir, outputLocation, await renderInputsHash(props, root));
      }
      await progress.done();
      console.log(`Render written to ${outputLocation}`);
      return outputLocation;
    } catch (error) {
      await progress.fail((error as Error).message.split('\n')[0]!.slice(0, 300));
      throw error;
    }
  } finally {
    await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
    await rm(join(workDir, 'public'), { recursive: true, force: true }).catch(() => undefined);
  }
}
