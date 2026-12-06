import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import {
  ValidationError,
  ensureDir,
  hasPostCreditsScene,
  hashFileStream,
  loadDefaults,
  loadProject,
  repoRoot,
  resolveAnchor,
  writeJsonAtomic,
  ShortRecordSchema,
  type ShortRecord,
  type Anchor,
  type Storyboard,
  type Timing,
} from '@coreslopper/core';
import { resolveBinary, truePeakLimiter } from './media.js';
import {
  SHORT_MAX_SECONDS,
  SHORT_TARGET_SECONDS,
  shortPaths,
  shortProblems,
  shortRecordPath,
  shortsDir,
  type ShortProbe,
} from './release-files.js';

/**
 * Audio fades of a Short, in seconds: a start just long enough not to click (a
 * longer one eats the first syllable of the hook line) and a longer tail.
 */
export const SHORT_FADE_IN = 0.02;
export const SHORT_FADE_OUT = 0.4;

const EDGE_OFFSET = /^(start|end|\d+)([+-]\d+(?:\.\d+)?)?$/;

/**
 * Parse a Short boundary: seconds (`42.5`) or a symbolic anchor of the timing,
 * the same kinds the storyboard uses:
 *
 * - `section:<id>[:start|end]`, `line:<id>[:start|end]`
 * - `word:<line>:<index>[:start|end]`
 * - `beat:<n>`, `downbeat:<n>`
 *
 * An offset in seconds may follow the last part: `section:chorus_1:end-0.5`,
 * `beat:64+0.1`. The edge defaults to `start`.
 */
export function parseTimePoint(value: string): Anchor {
  const text = value.trim();
  if (/^\d+(\.\d+)?$/.test(text)) return { type: 'time', seconds: Number(text) };
  const parts = text.split(':');
  const type = parts[0];
  const usage = `Invalid time "${value}". Use seconds or section:<id>[:start|end], line:<id>[:start|end], word:<line>:<n>[:start|end], beat:<n>, downbeat:<n>, with an optional offset such as :end-0.5.`;
  // Split an offset off the last part, but only after an edge or an index, so ids with dashes stay whole.
  let offset = 0;
  const last = parts[parts.length - 1] ?? '';
  const match = EDGE_OFFSET.exec(last);
  if (parts.length > 1 && match) {
    parts[parts.length - 1] = match[1]!;
    offset = match[2] ? Number(match[2]) : 0;
  }
  const edge = (part: string | undefined): 'start' | 'end' => {
    if (part === undefined || part === 'start') return 'start';
    if (part === 'end') return 'end';
    throw new ValidationError(usage);
  };
  const index = (part: string | undefined): number => {
    if (part === undefined || !/^\d+$/.test(part)) throw new ValidationError(usage);
    return Number(part);
  };
  switch (type) {
    case 'section':
    case 'line': {
      if (parts.length < 2 || parts.length > 3 || !parts[1]) throw new ValidationError(usage);
      return { type, id: parts[1], edge: edge(parts[2]), offset };
    }
    case 'word': {
      if (parts.length < 3 || parts.length > 4 || !parts[1]) throw new ValidationError(usage);
      return { type, line: parts[1], index: index(parts[2]), edge: edge(parts[3]), offset };
    }
    case 'beat':
    case 'downbeat': {
      if (parts.length !== 2) throw new ValidationError(usage);
      return { type, index: index(parts[1]), offset };
    }
    default:
      throw new ValidationError(usage);
  }
}

export interface ShortWindow {
  start: number;
  end: number;
  duration: number;
  /** The line the Short starts on, when `--from` is a line or word start without an offset. */
  startLine?: string;
  /** A loop cut: its whole bars, and the end `--to` resolved to before it moved. */
  loop?: { bars: number; requestedEnd: number };
  warnings: string[];
}

/** The line a start point names: a line or word start anchor without an offset. */
function hookLineOf(anchor: Anchor): string | undefined {
  if (anchor.type === 'line' && anchor.edge === 'start' && anchor.offset === 0) return anchor.id;
  if (anchor.type === 'word' && anchor.edge === 'start' && anchor.offset === 0) return anchor.line;
  return undefined;
}

