// `qa` of a project with world shots: the "World render" row fails on a missing, draft or outdated world render.
// Meridian is a stand-in; "shot-003" and "shot-007" are the fixture's world shots.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runQa } from '../packages/cli/src/qa.ts';
import { renderWorldShots } from '../packages/cli/src/world-render.ts';
import { editShots, inWorkspace } from './helpers/local-motion-workspace.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

/** `world render` with a stand-in for Meridian. */
const render = (target: WorldRenderWorkspace, options: Parameters<typeof renderWorldShots>[3] = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

/** The "World render" rows of the report `qa` writes; the fixture has no song and no film, so `qa` itself fails. */
async function rows(target: WorldRenderWorkspace): Promise<string[]> {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await inWorkspace(target, () => expect(runQa({ projectDir: target.projectDir })).rejects.toThrow(/QA failed/));
  const report = await readFile(join(target.projectDir, 'review', 'report.md'), 'utf8');
  return report.split('\n').filter((line) => line.startsWith('| World render |'));
}

const fail = (...reasons: string[]) => [`| World render | FAIL | ${reasons.join('; ')} |`];
const OUT_OF_DATE = 'the world render is out of date – run world render';

describe('qa of the world render', () => {
  it('fails a missing world render, naming the shots', async () => {
    const target = await workspace();

    expect(await rows(target)).toEqual(fail('world render missing for shot-003, shot-007 – run world render'));
  });

  it('fails a recorded clip that is gone, naming its shot and orientation', async () => {
    const target = await workspace();
    await render(target);
    await rm(target.file('assets/worlds/shot-007.16x9.mp4'));

    expect(await rows(target)).toEqual(fail('world render missing for shot-007 (16x9) – run world render'));
  });

  it('fails a draft world render', async () => {
    const target = await workspace();
    await render(target, { draft: true });

    expect(await rows(target)).toEqual(fail('the world render is a draft – run world render'));
  });

  it('fails a world render that is out of date', async () => {
    const target = await workspace();
    await render(target);
    await target.direction('shot-003', { target: 'deck' });

    expect(await rows(target)).toEqual(fail(OUT_OF_DATE));
  });

  it('fails a clip a format needs and the record does not name, with the shot and the orientation', async () => {
    const target = await workspace({ formats: { master: [1920, 1080] } });
    await render(target);
    // A 9:16 format added after the world render: the record names no 9x16 clip.
    const config = parse(await readFile(target.file('project.yaml'), 'utf8')) as { formats: { derivatives: unknown[] } };
    config.formats.derivatives = [{ aspect: '9:16', width: 1080, height: 1920, fps: 30 }];
    await writeFile(target.file('project.yaml'), stringify(config));

    expect(await rows(target)).toEqual(
      fail('world render missing for shot-003 (9x16), shot-007 (9x16) – run world render', OUT_OF_DATE),
    );
  });

  it('passes a final world render that is current and holds every clip', async () => {
    const target = await workspace();
    await render(target);

    expect(await rows(target)).toEqual(['| World render | PASS | world shots: 2 rendered, current |']);
  });

  it('calls the world render out of date when the gone clip is of a shot that is no world shot any more', async () => {
    const target = await workspace();
    await render(target);
    await editShots(target, {
      'shot-007': {
        source: 'ai-clip',
        prompts: { keyframe: 'assets/keyframes/shot-007.png', video: 'A slow camera move.' },
        refs: { style: [], characters: ['mara'] },
      },
    });
    await rm(target.file('assets/worlds/shot-007.16x9.mp4'));

    expect(await rows(target)).toEqual(fail(OUT_OF_DATE));
  });

  it('gives a project without a world shot no row', async () => {
    const target = await workspace({ worldShots: [], directions: {} });

    expect(await rows(target)).toEqual([]);
  });
});
