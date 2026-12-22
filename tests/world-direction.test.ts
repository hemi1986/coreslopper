/**
 * ST-259: a world direction (`assets/worlds/<shot>.yaml`) is checked when it is written – ADR 0075 decision 3. The
 * check reads the keys and the times only; an anchor becomes a frame of the shot at the master's frame rate.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '@coreslopper/core';
import { checkWorldDirection, isWorldDirectionFile } from '../packages/cli/src/world-direction.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { WORLD_DIRECTION, worldDirectionWorkspace, type WorldDirectionWorkspace } from './helpers/world-direction-project.ts';

const workspaces: WorldDirectionWorkspace[] = [];
const HOOK = resolve(
  existsSync('workspace/.claude/hooks/validate-artifacts.mjs')
    ? 'workspace/.claude/hooks/validate-artifacts.mjs'
    : '.claude/hooks/validate-artifacts.mjs',
);

async function workspace(options: Parameters<typeof worldDirectionWorkspace>[0] = {}): Promise<WorldDirectionWorkspace> {
  const created = await worldDirectionWorkspace(options);
  workspaces.push(created);
  // The hook runs the workspace's CLI: give the temporary workspace the script and keep the repository's packages.
  await writeFile(
    join(created.root, 'package.json'),
    JSON.stringify({ name: 'coreslopper', type: 'module', scripts: { cli: 'tsx packages/cli/src/index.ts' } }),
  );
  return created;
}

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

/** Every problem the refusal reports: its message, then its details. */
async function refusal(run: () => Promise<unknown>): Promise<string[]> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return [(error as ValidationError).message, ...(error as ValidationError).details];
  }
  throw new Error('expected a ValidationError');
}

const check = (target: WorldDirectionWorkspace, shot = 'shot-003') => checkWorldDirection({ projectDir: target.projectDir, shot });

