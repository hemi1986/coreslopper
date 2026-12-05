// The files a render makes public: the ones its props name, never a folder a text or a local value merely spells.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stagePublicDir } from '../packages/cli/src/render.ts';

const roots: string[] = [];

/** A workspace root holding `files`, and the public directory a render of `props` gets. */
async function staged(files: string[], props: Parameters<typeof stagePublicDir>[0]): Promise<(file: string) => boolean> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-public-'));
  roots.push(root);
  for (const file of files) {
    await mkdir(join(root, file, '..'), { recursive: true });
    await writeFile(join(root, file), '{}');
  }
  const publicDir = join(root, 'public-dir');
  await stagePublicDir(props, root, publicDir);
  return (file) => existsSync(join(publicDir, file));
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const shots = (value: object) => ({ shots: [{ id: 'shot-001', ...value }] }) as unknown as Parameters<typeof stagePublicDir>[0];

describe('the public files of a render', () => {
  it('takes a text that spells a file in the workspace root as text', async () => {
    const isPublic = await staged(['package.json', 'projects/a/assets/still.png'], shots({ text: 'package.json', asset: 'projects/a/assets/still.png' }));

    expect(isPublic('projects/a/assets/still.png')).toBe(true);
    expect(isPublic('package.json')).toBe(false);
  });

  it('serves a local value only when it is a declared file', async () => {
    const other = 'projects/other/assets/secret.png';
    const declared = 'projects/a/assets/declared.glb';
    const isPublic = await staged([other, declared], {
      ...shots({ motion: { component: 'PulseCard', local: { note: other }, props: { overlay: [{ component: 'ScoreBug', props: { note: other } }] } } }),
      localData: { levels: { note: other } },
      localProps: { 'shot-001': { PulseCard: { note: other } } },
      localFiles: [declared],
    });

    expect(isPublic(declared)).toBe(true);
    expect(isPublic(other)).toBe(false);
  });

  it('still serves the files a built-in overlay or the props of a built-in component name', async () => {
    const lottie = 'projects/a/assets/spark.json';
    const stamp = 'projects/b/assets/stamp.png';
    const isPublic = await staged([lottie, stamp], shots({ motion: { component: 'LottieLayer', props: { src: lottie, overlay: [{ component: 'NeonSign', props: { image: stamp } }] } } }));

    expect(isPublic(lottie)).toBe(true);
    expect(isPublic(stamp)).toBe(true);
  });
});
