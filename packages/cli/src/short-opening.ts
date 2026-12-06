import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  ShortOpeningSchema,
  ShortRecordSchema,
  ValidationError,
  loadProject,
  writeJsonAtomic,
  type ShortOpening,
  type ShortRecord,
} from '@coreslopper/core';
import { resolveBinary } from './media.js';
import { claudeOutput, claudeRunner } from './claude-agent.js';
import { readShortRecord, shortPaths, shortRecordPath, shortsDir } from './release-files.js';
import { probeVideo, shortNameArg } from './short.js';

/** The moments of a Short the opening judge sees, in seconds, and the digits of the frame file that names each. */
export const OPENING_TIMES = [0, 0.5, 1, 2] as const;
const OPENING_FRAME_WIDTH = 360;
/** A pixel under this share of full luma counts as near-black. */
const NEAR_BLACK_LUMA = 0.1;
/** The judge's reading of the last frame sits this far before the end, so it falls on a frame the file has. */
const LAST_FRAME_BACK = 0.05;

export interface ShortOpeningDeps {
  probe: (path: string) => { duration: number };
  /** Write the frame at `seconds` of `video` as a JPEG, 360 px wide, to `output`. */
  extractFrame: (video: string, seconds: number, output: string) => void;
  /** The share of pixels under 10 % luma in an image, 0 to 1. */
  nearBlack: (image: string) => number;
  /** Run the opening judge on a prompt whose files lie in `frameDir`; its raw answer. */
  judge: (prompt: string, frameDir: string) => Promise<string>;
  now: () => Date;
}

export interface ShortOpeningOptions {
  projectDir: string;
  name: string;
  deps?: Partial<ShortOpeningDeps>;
}

/** `<name>-opening-0500.jpg` for the frame at 0.5 s. */
export function openingFrameName(name: string, seconds: number): string {
  return `${name}-opening-${String(Math.round(seconds * 1000)).padStart(4, '0')}.jpg`;
}