function runHook(file: string) {
  return spawnSync(process.execPath, [HOOK], {
    cwd: process.cwd(),
    input: JSON.stringify({ tool_input: { file_path: file } }),
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('world direction', () => {
  it('ST-259: An action that ends on a downbeat is accepted', async () => {
    const target = await workspace();
    const checked = await check(target);
    expect(checked.shot.startFrame).toBe(300);
    expect(checked.shot.durationInFrames).toBe(120);
    // 11.5 s at 30 fps is frame 345 of the film, frame 45 of the shot.
    expect(checked.actions).toEqual([{ start: 0, end: 45 }]);
    expect(await validateChangedFile(target.directionPath())).toBe('world direction');
  });

  it('ST-259: A key the storyboard owns is refused', async () => {
    const target = await workspace({ direction: { ...WORLD_DIRECTION, frames: 200 } });
    expect(await refusal(() => check(target))).toEqual(['assets/worlds/shot-003.yaml: frames comes from the storyboard']);
    for (const key of ['shot', 'world', 'label', 'layer']) {
      await writeFile(target.directionPath(), `target: door\n${key}: x\n`);
      expect((await refusal(() => check(target)))[0]).toBe(`assets/worlds/shot-003.yaml: ${key} comes from the storyboard`);
    }
  });

  it('ST-259: An anchor outside the shot is refused', async () => {
    const target = await workspace({
      direction: { target: 'door', actions: [{ object: 'door', end: { type: 'downbeat', index: 3 } }] },
    });
    // 15 s at 30 fps is frame 450 of the film, frame 150 of the shot.
    expect(await refusal(() => check(target))).toEqual(["shot-003: action 1 ends at frame 150, outside the shot's 120 frames"]);
    expect(await refusal(() => validateChangedFile(target.directionPath()))).toEqual([
      "shot-003: action 1 ends at frame 150, outside the shot's 120 frames",
    ]);
  });

  it('ST-259: A world direction without a world shot is refused', async () => {
    const target = await workspace({ shot: 'shot-005' });
    await writeFile(target.directionPath('shot-005'), 'target: door\n');
    expect(await refusal(() => check(target, 'shot-005'))).toEqual(['assets/worlds/shot-005.yaml: shot-005 is not a world shot']);
    expect(await refusal(() => validateChangedFile(target.directionPath('shot-005')))).toEqual([
      'assets/worlds/shot-005.yaml: shot-005 is not a world shot',
    ]);
  });
});

describe('world direction checks beyond the scenarios', () => {
  it('refuses a shot the storyboard lacks and a file that is no mapping, with no target or with another key', async () => {
    const target = await workspace({ direction: 'target: door\n' });
    await writeFile(target.directionPath('shot-009'), 'target: door\n');
    expect((await refusal(() => check(target, 'shot-009')))[0]).toBe('assets/worlds/shot-009.yaml: shot-009 is not in the storyboard');
    const rows: [string, string][] = [
      ['- door\n', 'a world direction is a mapping with at least a target'],
      ['', 'a world direction is a mapping with at least a target'],
      ['note: a door\n', 'a world direction needs a target'],
      ['target: "  "\n', 'a world direction needs a target'],
      ['target: door\nspeed: 3\n', 'unknown key "speed" (a world direction has target, note, mode, include,'],
    ];
    for (const [text, message] of rows) {
      await writeFile(target.directionPath(), text);
      const [first] = await refusal(() => check(target));
      expect(first).toContain(`assets/worlds/shot-003.yaml: ${message}`);
    }
  });

  it('reports every problem: the first as the message, the others as details', async () => {
    const target = await workspace({ direction: 'frames: 200\nlabel: x\nspeed: 3\n' });
    expect(await refusal(() => check(target))).toEqual([
      'assets/worlds/shot-003.yaml: frames comes from the storyboard',
      'assets/worlds/shot-003.yaml: label comes from the storyboard',
      expect.stringContaining('unknown key "speed"'),
      'assets/worlds/shot-003.yaml: a world direction needs a target',
    ]);
  });

  it('takes frames of the shot, checks them against its length and reads an effect the same way', async () => {
    const accepted = await workspace({
      direction: {
        target: 'door',
        note: 'The door rises.',
        actions: [{ object: 'door', start: 10, end: 119 }],
        effects: [{ id: 'steam', kind: 'steam', start: { type: 'downbeat', index: 2 }, stop: 120 }],
      },
    });
    const checked = await check(accepted);
    expect(checked.actions).toEqual([{ start: 10, end: 119 }]);
    expect(checked.effects).toEqual([{ start: 45, stop: 120 }]);

    // A missing start is 0; an effect with neither time is accepted as it is.
    const open = await workspace({ direction: { target: 'door', effects: [{ id: 'dust', kind: 'dust', stop: 60 }, { id: 'steam' }] } });
    expect((await check(open)).effects).toEqual([{ start: 0, stop: 60 }, {}]);

    const cases: [Record<string, unknown>, string][] = [
      [{ actions: [{ end: 120 }] }, "shot-003: action 1 ends at frame 120, outside the shot's 120 frames"],
      [{ actions: [{ start: 5, end: 5 }] }, 'shot-003: action 1 starts at frame 5, not before it ends at frame 5'],
      [{ actions: [{ start: 130, end: 140 }] }, "shot-003: action 1 starts at frame 130, outside the shot's 120 frames"],
      [{ actions: [{ start: { type: 'time', seconds: 5 }, end: 40 }] }, "shot-003: action 1 starts at frame -150, outside the shot's 120 frames"],
      [{ actions: [{ object: 'door' }] }, 'shot-003: action 1 needs an end'],
      [{ actions: [{ end: -1 }] }, 'shot-003: action 1 end is neither a frame of the shot (an integer from 0) nor an anchor'],
      [{ actions: [{ end: 1.5 }] }, 'shot-003: action 1 end is neither a frame of the shot (an integer from 0) nor an anchor'],
      [{ actions: [{ end: '45' }] }, 'shot-003: action 1 end is neither a frame of the shot (an integer from 0) nor an anchor'],
      [{ actions: [{ end: { type: 'downbeat', index: 9 } }] }, 'shot-003: action 1 end: Downbeat anchor references missing downbeat 9.'],
      [{ actions: [{ end: { type: 'sometime' } }] }, expect.stringContaining('shot-003: action 1 end is not an anchor (')],
      [{ actions: 'door' }, 'assets/worlds/shot-003.yaml: actions is a list'],
      [{ actions: ['door'] }, 'shot-003: action 1 is a mapping'],
      [{ effects: [{ start: 0, stop: 121 }] }, "shot-003: effect 1 stops at frame 121, outside the shot's 120 frames"],
      [{ effects: [{ start: 120, stop: 120 }] }, "shot-003: effect 1 starts at frame 120, outside the shot's 120 frames"],
      [{ effects: [{ start: 30, stop: 30 }] }, 'shot-003: effect 1 starts at frame 30, not before it stops at frame 30'],
      [{ effects: [{ stop: 0 }] }, 'shot-003: effect 1 starts at frame 0, not before it stops at frame 0'],
    ];
    for (const [extra, message] of cases) {
      const target = await workspace({ direction: { target: 'door', ...extra } });
      expect((await refusal(() => check(target)))[0]).toEqual(message);
    }
  });

  it('takes the camera keys of Meridian 0.6.0 and reads a switch at a frame or an anchor', async () => {
    const accepted = await workspace({
      direction: {
        target: 'door',
        pitch_arc: 0,
        focus: { target: 'sign', source: 'door', window: { start: 0.2, end: 0.6 } },
        window: { start: 0, end: 0.8 },
        lock_eye_at: 1,
        portrait: { fov: 50, must_see: ['sign'] },
        reflector: { receiver: 'floor' },
        switches: [
          { circuit: 'neon', frame: 0, level: 0 },
          { circuit: 'neon', frame: { type: 'downbeat', index: 2 }, level: 1 },
        ],
      },
    });
    expect((await check(accepted)).switches).toEqual([{ frame: 0 }, { frame: 45 }]);

    const cases: [unknown, string][] = [
      [[{ circuit: 'neon', frame: 120, level: 1 }], "shot-003: switch 1 is at frame 120, outside the shot's 120 frames"],
      [[{ circuit: 'neon', level: 1 }], 'shot-003: switch 1 needs a frame'],
      [[{ frame: 1.5 }], 'shot-003: switch 1 frame is neither a frame of the shot (an integer from 0) nor an anchor'],
      ['neon', 'assets/worlds/shot-003.yaml: switches is a list'],
    ];
    for (const [switches, message] of cases) {
      const target = await workspace({ direction: { target: 'door', switches } });
      expect(await refusal(() => check(target))).toEqual([message]);
    }
  });

  it('numbers the actions and effects from 1 in their list', async () => {
    const target = await workspace({
      direction: { target: 'door', actions: [{ end: 5 }, { end: 200 }], effects: [{ start: 0, stop: 5 }, { start: 0, stop: 500 }] },
    });
    expect(await refusal(() => check(target))).toEqual([
      "shot-003: action 2 ends at frame 200, outside the shot's 120 frames",
      "shot-003: effect 2 stops at frame 500, outside the shot's 120 frames",
    ]);
  });

  it('knows a world direction by its place', () => {
    expect(isWorldDirectionFile('/w/projects/p/assets/worlds/shot-003.yaml')).toBe(true);
    expect(isWorldDirectionFile('/w/projects/p/assets/worlds/render.json')).toBe(false);
    expect(isWorldDirectionFile('/w/projects/p/assets/worlds/shot-003.16x9.mp4')).toBe(false);
    expect(isWorldDirectionFile('/w/projects/p/sets/hangar/world/venue.yaml')).toBe(false);
    expect(isWorldDirectionFile('/w/projects/p/worlds/shot-003.yaml')).toBe(false);
  });
});

describe('the world direction hook', () => {
  it('the artifacts hook passes a valid world direction and blocks a broken one', async () => {
    const valid = await workspace();
    const ok = runHook(valid.directionPath());
    expect(ok.status, ok.stderr).toBe(0);

    const broken = await workspace({ direction: { ...WORLD_DIRECTION, frames: 200 } });
    const blocked = runHook(broken.directionPath());
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain('assets/worlds/shot-003.yaml: frames comes from the storyboard');
    expect(await readFile(broken.directionPath(), 'utf8')).toContain('frames');

    const record = join(valid.projectDir, 'assets', 'worlds', 'render.json');
    await writeFile(record, '{}');
    const skipped = runHook(record);
    expect(skipped.status, skipped.stderr).toBe(0);
  });
});
