// Render the ST-220 blockout scene with @remotion/three into grey, depth and pose videos.
//
// Usage: node render.mjs <UAL1_Standard.glb> <out-dir> [grey,depth,pose]

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const here = dirname(fileURLToPath(import.meta.url));
const glbPath = resolve(process.argv[2] ?? join(here, '..', 'public', 'UAL1_Standard.glb'));
const outDir = resolve(process.argv[3] ?? join(here, '..', 'renders'));
const modes = (process.argv[4] ?? 'grey,depth,pose').split(',').map((m) => m.trim()).filter(Boolean);

mkdirSync(outDir, { recursive: true });
const publicDir = join(outDir, '_public');
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });
copyFileSync(glbPath, join(publicDir, 'UAL1_Standard.glb'));

// The pose video reads the bones evaluated from the same GLB and projected through the same camera.
execFileSync(process.execPath, [join(here, 'extract-pose.mjs'), glbPath, join(here, 'pose-frames.json')], {
  stdio: 'inherit',
});

const gl = process.env.BLOCKOUT_GL ?? 'swangle';
const chromiumOptions = { gl };

const serveUrl = await bundle({
  entryPoint: join(here, 'index.tsx'),
  publicDir,
});
console.log(`bundled ${serveUrl}`);

for (const mode of modes) {
  const inputProps = { mode };
  const composition = await selectComposition({
    serveUrl,
    id: 'Blockout',
    inputProps,
    chromiumOptions,
  });
  const outputLocation = join(outDir, `${mode}.mp4`);
  const started = Date.now();
  let lastLogged = -1;
  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    codec: 'h264',
    pixelFormat: 'yuv420p',
    crf: 12,
    imageFormat: 'png',
    concurrency: 1,
    chromiumOptions,
    outputLocation,
    onProgress: ({ progress }) => {
      const percent = Math.floor(progress * 100);
      if (percent >= lastLogged + 25) {
        lastLogged = percent;
        console.log(`${mode}: ${percent}%`);
      }
    },
  });
  console.log(`${mode}: ${outputLocation} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
