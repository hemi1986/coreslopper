/**
 * ST-224: `blockout <project> <shot>` checks a shot's blockout and renders its preview and depth videos.
 * The Remotion bundler and renderer are stubbed: they record what the command asks them to render and write a
 * placeholder file where the renderer would write the video, so no browser or GPU runs in the unit tests.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ValidationError, hashFile } from '@coreslopper/core';
import { renderBlockout } from '../packages/cli/src/blockout.ts';
import { BLOCKOUT, blockoutWorkspace, type BlockoutWorkspace } from './helpers/blockout-project.ts';
import { inWorkspace } from './helpers/local-motion-workspace.ts';

const { renderer } = vi.hoisted(() => ({
  renderer: {
    bundles: [] as string[],
    compositions: [] as Record<string, unknown>[],
    media: [] as Record<string, unknown>[],
    serveUrl: '',
  },
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async (options: Record<string, unknown>) => {
    renderer.bundles.push(String(options.entryPoint));
    return renderer.serveUrl;
  },
}));

vi.mock('@remotion/renderer', () => ({
  selectComposition: async (options: Record<string, unknown>) => {
    renderer.compositions.push(options);
    const props = options.inputProps as { durationInFrames?: number; width?: number; height?: number };
    return {
      id: 'Blockout',
      durationInFrames: props.durationInFrames,
      width: props.width,
      height: props.height,
      fps: 24,
    };
  },
  renderMedia: async (options: Record<string, unknown>) => {
    renderer.media.push(options);
    const props = options.inputProps as { pass?: string };
    await writeFile(String(options.outputLocation), `rendered ${props.pass} video`);
  },
}));

const workspaces: BlockoutWorkspace[] = [];

async function workspace(options: Parameters<typeof blockoutWorkspace>[0] = {}): Promise<BlockoutWorkspace> {
  const created = await blockoutWorkspace(options);
  workspaces.push(created);
  return created;
}

beforeEach(async () => {
  renderer.bundles.length = 0;
  renderer.compositions.length = 0;
  renderer.media.length = 0;
  renderer.serveUrl = await mkdtemp(join(tmpdir(), 'coreslopper-blockout-serve-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (renderer.serveUrl) await rm(renderer.serveUrl, { recursive: true, force: true });
  for (const workspace of workspaces.splice(0)) await rm(workspace.root, { recursive: true, force: true });
});

const rendered = (target: BlockoutWorkspace) =>
  inWorkspace(target, () => renderBlockout({ projectDir: target.projectDir, shot: 'shot-004' }));

describe('blockout command', () => {
  it('ST-224: A blockout is rendered into a preview and a depth video', async () => {
    const target = await workspace();
    const blockoutPath = target.blockoutPath('shot-004');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await rendered(target);

    const preview = join(target.projectDir, 'assets', 'blockouts', 'shot-004.preview.mp4');
    const depth = join(target.projectDir, 'assets', 'blockouts', 'shot-004.depth.mp4');
    expect(existsSync(preview)).toBe(true);
    expect(existsSync(depth)).toBe(true);

    expect(renderer.media).toHaveLength(2);
    expect(renderer.media.map((call) => (call.inputProps as { pass: string }).pass)).toEqual(['preview', 'depth']);
    // The renderer draws the composition's own props, so each pass carries its pass there too.
    expect(renderer.media.map((call) => (call.composition as { props: { pass: string } }).props.pass)).toEqual(['preview', 'depth']);
    for (const call of renderer.media) {
      const props = call.inputProps as { durationInFrames: number; width: number; height: number };
      expect(props.durationInFrames).toBe(73);
      expect(call.composition).toMatchObject({ durationInFrames: 73, fps: 24 });
      expect(props.width).toBe(864);
      expect(props.height).toBe(480);
    }

    const record = JSON.parse(await readFile(join(target.projectDir, 'assets', 'blockouts', 'shot-004.render.json'), 'utf8'));
    expect(record.blockoutHash).toBe(await hashFile(blockoutPath));
    expect(record.characters).toEqual(['mara', 'teo']);
    expect(record.frames).toBe(73);
    expect(record.width).toBe(864);
    expect(record.height).toBe(480);
    expect(record.preview).toBe('assets/blockouts/shot-004.preview.mp4');
    expect(record.depth).toBe('assets/blockouts/shot-004.depth.mp4');
  });

  it('ST-224: A character on screen without a mannequin is refused', async () => {
    const blockout = {
      ...BLOCKOUT,
      mannequins: BLOCKOUT.mannequins.filter((mannequin) => mannequin.character === 'mara'),
    };
    const target = await workspace({ blockout });
    const dir = join(target.projectDir, 'assets', 'blockouts');
    const earlier = {
      preview: join(dir, 'shot-004.preview.mp4'),
      depth: join(dir, 'shot-004.depth.mp4'),
      record: join(dir, 'shot-004.render.json'),
    };
    await writeFile(earlier.preview, 'earlier preview');
    await writeFile(earlier.depth, 'earlier depth');
    await writeFile(earlier.record, '{"earlier":true}\n');

    const error = await rendered(target).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: the character teo is on screen but has no mannequin');
    expect(renderer.media).toEqual([]);
    expect(await readFile(earlier.preview, 'utf8')).toBe('earlier preview');
    expect(await readFile(earlier.depth, 'utf8')).toBe('earlier depth');
    expect(await readFile(earlier.record, 'utf8')).toBe('{"earlier":true}\n');
  });

  it('ST-224: An unknown mannequin move is refused with the known ones', async () => {
    const blockout = {
      ...BLOCKOUT,
      mannequins: BLOCKOUT.mannequins.map((mannequin) =>
        mannequin.character === 'mara' ? { ...mannequin, moves: [{ move: 'moonwalk', at: 0 }] } : mannequin,
      ),
    };
    const target = await workspace({ blockout });

    const error = await rendered(target).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    const text = (error as ValidationError).message;
    expect(text).toContain('shot-004: unknown mannequin move moonwalk');
    expect(text).toMatch(/known mannequin moves:.*\bwalk\b/);
    expect(renderer.media).toEqual([]);
  });

  it('ST-224: A shot that plans no blockout is refused', async () => {
    const target = await workspace({ shot: 'shot-005', plansBlockout: false });

    const error = await inWorkspace(target, () => renderBlockout({ projectDir: target.projectDir, shot: 'shot-005' })).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-005: the shot plans no blockout (blockout: true in the storyboard)');
    expect(renderer.media).toEqual([]);
  });

  it('ST-231: A blockout that states its length is rendered', async () => {
    const target = await workspace({ blockout: { ...BLOCKOUT, seconds: 3.0417 } });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await rendered(target);

    const dir = join(target.projectDir, 'assets', 'blockouts');
    expect(existsSync(join(dir, 'shot-004.preview.mp4'))).toBe(true);
    expect(existsSync(join(dir, 'shot-004.depth.mp4'))).toBe(true);
    expect(renderer.media.map((call) => (call.inputProps as { pass: string }).pass)).toEqual(['preview', 'depth']);
    for (const call of renderer.media) {
      expect((call.inputProps as { durationInFrames: number }).durationInFrames).toBe(73);
      expect(call.composition).toMatchObject({ durationInFrames: 73, fps: 24 });
    }
  });

  it('ST-231: A blockout whose seconds is not its length is refused', async () => {
    const target = await workspace({ blockout: { ...BLOCKOUT, seconds: 3 } });
    const dir = join(target.projectDir, 'assets', 'blockouts');
    const earlier = {
      preview: join(dir, 'shot-004.preview.mp4'),
      depth: join(dir, 'shot-004.depth.mp4'),
      record: join(dir, 'shot-004.render.json'),
    };
    await writeFile(earlier.preview, 'earlier preview');
    await writeFile(earlier.depth, 'earlier depth');
    await writeFile(earlier.record, '{"earlier":true}\n');

    const error = await rendered(target).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe(
      'shot-004: seconds is 3 but the blockout lasts 3.0417 s (73 frames at 24 fps)',
    );
    expect(renderer.media).toEqual([]);
    expect(await readFile(earlier.preview, 'utf8')).toBe('earlier preview');
    expect(await readFile(earlier.depth, 'utf8')).toBe('earlier depth');
    expect(await readFile(earlier.record, 'utf8')).toBe('{"earlier":true}\n');
  });

  it('ST-231: A second mannequin for the same character is refused', async () => {
    const mara = BLOCKOUT.mannequins[0]!;
    const blockout = { ...BLOCKOUT, mannequins: [mara, { ...mara, facing: 90 }, BLOCKOUT.mannequins[1]!] };
    const target = await workspace({ blockout });

    const error = await rendered(target).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe(
      'shot-004: the character mara has 2 mannequins, a character on screen has exactly one',
    );
    expect(renderer.media).toEqual([]);
  });

  it('refuses every broken rule at once and keeps an earlier render', async () => {
    const blockout = {
      ...BLOCKOUT,
      mannequins: [
        {
          ...BLOCKOUT.mannequins[0]!,
          moves: [
            { move: 'walk', at: 0 },
            { move: 'idle', at: 1 },
          ],
        },
        BLOCKOUT.mannequins[1]!,
      ],
      props: Array.from({ length: 21 }, () => BLOCKOUT.props[0]!),
      camera: [BLOCKOUT.camera[0]!, { ...BLOCKOUT.camera[1]!, at: 4 }],
      control: { type: 'depth', strength: 1.6 },
    };
    const target = await workspace({ blockout });
    const dir = join(target.projectDir, 'assets', 'blockouts');
    const earlier = join(dir, 'shot-004.preview.mp4');
    await writeFile(earlier, 'earlier preview');

    const error = await rendered(target).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    const text = (error as ValidationError).message;
    expect(text).toContain('shot-004: a blockout has at most 20 props, this one has 21');
    expect(text).toContain('overlap');
    expect(text).toContain('shot-004: the camera key at 4 s is outside the blockout length');
    expect(text).toContain('shot-004: the control strength 1.6 is outside 0 to 1.5');
    expect(renderer.media).toEqual([]);
    expect(await readFile(earlier, 'utf8')).toBe('earlier preview');
  });
});
