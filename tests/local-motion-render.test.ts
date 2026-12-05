// A workspace's local motion kit in the render bundle (ADR 0065): a manifest and a component module that do not name
// the same components refuse the render at load, without `local/motion/` the demo renders as before, a local
// component draws the project's data and files, and local overlays, media wrappers and text components compose with
// the shot. Needs the Remotion browser (`npx remotion browser ensure`).
import { execFileSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { BUILTIN_MOTION } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import {
  componentsSource,
  editShots,
  inWorkspace,
  localMotionWorkspace,
  manifestSource,
  REGISTRY_MODULE,
  type KitWorkspace,
} from './helpers/local-motion-workspace.ts';

/** A PNG of one colour, or of one colour per half: `lower` fills the bottom half. */
function png(width: number, height: number, rgb: [number, number, number], lower = rgb): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const framed = Buffer.alloc(body.length + 8);
    framed.writeUInt32BE(data.length, 0);
    body.copy(framed, 4);
    framed.writeUInt32BE(crc32(body), body.length + 4);
    return framed;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = (colour: [number, number, number]) => Buffer.from([0, ...Array.from({ length: width }, () => colour).flat()]);
  const rows = Array.from({ length: height }, (_, y) => row(y < height / 2 ? rgb : lower));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The RGB values of a crop of an image, one triple per pixel. */
function pixels(file: string, crop: { width: number; height: number; x: number; y: number }): number[][] {
  const filter = `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`;
  const raw = execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-i', file, '-vf', filter, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return Array.from({ length: raw.length / 3 }, (_, index) => [...raw.subarray(index * 3, index * 3 + 3)]);
}

/** A component that fills the left half with the image of `motion.local.image` and writes the scoreboard's title. */
const PULSE_CARD_KIT = {
  'local/motion/manifest.ts': `import { z } from 'zod';
${manifestSource(`PulseCard: {
  props: z.object({ image: z.string() }),
  assets: ['image'],
  dataFiles: { scoreboard: { file: 'scoreboard.yaml', schema: z.object({ title: z.string() }) } },
}`)}`,
  'local/motion/index.ts': `import { createElement as h } from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { defineMotionComponents, type MotionComponentProps } from '${REGISTRY_MODULE}';
import manifest from './manifest';

function PulseCard({ props, localData }: MotionComponentProps) {
  const half = { position: 'absolute', top: 0, width: '50%', height: '100%' } as const;
  return h(
    AbsoluteFill,
    { style: { backgroundColor: 'black' } },
    h(Img, { src: staticFile(props.image as string), style: { ...half, left: 0 } }),
    h('div', { style: { ...half, left: '50%', color: 'white', fontSize: 160, lineHeight: '1080px', textAlign: 'center' } },
      (localData.scoreboard as { title: string }).title),
  );
}

export default defineMotionComponents(manifest, { PulseCard });
`,
};

/** An overlay that draws a red box over the top left quarter of the frame. */
const SCORE_BUG_KIT = {
  'local/motion/manifest.ts': manifestSource('ScoreBug: { overlay: true }'),
  'local/motion/index.ts': `import { createElement as h } from 'react';
import { defineMotionComponents } from '${REGISTRY_MODULE}';
import manifest from './manifest';

const ScoreBug = () => h('div', { style: { position: 'absolute', left: 0, top: 0, width: '50%', height: '50%', backgroundColor: '#ff0000' } });

export default defineMotionComponents(manifest, { ScoreBug });
`,
};

/** A media wrapper that rotates what it gets by 10 degrees. */
const TILT_FRAME_KIT = {
  'local/motion/manifest.ts': manifestSource("TiltFrame: { wrapsMedia: 'one' }"),
  'local/motion/index.ts': `import { createElement as h } from 'react';
import { AbsoluteFill } from 'remotion';
import { defineMotionComponents, type MotionComponentProps } from '${REGISTRY_MODULE}';
import manifest from './manifest';

const TiltFrame = ({ children }: MotionComponentProps) => h(AbsoluteFill, { style: { transform: 'rotate(10deg)' } }, children);

export default defineMotionComponents(manifest, { TiltFrame });
`,
};

/** A component that writes the shot's text itself, into the top fifth of a black frame. */
const BIG_WORDS_KIT = {
  'local/motion/manifest.ts': manifestSource('BigWords: { drawsText: true }'),
  'local/motion/index.ts': `import { createElement as h } from 'react';
import { AbsoluteFill } from 'remotion';
import { defineMotionComponents, type MotionComponentProps } from '${REGISTRY_MODULE}';
import manifest from './manifest';

const BigWords = ({ shot }: MotionComponentProps) =>
  h(AbsoluteFill, { style: { backgroundColor: 'black' } },
    h('div', { style: { color: 'white', fontSize: 150, lineHeight: '216px', textAlign: 'center' } }, shot.text));

export default defineMotionComponents(manifest, { BigWords });
`,
};

/** How much a channel (0 red, 1 green, 2 blue) leads the others in each pixel. */
const leads = (crop: number[][], channel: number) =>
  crop.map((rgb) => rgb[channel]! - Math.max(...rgb.filter((_, index) => index !== channel)));

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('renders with a local motion kit', () => {
  const workspaces: KitWorkspace[] = [];

  async function workspace(files?: Record<string, string>): Promise<KitWorkspace> {
    const created = await localMotionWorkspace(files);
    workspaces.push(created);
    return created;
  }

  const still = (target: KitWorkspace) =>
    inWorkspace(target, () => renderProject({ projectDir: target.projectDir, stillFrame: 130, stillScale: 0.25 }));

  afterEach(async () => {
    for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
  });

  /** Writes a project image, whose top half is `top` and bottom half `bottom`. */
  async function footage(target: KitWorkspace, top: [number, number, number], bottom = top): Promise<string> {
    const file = join(target.projectDir, 'assets/footage/court.png');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, png(640, 360, top, bottom));
    return 'assets/footage/court.png';
  }

  /** A still of shot-001, 480x270. */
  const shotStill = (target: KitWorkspace) =>
    inWorkspace(target, () => renderProject({ projectDir: target.projectDir, stillFrame: 30, stillScale: 0.25 }));

  it('ST-112: A local overlay is drawn above a footage shot', async () => {
    const target = await workspace(SCORE_BUG_KIT);
    const asset = await footage(target, [0, 0, 255]);
    await editShots(target, {
      'shot-001': { source: 'footage', asset, text: undefined, highlights: [], motion: { props: { overlay: [{ component: 'ScoreBug' }] } } },
    });

    const output = await shotStill(target);

    for (const lead of leads(pixels(output, { width: 40, height: 40, x: 100, y: 50 }), 0)) expect(lead).toBeGreaterThan(150);
    for (const lead of leads(pixels(output, { width: 40, height: 40, x: 340, y: 180 }), 2)) expect(lead).toBeGreaterThan(100);
  }, 480_000);

  it('ST-112: A local media wrapper gets the media below it', async () => {
    const target = await workspace(TILT_FRAME_KIT);
    const asset = await footage(target, [0, 0, 255], [0, 255, 0]);
    const layers = [
      { type: 'footage', asset, zIndex: 0 },
      { type: 'motion', component: 'TiltFrame', zIndex: 1 },
    ];
    await editShots(target, { 'shot-001': { source: 'mixed', layers, text: undefined, highlights: [], motion: undefined } });

    const output = await shotStill(target);

    // The border between the blue top and the green bottom falls by 10 degrees to the right, through the centre.
    for (const lead of leads(pixels(output, { width: 10, height: 10, x: 55, y: 115 }), 1)) expect(lead).toBeGreaterThan(100);
    for (const lead of leads(pixels(output, { width: 10, height: 10, x: 415, y: 145 }), 2)) expect(lead).toBeGreaterThan(100);
    // The rotated frame leaves the corners empty: no second, upright copy of the footage lies below it.
    for (const x of [2, 470]) {
      for (const rgb of pixels(output, { width: 8, height: 8, x, y: 2 })) expect(Math.max(...rgb)).toBeLessThan(80);
    }
  }, 480_000);

  it('ST-112: A local component that draws the text hides the text overlay', async () => {
    const target = await workspace(BIG_WORDS_KIT);
    await editShots(target, { 'shot-001': { text: 'hello world', highlights: [], motion: { component: 'BigWords' } } });

    const output = await shotStill(target);

    // BigWords draws into the top 54 rows of the still; everything below stays as black as it left it.
    const bright = (crop: number[][]) => crop.filter((rgb) => Math.max(...rgb) > 150).length;
    expect(bright(pixels(output, { width: 480, height: 54, x: 0, y: 0 }))).toBeGreaterThan(100);
    expect(bright(pixels(output, { width: 480, height: 210, x: 0, y: 60 }))).toBe(0);
  }, 480_000);

  it('ST-111: A local component draws its data file and its project file', async () => {
    const target = await workspace(PULSE_CARD_KIT);
    const badge = join(target.projectDir, 'assets/local/badge.png');
    await mkdir(dirname(badge), { recursive: true });
    await writeFile(badge, png(64, 64, [0, 255, 0]));
    await editShots(target, {
      'shot-001': { text: undefined, highlights: [], motion: { component: 'PulseCard', local: { image: 'assets/local/badge.png' } } },
    });
    const draw = async (title: string) => {
      await writeFile(join(target.projectDir, 'scoreboard.yaml'), `title: ${title}\n`);
      const output = await inWorkspace(target, () => renderProject({ projectDir: target.projectDir, stillFrame: 30, stillScale: 0.25 }));
      // The still is 480x270: the image fills its left half, the title stands in its right half.
      return {
        image: pixels(output, { width: 40, height: 40, x: 100, y: 115 }),
        title: pixels(output, { width: 200, height: 100, x: 260, y: 85 }),
      };
    };

    const home = await draw('HOME');
    const away = await draw('AWAY');

    for (const [red, green, blue] of home.image) expect(green! - Math.max(red!, blue!)).toBeGreaterThan(150);
    expect(home.title.filter((rgb) => Math.min(...rgb) > 180).length).toBeGreaterThan(100);
    expect(away.title).not.toEqual(home.title);
  }, 480_000);

  it('ST-108: A manifest name without a component is refused', async () => {
    const target = await workspace({
      'local/motion/manifest.ts': manifestSource('PulseCard: {}, ScoreBug: {}'),
      'local/motion/index.ts': componentsSource(['PulseCard']),
    });

    await expect(still(target)).rejects.toThrow('"ScoreBug" has no component in local/motion/index.ts');
  }, 240_000);

  it('ST-108: Without a local motion kit nothing changes', async () => {
    const target = await workspace();

    const { motion } = await inWorkspace(target, () => validateProject(target.projectDir));
    const output = await still(target);

    expect(motion).toEqual({ manifest: BUILTIN_MOTION, local: [] });
    expect((await stat(output)).size).toBeGreaterThan(0);
  }, 240_000);
});