/** The warning for an end that is off a bar boundary (a line end without downbeats); undefined when clean or unknown. */
function endWarning(end: number, timing: Timing | undefined, fps: number): string | undefined {
  if (!timing) return undefined;
  const tolerance = 1 / fps + 1e-9;
  if (timing.downbeats.length === 0) {
    if (timing.lines.some((line) => Math.abs(line.end - end) <= tolerance)) return undefined;
    return `The Short does not end on a line end (${end.toFixed(2)} s).`;
  }
  if (timing.downbeats.some((downbeat) => Math.abs(downbeat - end) <= tolerance)) return undefined;
  const after = timing.downbeats.findIndex((downbeat) => downbeat > end);
  const before = after < 0 ? timing.downbeats.length - 1 : after - 1;
  const near = [before, after]
    .filter((index) => index >= 0)
    .map((index) => `downbeat:${index} (${timing.downbeats[index]!.toFixed(2)} s)`);
  return `The Short does not end on a bar boundary (${end.toFixed(2)} s); the nearest downbeat${near.length > 1 ? 's are' : ' is'} ${near.join(' and ')}.`;
}

export interface ShortWindowOptions {
  /** The song's end, when a post-credits scene follows it. */
  songEnd?: number;
  target?: { min: number; max: number };
  /** A loop cut: whole bars, no fade-out. */
  loop?: boolean;
}

/**
 * Resolve `--from` and `--to` against the timing and snap both to whole video
 * frames. Fails when the window is empty or longer than 60 s, and, given the
 * song's end, when it ends after the song: a Short never reaches into a music
 * video's post-credits scene (ADR 0063). Warns, and still cuts, outside the Short
 * target, when the start names no hook line and when the end is off a bar
 * boundary (ADR 0066).
 */
export function shortWindow(
  from: string,
  to: string,
  timing: Timing | undefined,
  fps: number,
  { songEnd, target = SHORT_TARGET_SECONDS, loop = false }: ShortWindowOptions = {},
): ShortWindow {
  const fromAnchor = parseTimePoint(from);
  const resolvePoint = (value: string, parsed = value === from ? fromAnchor : parseTimePoint(value)) => {
    const anchor = parsed;
    if (anchor.type === 'time') return anchor.seconds;
    if (!timing) throw new ValidationError(`"${value}" is an anchor, but the project has no timing.json; use seconds.`);
    return resolveAnchor(anchor, timing);
  };
  const snap = (seconds: number) => Math.round(seconds * fps) / fps;
  const start = snap(resolvePoint(from));
  let end = snap(resolvePoint(to));
  let loopCut: ShortWindow['loop'];
  if (loop) {
    const downbeats = timing?.downbeats ?? [];
    if (downbeats.length === 0) throw new ValidationError('--loop needs bars, and this timing has no downbeats.');
    const tolerance = 1e-6;
    const first = downbeats.findIndex((downbeat) => downbeat >= start - tolerance);
    if (first < 0 || first === downbeats.length - 1) {
      throw new ValidationError(`--loop needs a downbeat after ${start.toFixed(2)} s and one bar after it; the timing has none.`);
    }
    const pickup = downbeats[first]! - start;
    // The downbeat after the first one that lies nearest to --to (the earlier on a tie), at least one bar on.
    let last = first + 1;
    for (let index = first + 2; index < downbeats.length; index += 1) {
      if (Math.abs(downbeats[index]! - end) < Math.abs(downbeats[last]! - end) - 1e-9) last = index;
    }
    loopCut = { bars: last - first, requestedEnd: end };
    end = snap(downbeats[last]! - pickup);
  }
  const duration = Number((end - start).toFixed(6));
  if (duration <= 0) {
    throw new ValidationError(`The Short ends before it starts: ${start.toFixed(3)} s to ${end.toFixed(3)} s.`);
  }
  if (duration > SHORT_MAX_SECONDS) {
    throw new ValidationError(`The Short is ${duration.toFixed(2)} s long; the limit is ${SHORT_MAX_SECONDS} s. Pick a later --from or an earlier --to.`);
  }
  // The song's end snapped like the window, so a cut to the song's last edge stays inside it.
  if (songEnd !== undefined && end > snap(songEnd) + 1e-9) {
    throw new ValidationError(
      `The Short ends at ${end.toFixed(2)} s, after the song ends at ${songEnd.toFixed(2)} s; a Short stays inside the song and never reaches into the post-credits scene. Pick an earlier --to.`,
    );
  }
  const warnings: string[] = [];
  if (duration < target.min || duration > target.max) warnings.push(`${duration.toFixed(1)} s is outside the ${target.min}–${target.max} s target.`);
  const startLine = hookLineOf(fromAnchor);
  if (!startLine) warnings.push(`The Short does not start on a line or word: "${from}" names no hook line.`);
  // A loop cut lasts whole bars from its start, so the bar-boundary warning does not apply to it.
  const endProblem = loopCut ? undefined : endWarning(end, timing, fps);
  if (endProblem) warnings.push(endProblem);
  return { start, end, duration, ...(startLine ? { startLine } : {}), ...(loopCut ? { loop: loopCut } : {}), warnings };
}

