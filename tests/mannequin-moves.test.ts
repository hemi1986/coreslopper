import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const MANNEQUIN_DIR = join(process.cwd(), 'packages/remotion/public/mannequin');

const MANNEQUIN_FILES = [
  'UAL1_Standard.glb',
  'UAL1_License.txt',
  'UAL2_Standard.glb',
  'UAL2_License.txt',
  'Female Mannequin/Unreal-Godot/Mannequin_F.glb',
];

function filesUnder(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...filesUnder(path));
    else if (entry.isFile()) files.push(relative(MANNEQUIN_DIR, path).split('\\').join('/'));
  }
  return files;
}

describe('the vendored mannequin library', () => {
  it('ships the in-place GLBs and the female mesh with each pack licence beside it', () => {
    for (const file of MANNEQUIN_FILES) {
      expect(existsSync(join(MANNEQUIN_DIR, file)), file).toBe(true);
    }
    for (const [pack, file] of [
      ['UAL1', 'UAL1_License.txt'],
      ['UAL2', 'UAL2_License.txt'],
    ]) {
      const text = readFileSync(join(MANNEQUIN_DIR, file), 'utf8');
      expect(text, `${pack} licence`).toContain('CC0 1.0 Universal');
      expect(text, `${pack} licence`).toContain('Quaternius');
      expect(statSync(join(MANNEQUIN_DIR, pack === 'UAL1' ? 'UAL1_Standard.glb' : 'UAL2_Standard.glb')).size).toBeGreaterThan(1_000_000);
    }
    expect(statSync(join(MANNEQUIN_DIR, 'Female Mannequin/Unreal-Godot/Mannequin_F.glb')).size).toBeGreaterThan(1_000_000);
    expect(filesUnder(MANNEQUIN_DIR).filter((file) => /_RM\.glb$/i.test(file))).toEqual([]);
  });

  it('names both Quaternius packs, the Standard tier, CC0 and the download date in the third-party notices', () => {
    const notices = readFileSync('docs/THIRD_PARTY.md', 'utf8');
    expect(notices).toContain('https://quaternius.itch.io/universal-animation-library');
    expect(notices).toContain('https://quaternius.itch.io/universal-animation-library-2');
    expect(notices).toContain('Universal Animation Library 2');
    expect(notices).toMatch(/Standard \(free\)/);
    expect(notices).toContain('CC0 1.0 Universal');
    expect(notices).toContain('2026-12-17');
  });
});
