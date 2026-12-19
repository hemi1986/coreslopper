// ST-260: `world render <project>` renders every world shot into its clips, tested with a stand-in for Meridian.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parse as parseYaml, stringify } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ValidationError,
  WorldRenderRecordSchema,
  worldRenderHashInput,
  worldRenderInputHash,
  worldRenderState,
  type WorldRenderInputs,
  type WorldRenderRecord,
} from '../packages/core/src/index.ts';
import type { ProcessResult, RunProcess } from '../packages/cli/src/meridian.ts';
import { hashSetWorld } from '../packages/cli/src/world-plates.ts';
import { renderWorldShots, worldRenderLines } from '../packages/cli/src/world-render.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

function put(path: string, content: string | Buffer = ''): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

interface Call {
  command: string;
  args: string[];
}

interface Stand {
  run: RunProcess;
  calls: Call[];
  /** What `stage` answers instead of staging, as `[exit, json]`. */
  stage?: [number, Record<string, unknown>];
  /** What `produce` answers instead of rendering. */
  produce?: [number, Record<string, unknown>];
  /** What `doctor` answers instead of ok. */
  doctor?: [number, Record<string, unknown>];
  /** The credits.json `produce` writes. */
  credits?: Record<string, unknown>;
  /** The stage input as Meridian read it. */
  input?: { fps: number; sets: Record<string, string>; shots: Record<string, unknown>[] };
  /** The production.yaml as `produce` read it. */
  production?: { portrait: boolean };
  /** What Meridian wrote on stderr while it ran. */
  progress: string[];
}