/**
 * The audio fade as a frame-evaluated `volume` expression. The `afade` filter
 * is missing from some bundled ffmpeg builds; `volume` is in all of them.
 */
export function shortFadeFilter(duration: number, fadeIn = SHORT_FADE_IN, fadeOut: number | null = SHORT_FADE_OUT): string {
  const d = duration.toFixed(3);
  // No fade-out (a loop cut): the last sample plays at full volume, so the first one follows it in step.
  const tail = fadeOut === null ? '' : `*min(1,max(0,(${d}-t)/${fadeOut}))`;
  return `asetpts=PTS-STARTPTS,volume=volume='min(1,t/${fadeIn})${tail}':eval=frame`;
}

/**
 * ffmpeg arguments for a frame-accurate re-encode of one Short: input seek,
 * the render's frame rate and an exact frame count, H.264 crf 18, AAC 192k,
 * 6 threads. The audio ends in a true-peak limiter at `truePeakDbtp`, because
 * the AAC re-encode of a master that sits at the target can overshoot it.
 */
export function shortFfmpegArgs(
  input: string,
  output: string,
  window: Pick<ShortWindow, 'start' | 'duration' | 'loop'>,
  fps: number,
  truePeakDbtp = -1,
): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-ss',
    window.start.toFixed(3),
    '-i',
    input,
    '-t',
    window.duration.toFixed(3),
    '-vf',
    'setpts=PTS-STARTPTS',
    '-r',
    String(fps),
    '-frames:v',
    String(Math.round(window.duration * fps)),
    '-af',
    `${shortFadeFilter(window.duration, SHORT_FADE_IN, window.loop ? null : SHORT_FADE_OUT)},${truePeakLimiter(truePeakDbtp)}`,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-threads',
    '6',
    '-movflags',
    '+faststart',
    output,
  ];
}

/** Width, height, and duration of a video file through ffprobe. */
export function probeVideo(path: string): Omit<ShortProbe, 'name'> {
  const ffprobe = resolveBinary('ffprobe');
  const raw = execFileSync(
    ffprobe,
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', path],
    { encoding: 'utf8' },
  );
  const data = JSON.parse(raw) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
  return {
    width: data.streams?.[0]?.width ?? 0,
    height: data.streams?.[0]?.height ?? 0,
    duration: Number(data.format?.duration ?? 0),
  };
}

export interface ShortOptions {
  projectDir: string;
  from: string;
  to: string;
  name: string;
  /** A loop cut: whole bars, no fade-out. */
  loop?: boolean;
  /** The workspace root whose config/defaults.yaml holds the Short target. Defaults to the repository root. */
  root?: string;
  /** Media tools and the clock; the defaults run ffprobe, ffmpeg and the system clock. */
  deps?: Partial<ShortDeps>;
}

export interface ShortDeps {
  probe: (path: string) => Omit<ShortProbe, 'name'>;
  ffmpeg: (args: string[]) => void;
  now: () => Date;
}

const defaultDeps: ShortDeps = {
  probe: probeVideo,
  ffmpeg: (args) => {
    execFileSync(resolveBinary('ffmpeg'), args, { stdio: 'inherit' });
  },
  now: () => new Date(),
};

/** The opening frames of one Short, `<name>-opening-<n>.jpg` – never those of a Short whose name only starts like it. */
export const openingFramePattern = (name: string): RegExp => new RegExp(`^${name}-opening-\\d+\\.jpg$`);

/** The name of a Short as typed: `Z1-intro` or `Z1-intro-9x16(.mp4)`; letters, digits and dashes only. */
export function shortNameArg(value: string): string {
  const name = value.replace(/-9x16(\.mp4)?$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(name)) {
    throw new ValidationError('A Short name is letters, digits, and dashes, e.g. Z1-intro.');
  }
  return name;
}

/**
 * The Short opener a Short starts on (ST-134, ADR 0066): the shot with `shortOpener: true` whose start lies within one
 * frame of the Short's start. A storyboard that marks openers and none matches gives a warning; one that marks none, none.
 */