function extractFrame(video: string, seconds: number, output: string): void {
  execFileSync(
    resolveBinary('ffmpeg'),
    ['-y', '-v', 'error', '-ss', seconds.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${OPENING_FRAME_WIDTH}:-2`, '-q:v', '3', output],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

function nearBlack(image: string): number {
  const gray = execFileSync(
    resolveBinary('ffmpeg'),
    ['-v', 'error', '-i', image, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  if (gray.length === 0) throw new ValidationError(`Could not read ${image} to measure its near-black share.`);
  let dark = 0;
  for (const luma of gray) if (luma < NEAR_BLACK_LUMA * 255) dark += 1;
  return dark / gray.length;
}

const defaultDeps: ShortOpeningDeps = {
  probe: probeVideo,
  extractFrame,
  nearBlack,
  // The cwd stays the workspace so `--agent opening-judge` resolves; the frames lie in a temp dir the run may read.
  judge: (prompt, frameDir) => claudeRunner(process.cwd(), [frameDir], { agent: 'opening-judge', label: 'Opening judge', tools: 'Read' })(prompt),
  now: () => new Date(),
};

/** The prompt of the opening judge: the four frame files and their shares, and nothing of the project. */
export function buildOpeningPrompt(frames: string[], shares: number[]): string {
  return [
    `Judge the first two seconds of a vertical video by exactly these four frames, taken at ${OPENING_TIMES.join(', ')} s: ${frames.join(', ')}.`,
    `Their measured near-black share (pixels under 10 % luma, 0 to 1): ${shares.map((share) => share.toFixed(2)).join(', ')}.`,
    'Answer in the lines VERDICT: STAY|SWIPE, SEES:, STOPPER:, WITHOUT_SOUND: yes|no, FIRST_LINE: hook|setup|none, TEXT_READABLE: yes|no|no text, SUBJECT_HEIGHT: (percent of the frame height), EMPTY_OR_DARK: (percent), BOTTOM_15: and REASON:.',
  ].join('\n');
}

/** The value of a `KEY: value` line of the judge's answer; markdown emphasis around the key is ignored. */
function line(text: string, key: string): string | undefined {
  return new RegExp(`^[\\s>*_#-]*${key}[\\s*_]*:[\\s*_]*(.*?)[\\s*_]*$`, 'im').exec(text)?.[1]?.trim() || undefined;
}

type Answer = Omit<ShortOpening, 'near_black' | 'frames' | 'judged_at'>;

/**
 * The judge's answer as opening check fields. Refuses an answer without a verdict, and – the conservative
 * reading, nothing is guessed – one whose other lines are missing or not what they promise.
 */
export function parseOpeningAnswer(raw: string): Answer {
  const { text } = claudeOutput(raw, 'Opening judge');
  // Doubt is SWIPE: an answer that names both verdicts, or echoes the template `STAY|SWIPE`, is a SWIPE.
  const given = [...text.matchAll(/^[\s>*_#-]*VERDICT[\s*_]*:(.*)$/gim)].flatMap((match) =>
    [...(match[1] ?? '').matchAll(/\b(STAY|SWIPE)\b/gi)].map((word) => word[1]!.toUpperCase()),
  );
  const verdict = given.length === 0 ? undefined : given.includes('SWIPE') ? 'SWIPE' : 'STAY';
  if (!verdict) throw new ValidationError(`No opening verdict in the judge's answer: ${text.slice(0, 200)}`);
  const need = (key: string): string => {
    const value = line(text, key);
    if (value === undefined) throw new ValidationError(`The opening judge's answer lacks ${key}: ${text.slice(0, 200)}`);
    return value;
  };
  const choice = <T extends string>(key: string, options: readonly T[]): T => {
    const value = need(key).toLowerCase().replace(/[.\s]+$/, '');
    const found = options.find((option) => option === value);
    if (!found) throw new ValidationError(`The opening judge's ${key} is "${value}"; expected ${options.join(', ')}.`);
    return found;
  };
  const percent = (key: string): number => {
    const value = need(key);
    const number = /\d+(?:\.\d+)?/.exec(value);
    if (!number || Number(number[0]) > 100) throw new ValidationError(`The opening judge's ${key} is "${value}"; expected a percent.`);
    return Number(number[0]);
  };
  const answer: Answer = {
    verdict: verdict as Answer['verdict'],
    sees: need('SEES'),
    stopper: need('STOPPER'),
    without_sound: choice('WITHOUT_SOUND', ['yes', 'no'] as const) === 'yes',
    first_line: choice('FIRST_LINE', ['hook', 'setup', 'none'] as const),
    text_readable: choice('TEXT_READABLE', ['yes', 'no', 'no text'] as const),
    subject_height: percent('SUBJECT_HEIGHT'),
    empty_or_dark: percent('EMPTY_OR_DARK'),
    bottom_15: need('BOTTOM_15'),
    reason: need('REASON'),
  };
  return answer;
}

/** The exit code of the command: 2 on SWIPE, like review-image on a failed verdict. */
export function openingExitCode(opening: Pick<ShortOpening, 'verdict'>): number {
  return opening.verdict === 'SWIPE' ? 2 : 0;
}

/**
 * Check one Short's opening: extract its frames at 0, 0.5, 1 and 2 s, measure their near-black share, let the
 * opening judge – blind to the project – answer STAY or SWIPE, and write that into the Short record (ADR 0066).
 * Refuses, writing nothing into the record, a missing Short and an answer without a verdict.
 */
export async function checkShortOpening(options: ShortOpeningOptions): Promise<ShortOpening> {
  const deps: ShortOpeningDeps = { ...defaultDeps, ...options.deps };
  const project = await loadProject(options.projectDir);
  const name = shortNameArg(options.name);
  const renders = project.paths.renders;
  const video = shortPaths(renders, name).video;
  const rel = (path: string) => relative(project.paths.root, path).split('\\').join('/');
  if (!existsSync(video)) throw new ValidationError(`${rel(video)} is missing; cut it with short first.`);
  const existing = await readShortRecord(renders, name);

  const duration = deps.probe(video).duration;
  const shorts = shortsDir(renders);
  const frames = OPENING_TIMES.map((seconds) => join(shorts, openingFrameName(name, seconds)));
  OPENING_TIMES.forEach((seconds, index) => {
    // A time past the end gives the last frame.
    deps.extractFrame(video, Math.min(seconds, Math.max(0, duration - LAST_FRAME_BACK)), frames[index]!);
  });
  const shares = frames.map((frame) => Number(deps.nearBlack(frame).toFixed(2)));

  // The judge reads copies under neutral names in a temp dir: the path of a frame holds the project's name, and
  // frames in the media directory lie outside the workspace the run may read.
  const frameDir = mkdtempSync(join(tmpdir(), 'opening-'));
  let answer: Answer;
  try {
    const neutral = frames.map((frame, index) => {
      const copy = join(frameDir, `frame-${index + 1}.jpg`);
      copyFileSync(frame, copy);
      return copy;
    });
    answer = parseOpeningAnswer(await deps.judge(buildOpeningPrompt(neutral, shares), frameDir));
  } finally {
    rmSync(frameDir, { recursive: true, force: true });
  }
  const opening = ShortOpeningSchema.parse({
    ...answer,
    near_black: shares,
    frames: frames.map(rel),
    judged_at: deps.now().toISOString(),
  });
  // A Short cut before records existed gets one that holds only its opening check.
  const record: ShortRecord = existing ? ({ ...existing, opening } as ShortRecord) : { version: 1, name, opening };
  await writeJsonAtomic(shortRecordPath(renders, name), ShortRecordSchema.parse(record));
  console.log(JSON.stringify(opening));
  return opening;
}