/** Meridian as a stand-in: it answers the way F1, F4, F7, F10 and F11 of the research say and writes what they say. */
function stand(): Stand {
  const calls: Call[] = [];
  const stub: Stand = {
    calls,
    progress: [],
    run: async (command, args, options) => {
      const [, name, ...rest] = args;
      calls.push({ command, args: args.slice(1) });
      const flag = (key: string) => rest[rest.indexOf(key) + 1]!;
      const answer = (status: number, data: Record<string, unknown>): ProcessResult => {
        const stdout = JSON.stringify(data);
        // As the real process does with a progress callback: hand the output over as it comes and keep no copy.
        if (options?.onOutput) {
          options.onOutput('stderr', Buffer.from(`${String(name)}: working\n`));
          options.onOutput('stdout', Buffer.from(stdout));
          return { status, stdout: '', stderr: '' };
        }
        return { status, stdout, stderr: '' };
      };
      if (name === 'doctor') return answer(...(stub.doctor ?? [0, { ok: true, version: '0.3.0', gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6' }]));
      if (name === 'stage') {
        if (stub.stage) return answer(...stub.stage);
        const out = flag('--out');
        const input = parseYaml(readFileSync(rest[0]!, 'utf8')) as NonNullable<Stand['input']>;
        stub.input = input;
        put(join(out, 'stage.json'), JSON.stringify({ version: 1, shots: input.shots.map((shot) => ({ shot: shot.shot, world: shot.world })), sets: {} }));
        put(join(out, 'Plan.html'), '<html>plan</html>');
        put(
          join(out, 'production.yaml'),
          stringify({
            version: 1,
            id: 'world-render',
            title: 'x',
            portrait: true,
            coreslopper: false,
            sets: Object.fromEntries(Object.keys(input.sets).map((set) => [set, { project: `sets/${set}` }])),
            edit: input.shots.map((shot) => ({ world: shot.world, shot: shot.shot })),
          }),
        );
        return answer(0, { ok: true, rendered: false, folder: out });
      }
      if (name === 'produce') {
        if (stub.produce) return answer(...stub.produce);
        const production = parseYaml(readFileSync(rest[0]!, 'utf8')) as { portrait: boolean; edit: { shot: string }[] };
        stub.production = production;
        const out = flag('--out');
        const canvases = production.portrait ? ['16x9', '9x16'] : ['16x9'];
        const shots = production.edit.map((entry, index) => ({ id: `shot-${String(index + 1).padStart(3, '0')}`, original: entry.shot }));
        put(join(out, 'production.json'), JSON.stringify({ version: 1, edit: { shots } }));
        // F12: the short edge is `--height`, else the profile's; the portrait canvas swaps width and height. The
        // stand-in's clip says its own size.
        const short = rest.includes('--height') ? Number(flag('--height')) : flag('--profile') === 'draft' ? 360 : 1080;
        const long = (short * 16) / 9;
        for (const canvas of canvases) {
          const size = canvas === '16x9' ? `${long}x${short}` : `${short}x${long}`;
          for (const shot of shots) put(join(out, canvas, 'clips', `${shot.id}.mp4`), `${canvas} ${shot.original} ${size}`);
        }
        if (stub.credits) put(join(out, 'credits.json'), JSON.stringify(stub.credits));
        return answer(0, { ok: true, complete: true, key: 'k' });
      }
      return answer(2, { ok: false, error: 'ValueError', message: `unknown command ${String(name)}` });
    },
  };
  return stub;
}

const text = (error: unknown): string => {
  expect(error).toBeInstanceOf(ValidationError);
  const refusal = error as ValidationError;
  return [refusal.message, ...refusal.details].join('\n');
};

async function refused(promise: Promise<unknown>): Promise<string> {
  return text(await promise.then(() => undefined, (error: unknown) => error));
}

const quiet = { log: () => undefined, platform: 'linux' as const, env: {} };
const render = (
  target: WorldRenderWorkspace,
  meridian: Stand,
  extra: { progress?: (text: string) => void } = {},
  options: Parameters<typeof renderWorldShots>[3] = {},
) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { ...quiet, run: meridian.run, progress: (line) => meridian.progress.push(line), ...extra },
    options,
  );
const stages = (meridian: Stand) => meridian.calls.filter((call) => ['stage', 'produce'].includes(call.args[0]!));

/** What a run left in `assets/worlds/`: every file with its content. */
function worlds(target: WorldRenderWorkspace): Record<string, string> {
  const folder = target.file('assets/worlds');
  return Object.fromEntries(readdirSync(folder).sort().map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}

describe('world render', () => {
  it('ST-260: World shots are rendered in both orientations', async () => {
    const target = await workspace();
    const meridian = stand();
    const result = await render(target, meridian);

    expect(result.kind).toBe('rendered');
    for (const shot of ['shot-003', 'shot-007']) {
      expect(readFileSync(target.file(`assets/worlds/${shot}.16x9.mp4`), 'utf8')).toBe(`16x9 ${shot === 'shot-003' ? 's001' : 's002'} 1920x1080`);
      expect(readFileSync(target.file(`assets/worlds/${shot}.9x16.mp4`), 'utf8')).toBe(`9x16 ${shot === 'shot-003' ? 's001' : 's002'} 1080x1920`);
    }

    const record = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(record.quality).toBe('final');
    expect(record.meridianVersion).toBe('0.3.0');
    expect(record.settings).toEqual({ shortSide: 1080, samples: 48, rays: 512, crf: 14 });
    expect(record.fps).toBe(30);
    expect(record.sets).toEqual(['hangar']);
    expect(record.shots).toEqual([
      {
        shot: 'shot-003',
        set: 'hangar',
        frames: 120,
        clips: [
          { orientation: '16x9', file: 'assets/worlds/shot-003.16x9.mp4' },
          { orientation: '9x16', file: 'assets/worlds/shot-003.9x16.mp4' },
        ],
      },
      {
        shot: 'shot-007',
        set: 'hangar',
        frames: 90,
        clips: [
          { orientation: '16x9', file: 'assets/worlds/shot-007.16x9.mp4' },
          { orientation: '9x16', file: 'assets/worlds/shot-007.9x16.mp4' },
        ],
      },
    ]);
    // Meridian's stage record is kept as it wrote it, and its plan viewer is filed.
    expect(JSON.parse(readFileSync(target.file('assets/worlds/stage.json'), 'utf8')).version).toBe(1);
    expect(readFileSync(target.file('review/worlds/shots.html'), 'utf8')).toBe('<html>plan</html>');
    expect(worldRenderLines(result)[0]).toBe('✔ 2 world shots rendered in final quality with Meridian 0.3.0');
  });

  it('ST-260: A world shot without a world direction is refused', async () => {
    const target = await workspace({ directions: { 'shot-003': { target: 'door' } } });
    const meridian = stand();
    const message = await refused(render(target, meridian));
    expect(message).toContain('shot-007: no world direction (assets/worlds/shot-007.yaml)');
    expect(stages(meridian)).toEqual([]);
    expect(existsSync(target.file('assets/worlds/render.json'))).toBe(false);
  });

  it('ST-260: A negative check of Meridian keeps the earlier world render', async () => {
    const target = await workspace();
    const meridian = stand();
    await render(target, meridian);
    // An input changed since (ST-261: a current world render is not rendered again), so the next run calls Meridian.
    await target.direction('shot-003', { target: 'deck' });
    const earlier = worlds(target);
    expect(Object.keys(earlier)).toEqual([
      'render.json',
      'shot-003.16x9.mp4',
      'shot-003.9x16.mp4',
      'shot-003.yaml',
      'shot-007.16x9.mp4',
      'shot-007.9x16.mp4',
      'shot-007.yaml',
      'stage.json',
    ]);

    // F11's answer to a failed gate: Meridian names the shot by its edit id (`shot-001`, the first world shot of the
    // edit, which is the storyboard's shot-003); the refusal names it as the storyboard does.
    meridian.produce = [3, { ok: false, stage: 'review', format: '16x9', report: { shots: [{ id: 'shot-001', errors: ['flat frames 12 to 40'] }] } }];
    const message = await refused(render(target, meridian));
    expect(message).toContain('shot-003');
    expect(message).not.toContain('shot-001');
    expect(message).toContain('flat frames 12 to 40');
    expect(worlds(target)).toEqual(earlier);
  });

  it('ST-260: A project without a world shot is refused', async () => {
    const target = await workspace({ worldShots: [], directions: {} });
    const meridian = stand();
    expect(await refused(render(target, meridian))).toContain('no world shot in the storyboard');
    expect(stages(meridian)).toEqual([]);
  });
});

describe('world render: plan, draft and current', () => {
  it('ST-261: A plan renders nothing and writes the plan viewer', async () => {
    const target = await workspace();
    const meridian = stand();
    const before = worlds(target);
    const result = await render(target, meridian, {}, { plan: true });

    expect(readFileSync(target.file('review/worlds/shots.html'), 'utf8')).toBe('<html>plan</html>');
    expect(stages(meridian).map((call) => call.args[0])).toEqual(['stage']);
    // No clip, no record, no stage record: `assets/worlds/` is as it was.
    expect(worlds(target)).toEqual(before);
    expect(worldRenderLines(result)).toEqual(['✔ 2 world shots planned, nothing rendered', 'Plan viewer: review/worlds/shots.html']);
  });

  it('ST-261: A draft files draft clips', async () => {
    const target = await workspace({ worldShots: ['shot-003'] });
    const meridian = stand();
    const result = await render(target, meridian, {}, { draft: true });

    expect(readFileSync(target.file('assets/worlds/shot-003.16x9.mp4'), 'utf8')).toBe('16x9 s001 640x360');
    expect(readFileSync(target.file('assets/worlds/shot-003.9x16.mp4'), 'utf8')).toBe('9x16 s001 360x640');
    const produce = meridian.calls.find((call) => call.args[0] === 'produce')!;
    expect(produce.args[produce.args.indexOf('--profile') + 1]).toBe('draft');

    const record = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(record.quality).toBe('draft');
    // Meridian's draft profile (F12), not the final quality of the workspace.
    expect(record.settings).toEqual({ shortSide: 360, samples: 2, rays: 64, crf: 15 });
    expect(readFileSync(target.file('review/worlds/shots.html'), 'utf8')).toBe('<html>plan</html>');
    expect(worldRenderLines(result)[0]).toBe('✔ 1 world shot rendered in draft quality with Meridian 0.3.0');
  });

  it('ST-261: A current final world render is not rendered again', async () => {
    const target = await workspace();
    await render(target, stand());
    const earlier = worlds(target);

    const meridian = stand();
    const result = await render(target, meridian);

    expect(meridian.calls).toEqual([]);
    expect(worlds(target)).toEqual(earlier);
    expect(worldRenderLines(result)).toEqual(['world render: 2 shots current']);
  });

  it('ST-261: A draft over a current final world render is refused', async () => {
    const target = await workspace();
    await render(target, stand());
    const earlier = worlds(target);

    const meridian = stand();
    const message = await refused(render(target, meridian, {}, { draft: true }));

    expect(message).toContain('the world render is final and current');
    expect(meridian.calls).toEqual([]);
    expect(worlds(target)).toEqual(earlier);
  });
});

const recordOf = (target: WorldRenderWorkspace) =>
  WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));

describe('world render: drafts, plans and states beyond the scenarios', () => {
  it('renders the final quality over a draft, a current draft only once, and a draft over a changed final one', async () => {
    const target = await workspace();
    await render(target, stand(), {}, { draft: true });

    const again = stand();
    expect(worldRenderLines(await render(target, again, {}, { draft: true }))).toEqual(['world render: 2 shots current']);
    expect(again.calls).toEqual([]);

    const final = stand();
    await render(target, final);
    expect(stages(final).map((call) => call.args[0])).toEqual(['stage', 'produce']);
    expect(recordOf(target).quality).toBe('final');

    // The camera changed: the final world render is out of date, so a draft may replace it.
    await target.direction('shot-003', { target: 'deck' });
    await render(target, stand(), {}, { draft: true });
    expect(recordOf(target).quality).toBe('draft');
  });

  it('keeps a draft current when only the final quality of the workspace would differ', async () => {
    const target = await workspace();
    await render(target, stand(), {}, { draft: true });
    // A smaller master changes the size of the final clips, not of the 640x360 draft.
    const config = parseYaml(readFileSync(target.file('project.yaml'), 'utf8')) as { formats: { master: object } };
    config.formats.master = { aspect: '16:9', width: 1280, height: 720, fps: 30 };
    writeFileSync(target.file('project.yaml'), stringify(config));

    const meridian = stand();
    expect((await render(target, meridian, {}, { draft: true })).kind).toBe('current');
    expect(meridian.calls).toEqual([]);
  });

  it('plans over a current final world render and leaves it alone', async () => {
    const target = await workspace();
    await render(target, stand());
    const earlier = worlds(target);

    const meridian = stand();
    expect((await render(target, meridian, {}, { plan: true })).kind).toBe('planned');
    expect(stages(meridian).map((call) => call.args[0])).toEqual(['stage']);
    expect(worlds(target)).toEqual(earlier);
    expect(existsSync(join(target.root, '.cache', 'meridian', 'demo-world-plan'))).toBe(false);
  });

  it('refuses a plan Meridian refuses or writes no viewer for, and --plan with --draft', async () => {
    const target = await workspace();
    const refusedPlan = stand();
    refusedPlan.stage = [3, { ok: false, message: 's002 cannot be solved' }];
    expect(await refused(render(target, refusedPlan, {}, { plan: true }))).toContain('shot-007 cannot be solved');

    const silent = stand();
    const run = silent.run;
    silent.run = async (command, args, options) => {
      const result = await run(command, args, options);
      if (args[1] === 'stage') await rm(join(args[args.indexOf('--out') + 1]!, 'Plan.html'));
      return result;
    };
    expect(await refused(render(target, silent, {}, { plan: true }))).toContain('Meridian wrote no Plan.html');

    const both = stand();
    expect(await refused(render(target, both, {}, { plan: true, draft: true }))).toContain('--plan or --draft, not both');
    expect(both.calls).toEqual([]);
    expect(existsSync(target.file('review/worlds/shots.html'))).toBe(false);
  });

  it('writes the plan viewer of a run whose render Meridian refuses', async () => {
    const target = await workspace();
    const meridian = stand();
    meridian.produce = [3, { ok: false, message: 'flat frames' }];
    await refused(render(target, meridian));
    expect(readFileSync(target.file('review/worlds/shots.html'), 'utf8')).toBe('<html>plan</html>');
    expect(existsSync(target.file('assets/worlds/render.json'))).toBe(false);
  });

  it('says what a world render is: not rendered, changed, draft or current', () => {
    const inputs: WorldRenderInputs = {
      fps: 30,
      orientations: ['16x9'],
      shots: [{ shot: 'shot-003', set: 'hangar', frames: 120, take: { shot: 's001', target: 'door' } }],
      worlds: { hangar: 'a'.repeat(64) },
      final: { shortSide: 1080, samples: 48, rays: 512, crf: 14 },
    };
    const record = (quality: 'draft' | 'final'): WorldRenderRecord => ({
      version: 1,
      meridianVersion: '0.3.0',
      quality,
      settings: worldRenderHashInput(inputs, quality).settings,
      inputHash: worldRenderInputHash(worldRenderHashInput(inputs, quality)),
      fps: 30,
      sets: ['hangar'],
      shots: [{ shot: 'shot-003', set: 'hangar', frames: 120, clips: [{ orientation: '16x9', file: 'assets/worlds/shot-003.16x9.mp4' }] }],
      credits: [],
    });
    const there = () => true;
    const changed: WorldRenderInputs = { ...inputs, worlds: { hangar: 'b'.repeat(64) } };

    expect(worldRenderState(undefined, inputs, there)).toBe('not-rendered');
    expect(worldRenderState(record('final'), inputs, () => false)).toBe('not-rendered');
    expect(worldRenderState(record('final'), inputs, there)).toBe('current');
    expect(worldRenderState(record('draft'), inputs, there)).toBe('draft');
    expect(worldRenderState(record('final'), changed, there)).toBe('changed');
    expect(worldRenderState(record('draft'), changed, there)).toBe('changed');
    // The inputs cannot be read now, for example without a world direction.
    expect(worldRenderState(record('final'), undefined, there)).toBe('changed');
  });
});

describe('world render beyond the scenarios', () => {
  it('hands Meridian the storyboard, the world directions and the final quality', async () => {
    const target = await workspace({
      directions: {
        'shot-003': {
          target: 'door',
          yaw: 20,
          // 8 s at 30 fps is frame 240 of the film, frame 60 of the shot that starts at 6 s.
          actions: [{ object: 'door', end: { type: 'downbeat', index: 2 } }],
          effects: [{ id: 'steam', kind: 'steam', stop: 100 }],
        },
        'shot-007': { target: 'deck' },
      },
    });
    const meridian = stand();
    await render(target, meridian);

    expect(meridian.input?.fps).toBe(30);
    expect(meridian.input?.sets).toEqual({ hangar: 'sets/hangar/venue.yaml' });
    expect(meridian.input?.shots).toEqual([
      {
        target: 'door',
        yaw: 20,
        actions: [{ object: 'door', start: 0, end: 60 }],
        effects: [{ id: 'steam', kind: 'steam', start: 0, stop: 100 }],
        shot: 's001',
        world: 'hangar',
        frames: 120,
        note: 'The hangar door rises in shot-003.',
      },
      { target: 'deck', shot: 's002', world: 'hangar', frames: 90, note: 'The hangar door rises in shot-007.' },
    ]);

    const stage = meridian.calls.find((call) => call.args[0] === 'stage')!;
    const produce = meridian.calls.find((call) => call.args[0] === 'produce')!;
    const cache = stage.args[stage.args.indexOf('--cache') + 1]!;
    expect(cache).toBe(join(target.root, '.cache', 'meridian', 'cache'));
    expect(produce.args.slice(2)).toEqual([
      '--out',
      expect.stringMatching(/world-render\/produce$/),
      '--profile',
      'master',
      '--height',
      '1080',
      '--samples',
      '48',
      '--rays',
      '512',
      '--crf',
      '14',
      '--cache',
      cache,
      '--json',
    ]);
    expect(meridian.production?.portrait).toBe(true);
    // The build folder is gone, the shared cache stays for the next run.
    expect(existsSync(join(target.root, '.cache', 'meridian', 'cache'))).toBe(true);
    expect(existsSync(join(target.root, '.cache', 'meridian', 'demo-world-render'))).toBe(false);

    const record = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(record.inputHash).toMatch(/^[0-9a-f]{64}$/);
    // The same inputs give the same hash; a changed set world gives another. A lost clip makes the same inputs render again.
    await rm(target.file('assets/worlds/shot-003.16x9.mp4'));
    await render(target, meridian);
    expect(existsSync(target.file('assets/worlds/shot-003.16x9.mp4'))).toBe(true);
    const again = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(again.inputHash).toBe(record.inputHash);
    const before = hashSetWorld(target.file('sets/hangar/world'));
    writeFileSync(target.file('sets/hangar/world/venue.yaml'), 'version: 1\nenvironment: {sun: [1, 1, 0]}\n');
    expect(hashSetWorld(target.file('sets/hangar/world'))).not.toBe(before);
    await render(target, meridian);
    const changed = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(changed.inputHash).not.toBe(record.inputHash);
  });

  it('cuts the note to 600 characters and takes the direction note before the description', async () => {
    const target = await workspace({ directions: { 'shot-003': { target: 'door', note: 'é'.repeat(700) }, 'shot-007': { target: 'deck' } } });
    const meridian = stand();
    await render(target, meridian);
    expect([...(meridian.input?.shots[0]!.note as string)]).toHaveLength(600);
  });

  it('files the 9:16 clip alone for a project with portrait formats only, and the 16:9 clip alone without them', async () => {
    const portrait = await workspace({ formats: { master: [1080, 1920] } });
    const meridian = stand();
    const result = await render(portrait, meridian);
    expect(meridian.production?.portrait).toBe(true);
    expect(readdirSync(portrait.file('assets/worlds')).filter((name) => name.endsWith('.mp4'))).toEqual(['shot-003.9x16.mp4', 'shot-007.9x16.mp4']);
    expect(result.kind === 'rendered' && result.shots.map((shot) => shot.clips.map((clip) => clip.orientation))).toEqual([['9x16'], ['9x16']]);
    const produce = meridian.calls.find((call) => call.args[0] === 'produce')!;
    expect(produce.args[produce.args.indexOf('--height') + 1]).toBe('1080');

    const landscape = await workspace({ formats: { master: [1920, 1080], derivatives: [[1080, 1080]] } });
    const other = stand();
    await render(landscape, other);
    expect(other.production?.portrait).toBe(false);
    expect(readdirSync(landscape.file('assets/worlds')).filter((name) => name.endsWith('.mp4'))).toEqual(['shot-003.16x9.mp4', 'shot-007.16x9.mp4']);
  });

  it('removes clips of shots that are no longer world shots', async () => {
    const target = await workspace();
    put(target.file('assets/worlds/shot-009.16x9.mp4'), 'old');
    put(target.file('assets/worlds/shot-009.9x16.mp4'), 'old');
    put(target.file('assets/worlds/notes.txt'), 'mine');
    await render(target, stand());
    const names = readdirSync(target.file('assets/worlds'));
    expect(names).not.toContain('shot-009.16x9.mp4');
    expect(names).not.toContain('shot-009.9x16.mp4');
    expect(names).toContain('notes.txt');
    expect(names).toContain('shot-003.16x9.mp4');
  });

  it('records the credits Meridian writes', async () => {
    const target = await workspace();
    const meridian = stand();
    meridian.credits = {
      version: 1,
      assets: [
        { id: 'r0a1b2c', title: 'Blue Marble', role: 'texture', rights: 'licensed', credit: 'NASA GSFC', sha256: 'x' },
        { id: 'r9', title: 'A study', role: 'study', rights: 'study', credit: 'Someone', sha256: 'y' },
      ],
    };
    await render(target, meridian);
    const record = WorldRenderRecordSchema.parse(JSON.parse(readFileSync(target.file('assets/worlds/render.json'), 'utf8')));
    expect(record.credits).toEqual([{ id: 'r0a1b2c', role: 'texture', title: 'Blue Marble', credit: 'NASA GSFC', rights: 'licensed' }]);
  });

  it("prints Meridian's progress as it comes", async () => {
    const target = await workspace();
    const meridian = stand();
    await render(target, meridian);
    expect(meridian.progress).toEqual(['stage: working\n', 'produce: working\n']);
  });

  it('names every reason at once before Meridian runs', async () => {
    const target = await workspace({
      installed: false,
      directions: { 'shot-003': 'target: door\nframes: 3\n', 'shot-009': { target: 'door' } },
    });
    const meridian = stand();
    const message = await refused(render(target, meridian));
    expect(message).toContain('Meridian is not installed');
    expect(message).toContain('assets/worlds/shot-003.yaml: frames comes from the storyboard');
    expect(message).toContain('shot-007: no world direction (assets/worlds/shot-007.yaml)');
    expect(message).toContain('assets/worlds/shot-009.yaml: shot-009 is not a world shot');
    expect(meridian.calls).toEqual([]);

    const unready = await workspace();
    const stub = stand();
    stub.doctor = [2, { ok: false, error: 'RuntimeError', message: 'no OpenGL 4.3' }];
    expect(await refused(render(unready, stub))).toContain('no OpenGL 4.3');
    expect(stages(stub)).toEqual([]);
  });

  it('refuses a missing venue file, a world direction that is not YAML and a stage that Meridian refuses', async () => {
    const target = await workspace({ directions: { 'shot-003': 'target: [', 'shot-007': { target: 'deck' } } });
    await rm(target.file('sets/hangar/world/venue.yaml'));
    const message = await refused(render(target, stand()));
    expect(message).toContain('set hangar: the venue file sets/hangar/world/venue.yaml does not exist');
    expect(message).toContain('assets/worlds/shot-003.yaml: invalid YAML');

    const refusedStage = await workspace();
    const meridian = stand();
    meridian.stage = [3, { ok: false, world: 'hangar', message: 'hangar: s002 cannot be solved' }];
    const staged = await refused(render(refusedStage, meridian));
    expect(staged).toContain('shot-007');
    expect(staged).not.toContain('s002');
    expect(staged).toContain('cannot be solved');

    // An edit id in a stage answer is translated by position as well.
    const byPosition = stand();
    byPosition.stage = [3, { ok: false, check: { report: 'shot-002: no camera' } }];
    expect(await refused(render(refusedStage, byPosition))).toContain('shot-007: no camera');
    expect(meridian.calls.some((call) => call.args[0] === 'produce')).toBe(false);
    expect(existsSync(refusedStage.file('assets/worlds/render.json'))).toBe(false);
  });

  it('refuses a production Meridian did not complete, and one with a clip missing', async () => {
    const target = await workspace();
    const meridian = stand();
    meridian.produce = [0, { ok: true, complete: false }];
    expect(await refused(render(target, meridian))).toContain('did not complete');

    const missing = stand();
    const original = missing.run;
    missing.run = async (command, args, options) => {
      const result = await original(command, args, options);
      if (args[1] === 'produce') await rm(join(args[args.indexOf('--out') + 1]!, '9x16', 'clips', 'shot-002.mp4'));
      return result;
    };
    const message = await refused(render(target, missing));
    expect(message).toContain('shot-007: Meridian wrote no 9x16 clip');
    expect(existsSync(target.file('assets/worlds/render.json'))).toBe(false);

    // No stage record: refused before any clip is filed, the earlier world render stays.
    const earlier = stand();
    await render(target, earlier);
    await target.direction('shot-003', { target: 'deck' });
    const kept = worlds(target);
    const lost = stand();
    const run = lost.run;
    lost.run = async (command, args, options) => {
      const result = await run(command, args, options);
      if (args[1] === 'produce') await rm(join(args[args.indexOf('--out') + 1]!, '..', 'stage', 'stage.json'));
      return result;
    };
    const none = await refused(render(target, lost));
    expect(none).toContain('Meridian wrote no stage.json');
    expect(none).toContain('the earlier world render is kept');
    expect(worlds(target)).toEqual(kept);
  });
});