export function shortOpenerOf(
  storyboard: Storyboard | undefined,
  timing: Timing | undefined,
  start: number,
  fps: number,
): { opener?: string; warning?: string } {
  if (!storyboard || !timing) return {};
  const openers = storyboard.shots.flatMap((shot) => {
    if (!shot.shortOpener) return [];
    try {
      return [{ id: shot.id, start: resolveAnchor(shot.start, timing) as number | undefined }];
    } catch {
      // An anchor that no longer resolves cannot match, but the shot is still marked: the warning names it.
      return [{ id: shot.id, start: undefined }];
    }
  });
  if (openers.length === 0) return {};
  const tolerance = 1 / fps + 1e-9;
  const match = openers.find((opener) => opener.start !== undefined && Math.abs(opener.start - start) <= tolerance);
  if (match) return { opener: match.id };
  const names = openers.map((opener) => (opener.start === undefined ? `${opener.id} (start not resolvable)` : opener.id));
  return { warning: `The Short does not start on a Short opener; the storyboard marks ${names.join(', ')}.` };
}

/** Cut one Short from `renders/9x16.mp4` into `renders/shorts/<name>-9x16.mp4`. */
export async function cutShort(options: ShortOptions): Promise<string> {
  const deps: ShortDeps = { ...defaultDeps, ...options.deps };
  const project = await loadProject(options.projectDir);
  const name = shortNameArg(options.name);
  const source = join(project.paths.renders, '9x16.mp4');
  if (!existsSync(source)) {
    throw new ValidationError(
      `${relative(project.paths.root, source)} is missing. Shorts are cut from the 9:16 render: add 9:16 to formats in project.yaml and run render --format 9x16 first.`,
    );
  }
  const vertical = [project.config.formats.master, ...project.config.formats.derivatives].find((format) => format.aspect === '9:16');
  const fps = vertical?.fps ?? project.config.formats.master.fps;
  const songEnd = hasPostCreditsScene(project.state) ? project.timing?.audio.duration : undefined;
  const defaults = await loadDefaults(options.root ?? repoRoot());
  const window = shortWindow(options.from, options.to, project.effectiveTiming, fps, {
    ...(songEnd !== undefined ? { songEnd } : {}),
    target: defaults.shorts.target_seconds,
    loop: options.loop === true,
  });
  const opener = shortOpenerOf(project.storyboard, project.effectiveTiming, window.start, fps);
  const probe = deps.probe(source);
  const sourceProblems = shortProblems({ name: '9x16', ...probe, duration: 0 });
  if (sourceProblems.length) throw new ValidationError(`${relative(project.paths.root, source)} is not a 9:16 render`, sourceProblems);
  if (window.end > probe.duration + 1 / fps) {
    throw new ValidationError(`The Short ends at ${window.end.toFixed(2)} s; the render is ${probe.duration.toFixed(2)} s long.`);
  }

  const output = shortPaths(project.paths.renders, name).video;
  const shorts = shortsDir(project.paths.renders);
  await ensureDir(shorts);
  // An opening verdict belongs to one cut: once the window and the source passed, the earlier record and
  // opening frames go, so a run that fails later leaves nothing that describes another cut.
  await rm(shortRecordPath(project.paths.renders, name), { force: true });
  const frames = openingFramePattern(name);
  for (const file of await readdir(shorts)) if (frames.test(file)) await rm(join(shorts, file), { force: true });
  deps.ffmpeg(shortFfmpegArgs(source, output, window, fps, defaults.render.true_peak_dbtp));
  const result = deps.probe(output);
  const problems = shortProblems({ name, ...result });
  if (problems.length) throw new ValidationError(`Short ${output} failed its checks`, problems);
  const record: ShortRecord = {
    version: 1,
    name,
    from: options.from,
    to: options.to,
    start: window.start,
    end: window.end,
    duration: window.duration,
    fps,
    ...(window.loop ? { loop: true as const, bars: window.loop.bars } : { loop: false as const }),
    ...(window.startLine ? { start_line: window.startLine } : {}),
    ...(opener.opener ? { opener: opener.opener } : {}),
    source: { file: relative(project.paths.root, source).split('\\').join('/'), sha256: await hashFileStream(source) },
    cut_at: deps.now().toISOString(),
  };
  await writeJsonAtomic(shortRecordPath(project.paths.renders, name), ShortRecordSchema.parse(record));
  if (window.loop) {
    const { bars, requestedEnd } = window.loop;
    console.log(
      window.end === requestedEnd
        ? `Loop: ${bars} bars.`
        : `Loop: end moved from ${requestedEnd.toFixed(2)} s to ${window.end.toFixed(2)} s (${bars} bars).`,
    );
  }
  const warnings = [...window.warnings];
  if (opener.warning) warnings.push(opener.warning);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  console.log(
    `Short ${window.start.toFixed(2)}–${window.end.toFixed(2)} s (${result.duration.toFixed(1)} s) written to ${relative(process.cwd(), output) || output}`,
  );
  return output;
}
