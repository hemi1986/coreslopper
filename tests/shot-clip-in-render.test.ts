// A shot's clip in-point in a real master render (ST-217): the first frame is the clip's frame at 2 seconds. Needs the
// Remotion browser (`npx remotion browser ensure`).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { clipWorkspace } from './helpers/shot-clip-in.ts';
import { inWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const workspace of workspaces.splice(0)) await rm(workspace.root, { recursive: true, force: true });
});

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('a rendered shot with a clip in-point', () => {
  it('renders the master from the clip in-point', async () => {
    const target = await clipWorkspace({ clipIn: 2, clipSeconds: 5.17, splitAt: 2 });
    workspaces.push(target);

    const output = await inWorkspace(target, () => renderProject({ projectDir: target.projectDir }));

    expect(output).toContain(join('renders', '16x9.mp4'));
    expect(existsSync(output)).toBe(true);
    // The clip is red before 2 s and green from 2 s; the first frame of the master is green.
    const pixel = execFileSync(
      resolveBinary('ffmpeg'),
      ['-v', 'error', '-i', output, '-vf', 'crop=2:2:960:540', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    );
    const [red, green] = [pixel[0] ?? 0, pixel[1] ?? 0];
    expect(green).toBeGreaterThan(red + 40);
  }, 480_000);
});
