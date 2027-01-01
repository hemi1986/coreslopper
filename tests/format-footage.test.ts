import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withFormatFootage } from '../packages/cli/src/render.js';

type Shots = Parameters<typeof withFormatFootage>[0];

describe('withFormatFootage', () => {
  const root = mkdtempSync(join(tmpdir(), 'format-footage-'));
  mkdirSync(join(root, 'assets'), { recursive: true });
  for (const name of ['a.mp4', 'a.9x16.mp4', 'b.mp4']) writeFileSync(join(root, 'assets', name), '');
  const shots = [
    { id: 'a', source: 'footage', asset: 'assets/a.mp4' },
    { id: 'b', source: 'footage', asset: 'assets/b.mp4' },
    { id: 'c', source: 'ai-clip', asset: 'assets/a.mp4' },
  ] as unknown as Shots;
  const assets = (width: number, height: number) => withFormatFootage(shots, root, { width, height }).map((s) => s.asset);

  it('plays the file of the format where one exists, for footage only', () => {
    expect(assets(1080, 1920)).toEqual(['assets/a.9x16.mp4', 'assets/b.mp4', 'assets/a.mp4']);
  });
  it('keeps the asset in a format without its own file', () => {
    expect(assets(1920, 1080)).toEqual(['assets/a.mp4', 'assets/b.mp4', 'assets/a.mp4']);
    expect(assets(1080, 1080)).toEqual(['assets/a.mp4', 'assets/b.mp4', 'assets/a.mp4']);
  });
});
