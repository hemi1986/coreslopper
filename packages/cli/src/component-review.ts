import { existsSync, realpathSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { ValidationError, drawnComponents, ensureDir, formatId, repoRoot, type ProjectConfig, type ResolvedShot } from '@coreslopper/core';
import type { FormatId } from '../../remotion/src/types.js';
import { claudeRunner } from './claude-agent.js';
import { middleFrame } from './contact-sheet-stills.js';
import { VERDICT_JSON_SCHEMA, judge, notesOnlyPass, type ImageVerdict } from './review-image.js';
import { validateProject } from './validate.js';

// A motion component is judged by one sheet of rendered stills (ST-155, CMD-GiveVerdict): the first, middle and last
// frame of each shot that draws it, in 16:9, 9:16 and 1:1 (the project's formats only). The art director judges the
// sheet headless, so the stage runner that built the component gets one verdict line instead of the pictures.

/** The formats a component sheet shows, in this order, when the project has them. */
export const SHEET_FORMATS: readonly FormatId[] = ['16x9', '9x16', '1x1'];
/** Most shots a sheet shows: the first, the last and two evenly spaced between them. */
export const MAX_SHEET_SHOTS = 4;
/** The still scale of a sheet's frames: enough for a 384 px tile. */
export const SHEET_STILL_SCALE = 0.4;

/** The only reasons to fail a component sheet; anything else is a verdict note. */
export const COMPONENT_BLOCKING_DEFECTS =
  "clipped or cut-off text; an element outside a format's safe area (cut off by the frame edge or pushed against it); an empty or broken frame (blank, black, a missing element, a render error); a break with the style bible (palette, typography, motion craft)";

export type FramePosition = 'first' | 'middle' | 'last';

/** One tile of a component sheet: a rendered still and what it shows. */
export interface SheetTile {
  image: string;
  shot: string;
  position: FramePosition;
  frame: number;
  format: FormatId;
  /** The format's size, so tiles of one format line up. */
  size: { width: number; height: number };
}

/** Renders frames of the project's composition in any of its formats; opened once per review, closed at its end. */
export interface ComponentStills {
  still(format: FormatId, frame: number, output: string): Promise<void>;
  close(): Promise<void>;
}

export interface ComponentReviewDeps {
  /** The still renderer (the seam): the default bundles the project's composition once. */
  stills(projectDir: string): Promise<ComponentStills>;
  /** Puts the tiles into one labelled sheet. */
  sheet(tiles: SheetTile[], output: string): Promise<void>;
  /** The art director (headless `claude`); default from the sheet's folder. */
  runner?: (prompt: string) => Promise<string>;
}

export interface ReviewComponentOptions {
  component: string;
  attempt?: number;
  focus?: string;
  deps?: Partial<ComponentReviewDeps>;
}

/** The shots that draw a component: as `motion.component`, a layer, or an entry of `motion.props.overlay`. */
export function shotsNaming<S extends Parameters<typeof drawnComponents>[0]>(shots: readonly S[], component: string): S[] {
  return shots.filter((shot) => drawnComponents(shot).includes(component));
}

/** At most four shots: all of them, or the first, the last and two evenly spaced between them. */
export function sheetShots<T>(shots: readonly T[]): T[] {
  if (shots.length <= MAX_SHEET_SHOTS) return [...shots];
  const last = shots.length - 1;
  return Array.from({ length: MAX_SHEET_SHOTS }, (_, index) => shots[Math.round((index * last) / (MAX_SHEET_SHOTS - 1))]!);
}

/** The first, middle and last frame of a shot, in the composition's frames. */
export function shotFrames(shot: Pick<ResolvedShot, 'startFrame' | 'durationInFrames'>): [FramePosition, number][] {
  return [
    ['first', shot.startFrame],
    ['middle', middleFrame(shot)],
    ['last', shot.startFrame + Math.max(0, shot.durationInFrames - 1)],
  ];
}

/** The sheet formats the project renders, with their sizes. */
export function sheetFormats(config: Pick<ProjectConfig, 'formats'>): { format: FormatId; width: number; height: number }[] {
  const all = [config.formats.master, ...config.formats.derivatives];
  return SHEET_FORMATS.flatMap((format) => {
    const found = all.find((item) => formatId(item.aspect) === format);
    return found ? [{ format, width: found.width, height: found.height }] : [];
  });
}

export const sheetPath = (assets: string, component: string) => join(assets, 'review', 'sheets', `component-${component}.png`);

export function buildComponentReviewPrompt(input: {
  projectDir: string;
  component: string;
  sheet: string;
  purpose?: string;
  style: string;
  tiles: Pick<SheetTile, 'shot' | 'position' | 'frame' | 'format'>[];
  focus?: string;
  attempt?: number;
}): string {
  const shots = [...new Set(input.tiles.map((tile) => tile.shot))];
  const formats = [...new Set(input.tiles.map((tile) => tile.format.replace('x', ':')))];
  const lines = [
    `Review the motion component ${input.component} of ${input.projectDir} by exactly this sheet of rendered stills: ${input.sheet}.`,
    `Each row of a format holds the first, middle and last frame of the shots ${shots.join(', ')}, in ${formats.join(', ')}; the label under each tile names its shot, frame and format.`,
    input.purpose
      ? `The storyboard's components list says what it is for: ${input.purpose}`
      : `The storyboard's components list does not describe it; judge it by the shots in ${input.projectDir}/storyboard.yaml that draw it.`,
    `Check it against the style bible ${input.style}.`,
    `Fail only for a blocking defect: ${COMPONENT_BLOCKING_DEFECTS}. Everything else (taste, timing you cannot see in stills, small artefacts) is a note: the verdict stays pass and the note goes into issues prefixed "note:".`,
  ];
  if ((input.attempt ?? 1) > 1) {
    lines.push(
      `This is attempt ${input.attempt}, rebuilt to fix the previous blocking defects${input.focus ? `: ${input.focus}` : ''}. Check that those are fixed and that no new blocking defect appeared; raise no new notes.`,
    );
  } else if (input.focus) {
    lines.push(`Check in particular: ${input.focus}`);
  }
  lines.push(
    'Judge only this sheet. Answer with the structured verdict: verdict, score 0-10, issues (each "<issue> -> <fix>", naming the tile), and fix_prompt (what to change in the component to fix only the blocking defects, or "none").',
  );
  return lines.join('\n');
}

/**
 * Render a component's sheet and let the art director judge it. The verdict is appended to `verdicts.jsonl` with the
 * subject `component:<Name>`. A component no shot draws, or one the motion registry lacks, is refused before anything
 * is rendered.
 */
export async function reviewComponent(projectDir: string, options: ReviewComponentOptions): Promise<ImageVerdict> {
  const name = options.component;
  if (existsSync(join(projectDir, 'series.yaml'))) throw new ValidationError('A series canon has no shots; pass a project.');
  const { project, resolved, motion } = await validateProject(projectDir, { write: false });
  if (!Object.hasOwn(motion.manifest, name)) throw new ValidationError(`"${name}" is not in the motion registry.`);
  const named = shotsNaming(resolved.shots, name);
  if (named.length === 0) throw new ValidationError(`No shot names motion component "${name}".`);
  const formats = sheetFormats(project.config);
  if (formats.length === 0) throw new ValidationError('The project has none of the formats 16:9, 9:16 and 1:1.');

  const deps = { ...defaultComponentReviewDeps, ...options.deps };
  const framesDir = join(project.paths.assets, 'review', 'frames', `component-${name}`);
  await mkdir(framesDir, { recursive: true });
  const tiles: SheetTile[] = [];
  const stills = await deps.stills(projectDir);
  try {
    for (const { format, width, height } of formats) {
      for (const shot of sheetShots(named)) {
        for (const [position, frame] of shotFrames(shot)) {
          const image = join(framesDir, `${shot.id}-${position}-${format}.png`);
          await stills.still(format, frame, image);
          if (!existsSync(image)) throw new Error(`No still was written for ${shot.id} frame ${frame} in ${format}.`);
          tiles.push({ image, shot: shot.id, position, frame, format, size: { width, height } });
        }
      }
    }
  } finally {
    await stills.close();
  }
  const sheet = sheetPath(project.paths.assets, name);
  await ensureDir(dirname(sheet));
  await deps.sheet(tiles, sheet);

  const root = process.cwd();
  const rel = (path: string) => relative(root, path) || path;
  const prompt = buildComponentReviewPrompt({
    projectDir: rel(resolve(projectDir)),
    component: name,
    sheet: rel(sheet),
    purpose: project.storyboard?.components?.find((entry) => entry.name === name)?.purpose,
    style: rel(project.paths.style),
    tiles,
    focus: options.focus,
    attempt: options.attempt,
  });
  // A sheet in a media directory outside the workspace (CORESLOPPER_MEDIA_DIR): let the art director read it.
  const sheetDir = dirname(realpathSync(sheet));
  const extraDirs = relative(root, sheetDir).startsWith('..') ? [sheetDir] : [];
  const run = deps.runner ?? claudeRunner(root, extraDirs, { agent: 'art-director', label: 'Art-director review', schema: VERDICT_JSON_SCHEMA });
  const verdict: ImageVerdict = {
    image: rel(sheet),
    subject: `component:${name}`,
    attempt: options.attempt ?? 1,
    ...notesOnlyPass(await judge(run, prompt)),
    reviewedAt: new Date().toISOString(),
  };
  const log = join(project.paths.assets, 'review', 'verdicts.jsonl');
  await ensureDir(dirname(log));
  await appendFile(log, `${JSON.stringify(verdict)}\n`);
  return verdict;
}

/** The label under a tile, in two lines: shot and format, then frame. */
export function tileLabel(tile: Pick<SheetTile, 'shot' | 'position' | 'frame' | 'format'>): [string, string] {
  return [`${tile.shot} ${tile.format}`, `${tile.position} f${tile.frame}`];
}

/** Longest side of a tile in the sheet, in pixels. */
export const TILE_SIDE = 384;
const GAP = 8;
const COLUMNS = 6;
const LABEL_SCALE = 2;
const LABEL_BACKGROUND = 0x40;
const LABEL_HEIGHT = 2 * 7 * LABEL_SCALE + 3 * 4;

/** Where every tile and its label go on the sheet: one block per format, at most six tiles per line. */
export function componentSheetLayout(tiles: Pick<SheetTile, 'format' | 'size'>[]): {
  tiles: { x: number; y: number; width: number; height: number; labelY: number }[];
  width: number;
  height: number;
} {
  let y = GAP;
  let width = 0;
  const placed: { x: number; y: number; width: number; height: number; labelY: number }[] = [];
  const formats = [...new Set(tiles.map((tile) => tile.format))];
  for (const format of formats) {
    const indexes = tiles.flatMap((tile, index) => (tile.format === format ? [index] : []));
    const { size } = tiles[indexes[0]!]!;
    const scale = TILE_SIDE / Math.max(size.width, size.height);
    const tileWidth = Math.round((size.width * scale) / 2) * 2;
    const tileHeight = Math.round((size.height * scale) / 2) * 2;
    indexes.forEach((tileIndex, n) => {
      const column = n % COLUMNS;
      const line = Math.floor(n / COLUMNS);
      const x = GAP + column * (tileWidth + GAP);
      const top = y + line * (tileHeight + LABEL_HEIGHT + GAP);
      placed[tileIndex] = { x, y: top, width: tileWidth, height: tileHeight, labelY: top + tileHeight };
      width = Math.max(width, x + tileWidth + GAP);
    });
    y += Math.ceil(indexes.length / COLUMNS) * (tileHeight + LABEL_HEIGHT + GAP);
  }
  return { tiles: placed, width, height: y };
}

/** The labelled sheet with ffmpeg; the labels are drawn with a built-in bitmap font (the bundled ffmpeg has no drawtext); grey gaps keep a dark frame's edges visible. */
export async function makeComponentSheet(tiles: SheetTile[], output: string): Promise<void> {
  if (tiles.length === 0) throw new ValidationError('A component sheet needs at least one still.');
  const layout = componentSheetLayout(tiles);
  const work = await mkdtemp(join(tmpdir(), 'component-sheet-'));
  try {
    const labels = await Promise.all(
      tiles.map(async (tile, index) => {
        const file = join(work, `label-${index}.pgm`);
        await writeFile(file, labelPgm(tileLabel(tile), layout.tiles[index]!.width));
        return file;
      }),
    );
    const count = tiles.length;
    const parts = tiles.map((_, index) => {
      const { width, height } = layout.tiles[index]!;
      return (
        `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:0x404040,setsar=1,format=rgb24[t${index}];` +
        `[${count + index}:v]format=rgb24[l${index}]`
      );
    });
    const positions = [
      ...layout.tiles.map((place) => `${place.x}_${place.y}`),
      ...layout.tiles.map((place) => `${place.x}_${place.labelY}`),
    ];
    const inputs = [...tiles.map((_, index) => `[t${index}]`), ...tiles.map((_, index) => `[l${index}]`)].join('');
    const graph =
      `${parts.join(';')};${inputs}xstack=inputs=${count * 2}:layout=${positions.join('|')}:fill=0x404040,` +
      `pad=${layout.width}:${layout.height}:0:0:0x404040`;
    const { execFileSync } = await import('node:child_process');
    const { resolveBinary } = await import('./media.js');
    await ensureDir(dirname(output));
    execFileSync(
      resolveBinary('ffmpeg'),
      [
        '-y', '-v', 'error',
        ...tiles.flatMap((tile) => ['-i', tile.image]),
        ...labels.flatMap((label) => ['-i', label]),
        '-filter_complex', graph, '-frames:v', '1', '-update', '1', output,
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** The default deps: Remotion's renderStill on the bundled MusicVideo composition (as the contact sheet's stills). */
export const defaultComponentReviewDeps: ComponentReviewDeps = {
  async stills(projectDir) {
    const [{ renderStill, selectComposition }, { buildVideoProps, bundleFor, frameGl, renderLimits }] = await Promise.all([
      import('@remotion/renderer'),
      import('./render.js'),
    ]);
    const master = await buildVideoProps({ projectDir });
    const root = repoRoot();
    const workDir = join(root, '.cache', 'render', `${master.props.project.slug}-component-sheet`);
    await mkdir(workDir, { recursive: true });
    const cleanup = async (serveUrl?: string) => {
      if (serveUrl) await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    };
    let serveUrl: string | undefined;
    try {
      serveUrl = await bundleFor(master.props, root, workDir);
    } catch (error) {
      await cleanup();
      throw error;
    }
    const url = serveUrl;
    const limits = renderLimits();
    // Every format renders the one composition, sized by its props; the bundle serves them all.
    const byFormat = new Map<FormatId, Promise<{ props: typeof master.props; composition: Awaited<ReturnType<typeof selectComposition>> }>>();
    const forFormat = (format: FormatId) => {
      let entry = byFormat.get(format);
      if (!entry) {
        entry = (async () => {
          const { props } = format === master.props.format ? master : await buildVideoProps({ projectDir, format });
          return { props, composition: await selectComposition({ serveUrl: url, id: 'MusicVideo', inputProps: props }) };
        })();
        byFormat.set(format, entry);
      }
      return entry;
    };
    return {
      async still(format, frame, output) {
        const { props, composition } = await forFormat(format);
        await renderStill({
          composition,
          serveUrl: url,
          output,
          frame,
          inputProps: props,
          imageFormat: 'png',
          scale: SHEET_STILL_SCALE,
          overwrite: true,
          chromiumOptions: { gl: frameGl(props, master.motion, frame) },
          offthreadVideoCacheSizeInBytes: limits.offthreadVideoCacheSizeInBytes,
          mediaCacheSizeInBytes: limits.mediaCacheSizeInBytes,
        });
      },
      close: () => cleanup(url),
    };
  },
  sheet: makeComponentSheet,
};

// A 5x7 bitmap font for the tile labels: upper-case letters, digits and the few signs a label uses.
const GLYPHS: Record<string, string> = {
  A: '.###.#...##...#######...##...##...#',
  B: '####.#...##...#####.#...##...#####.',
  C: '.###.#...##....#....#....#...#.###.',
  D: '####.#...##...##...##...##...#####.',
  E: '######....#....####.#....#....#####',
  F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.####',
  H: '#...##...##...#######...##...##...#',
  I: '.###...#....#....#....#....#...###.',
  J: '..###...#....#....#....#.#..#..##..',
  K: '#...##..#.#.#..##...#.#..#..#.#...#',
  L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#',
  N: '#...##...###..##.#.##..###...##...#',
  O: '.###.#...##...##...##...##...#.###.',
  P: '####.#...##...#####.#....#....#....',
  Q: '.###.#...##...##...##.#.##..#..##.#',
  R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.',
  T: '#####..#....#....#....#....#....#..',
  U: '#...##...##...##...##...##...#.###.',
  V: '#...##...##...##...##...#.#.#...#..',
  W: '#...##...##...##.#.##.#.##.#.#.#.#.',
  X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..',
  Z: '#####....#...#...#...#...#....#####',
  '0': '.###.#...##..###.#.###..##...#.###.',
  '1': '..#...##....#....#....#....#...###.',
  '2': '.###.#...#....#...#...#...#...#####',
  '3': '####.....#....#.###.....#....#####.',
  '4': '...#...##..#.#.#..#.#####...#....#.',
  '5': '######....####.....#....##...#.###.',
  '6': '..##..#...#....####.#...##...#.###.',
  '7': '#####....#...#...#...#....#....#...',
  '8': '.###.#...##...#.###.#...##...#.###.',
  '9': '.###.#...##...#.####....#...#..##..',
  '-': '................###................',
  ':': '.......#....#.........#....#.......',
  '/': '....#....#...#...#...#...#....#....',
  '.': '..........................##...##..',
  ' ': '...................................',
};

/** A glyph as 7 rows of 5 pixels; an unknown character is blank. */
function glyph(char: string): string {
  return (GLYPHS[char.toUpperCase()] ?? GLYPHS[' ']!).padEnd(35, '.');
}

/** A label strip as a binary PGM: white text on the sheet's grey, `width` pixels wide, each line cut to fit. */
export function labelPgm(lines: readonly string[], width: number): Buffer {
  const height = LABEL_HEIGHT;
  const pixels = Buffer.alloc(width * height, LABEL_BACKGROUND);
  const advance = 6 * LABEL_SCALE;
  const fits = Math.max(0, Math.floor((width - 8) / advance));
  lines.forEach((line, lineIndex) => {
    const top = 4 + lineIndex * (7 * LABEL_SCALE + 4);
    [...line.slice(0, fits)].forEach((char, charIndex) => {
      const bits = glyph(char);
      const left = 4 + charIndex * advance;
      for (let row = 0; row < 7; row += 1) {
        for (let column = 0; column < 5; column += 1) {
          if (bits[row * 5 + column] !== '#') continue;
          for (let dy = 0; dy < LABEL_SCALE; dy += 1) {
            for (let dx = 0; dx < LABEL_SCALE; dx += 1) {
              const x = left + column * LABEL_SCALE + dx;
              const y = top + row * LABEL_SCALE + dy;
              if (x < width && y < height) pixels[y * width + x] = 255;
            }
          }
        }
      }
    });
  });
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`, 'ascii'), pixels]);
}
