import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { meridianDirSetting, meridianEnvironment } from '../packages/cli/src/meridian.ts';

/** The ignore rules a workspace gets: `workspace/.gitignore` in the repository, `.gitignore` in a workspace. */
const RULES = existsSync('workspace/.gitignore') ? 'workspace/.gitignore' : '.gitignore';

const SET = 'projects/my-video/sets/server-room';
const WORLDS = 'projects/my-video/assets/worlds';

const TRACKED = [
  `${SET}/world/server-room.yaml`,
  `${SET}/world/studio/prefabs/racks.yaml`,
  `${SET}/world/studio/studies.json`,
  `${SET}/world/references.yaml`,
  `${WORLDS}/shot-007.yaml`,
];

const IGNORED = [
  `${SET}/world/assets/references/poster.png`,
  `${SET}/world/assets/references/console.glb`,
  `${SET}/world/.meridian/frames/000001.png`,
  `${SET}/world/studio/.meridian/light.bin`,
  `${WORLDS}/shot-007.16x9.mp4`,
  `${WORLDS}/shot-007.9x16.mp4`,
  `${WORLDS}/render.json`,
  `${WORLDS}/stage.json`,
  `${SET}/world-plates.json`,
  `${SET}/plates/wide.png`,
  `${SET}/plates/wide.yaml`,
  `${SET}/ref-1.png`,
  `${SET}/.meridian/cache.bin`,
  'projects/my-video/review/worlds/plates.html',
  'projects/my-video/review/worlds/shots.html',
  'projects/my-video/assets/keyframes/shot-001.png',
  'projects/my-video/assets/blockouts/shot-001.yaml',
];

describe('.env.example and Meridian', () => {
  it('names MERIDIAN_DIR and MERIDIAN_GPU_ADAPTER, and a copy of it sets neither', () => {
    const example = readFileSync('.env.example', 'utf8');
    const root = mkdtempSync(join(tmpdir(), 'meridian-env-'));
    try {
      writeFileSync(join(root, '.env'), example);
      for (const name of ['MERIDIAN_DIR', 'MERIDIAN_GPU_ADAPTER']) {
        expect(example).toMatch(new RegExp(`^# ${name}=$`, 'm'));
      }
      expect(meridianDirSetting(root, {})).toBeUndefined();
      expect(meridianEnvironment(root, { WSL_DISTRO_NAME: 'Ubuntu' })).not.toHaveProperty('MESA_D3D12_DEFAULT_ADAPTER_NAME');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the workspace's git and set worlds (ADR 0075)", () => {
  let workspace: string;

  beforeAll(() => {
    workspace = mkdtempSync(join(tmpdir(), 'meridian-gitignore-'));
    execFileSync('git', ['init', '--quiet'], { cwd: workspace });
    copyFileSync(RULES, join(workspace, '.gitignore'));
    for (const file of [...TRACKED, ...IGNORED]) {
      mkdirSync(dirname(join(workspace, file)), { recursive: true });
      writeFileSync(join(workspace, file), 'x\n');
    }
  });

  afterAll(() => rmSync(workspace, { recursive: true, force: true }));

  /** The paths of `files` git ignores, by the workspace's rules alone (no global excludes). */
  const ignored = (files: string[]): string[] => {
    const result = spawnSync('git', ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '--stdin'], {
      cwd: workspace,
      input: files.join('\n'),
      encoding: 'utf8',
    });
    // 0: some are ignored, 1: none is.
    expect([0, 1], result.stderr).toContain(result.status);
    return result.stdout.split('\n').filter(Boolean);
  };

  it("keeps a set world's text files and the world directions tracked", () => {
    expect(ignored(TRACKED)).toEqual([]);
  });

  it("leaves out the set world's media and caches, the clips, the records, the plates and the plan viewers", () => {
    expect(ignored(IGNORED)).toEqual(IGNORED);
  });
});
