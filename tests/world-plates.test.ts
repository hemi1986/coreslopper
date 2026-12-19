// ST-256: `world plates <project>` renders the plates of a set from its set world, tested with a stand-in for Meridian.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { SeriesSchema, ValidationError, WorldPlatesRecordSchema, meridianPythonPath } from '../packages/core/src/index.ts';
import type { ProcessResult, RunProcess } from '../packages/cli/src/meridian.ts';
import { creditsOf, hashSetWorld, renderCanonWorldPlates, renderWorldPlates, worldPlatesLines } from '../packages/cli/src/world-plates.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function put(path: string, content: string | Buffer = ''): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** A PNG of the given size (grey, one value), valid for its header and its data. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // grey
  const rows = Buffer.alloc((width + 1) * height);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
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
  /** What `frame` answers instead of rendering. */
  frame?: [number, Record<string, unknown>];
  /** What `references` answers. */
  references?: Record<string, unknown>;
  /** Runs while Meridian stages, as an edit of the workspace during a long render. */
  onStage?: () => void;
  /** The stage input as Meridian read it, parsed. */
  input?: { sets: Record<string, string>; shots: Record<string, unknown>[] };
}

/** Meridian as a stand-in: it answers the way F1, F4, F7 and F12 of the research say and writes what they say it writes. */
function stand(): Stand {
  const calls: Call[] = [];
  const stub: Stand = {
    calls,
    run: async (command, args) => {
      const [, name, ...rest] = args;
      calls.push({ command, args: args.slice(1) });
      const answer = (status: number, data: Record<string, unknown>): ProcessResult => ({ status, stdout: JSON.stringify(data), stderr: '' });
      if (name === 'doctor') return answer(0, { ok: true, version: '0.3.0', gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6' });
      if (name === 'stage') {
        stub.onStage?.();
        if (stub.stage) return answer(...stub.stage);
        const out = rest[rest.indexOf('--out') + 1]!;
        const input = parseYaml(readFileSync(rest[0]!, 'utf8')) as NonNullable<Stand['input']>;
        stub.input = input;
        let start = 0;
        const shots = input.shots.map((shot) => {
          const local = [start, start + (shot.frames as number)];
          start += shot.frames as number;
          return { shot: shot.shot, world: shot.world, local };
        });
        put(join(out, 'stage.json'), JSON.stringify({ version: 1, shots }));
        put(join(out, 'Plan.html'), '<html>plan</html>');
        for (const set of Object.keys(input.sets)) put(join(out, 'sets', set, 'studio', 'scene.yaml'), 'scene: {}\n');
        return answer(0, { ok: true, rendered: false, folder: out });
      }
      if (name === 'frame') {
        if (stub.frame) return answer(...stub.frame);
        const height = Number(rest[rest.indexOf('--height') + 1]);
        const wide = 2 * Math.round((height * 8) / 9);
        const portrait = rest.includes('--portrait');
        const file = rest[rest.indexOf('--out') + 1]!;
        put(file, png(portrait ? height : wide, portrait ? wide : height));
        return answer(0, { ok: true, file, size: portrait ? [height, wide] : [wide, height], frame: Number(rest[rest.indexOf('--frame') + 1]) });
      }
      if (name === 'references') return answer(0, { ok: true, ...(stub.references ?? { references: [] }) });
      return answer(2, { ok: false, error: 'ValueError', message: `unknown command ${String(name)}` });
    },
  };
  return stub;
}

interface PlateText {
  id: string;
  view?: string;
  ref?: string;
}

interface Fixture {
  root: string;
  project: string;
  file: (path: string) => string;
}

/** A workspace with Meridian installed (unless `installed` is false) and a music video with the set "hangar". */
function fixture(
  options: { installed?: boolean; master?: [number, number]; plates?: PlateText[]; world?: boolean; extra?: string } = {},
): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'world-plates-'));
  roots.push(root);
  mkdirSync(join(root, 'config'), { recursive: true });
  copyFileSync(join(__dirname, '..', 'config', 'defaults.yaml'), join(root, 'config', 'defaults.yaml'));
  if (options.installed !== false) {
    put(join(root, '.tools', 'meridian', 'studio.py'));
    put(join(root, '.tools', 'meridian', ...meridianPythonPath('linux').split('/')));
  }
  const project = join(root, 'projects', 'clip');
  const [width, height] = options.master ?? [1920, 1080];
  put(
    join(project, 'project.yaml'),
    `version: 1
slug: clip
title: Clip
created: "2026-12-19"
workflow:
  version: 0.25.0
budget_usd: 10
formats:
  master:
    aspect: "${width > height ? '16:9' : '9:16'}"
    width: ${width}
    height: ${height}
    fps: 30
providers: {}
`,
  );
  const plates = options.plates ?? [
    { id: 'door-wide', view: 'target: door\n          yaw: 20' },
    { id: 'deck-high', view: 'target: deck\n          pitch: 35' },
  ];
  put(
    join(project, 'sets.yaml'),
    `# the set bible
version: 1
sets:
  - id: hangar
    name: Hangar
    description: A hangar with a door.
    prompt: hangar, door
${options.world === false ? '' : '    world: sets/hangar/world/venue.yaml\n'}    plates:
${plates
  .map(
    (plate) => `      - id: ${plate.id}
        angle: ${plate.id.replace('-', ', ')}
${plate.ref ? `        ref: ${plate.ref}\n` : ''}${plate.view ? `        view:\n          ${plate.view}\n` : ''}`,
  )
  .join('')}${options.extra ?? ''}`,
  );
  if (options.world !== false) {
    put(join(project, 'sets', 'hangar', 'world', 'venue.yaml'), 'version: 1\nenvironment: {sun: [0, 1, 0]}\n');
    put(join(project, 'sets', 'hangar', 'world', 'studio', 'prefabs', 'crates.yaml'), 'prefabs: {}\n');
    put(join(project, 'sets', 'hangar', 'world', '.meridian', 'cache.bin'), 'cache');
  }
  return { root, project, file: (path) => join(project, path) };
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

function imageSize(file: string): [number, number] {
  const bytes = readFileSync(file);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe('world plates', () => {
  it('ST-256: Plates with a plate view are rendered', async () => {
    const f = fixture();
    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });

    expect(result.kind).toBe('rendered');
    expect(imageSize(f.file('sets/hangar/plates/door-wide.png'))).toEqual([1920, 1080]);
    expect(imageSize(f.file('sets/hangar/plates/deck-high.png'))).toEqual([1920, 1080]);

    const bible = readFileSync(f.file('sets.yaml'), 'utf8');
    expect(bible).toContain('# the set bible');
    const plates = (parseYaml(bible) as { sets: { plates: { id: string; ref?: string }[] }[] }).sets[0]!.plates;
    expect(plates.map(({ id, ref }) => [id, ref])).toEqual([
      ['door-wide', 'sets/hangar/plates/door-wide.png'],
      ['deck-high', 'sets/hangar/plates/deck-high.png'],
    ]);

    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')));
    expect(record.worldHash).toBe(hashSetWorld(f.file('sets/hangar/world')));
    expect(record.meridianVersion).toBe('0.3.0');
    expect(record.size).toEqual({ orientation: 'landscape', shortSide: 1080, width: 1920, height: 1080 });
    expect(record.quality).toEqual({ samples: 48, rays: 512 });
    expect(record.plates).toEqual([
      { id: 'door-wide', ref: 'sets/hangar/plates/door-wide.png', view: { target: 'door', yaw: 20 } },
      { id: 'deck-high', ref: 'sets/hangar/plates/deck-high.png', view: { target: 'deck', pitch: 35 } },
    ]);

    // The stage input: the set world beside the stage file, one held shot per plate.
    expect(meridian.input?.sets).toEqual({ hangar: 'sets/hangar/venue.yaml' });
    expect(meridian.input?.shots).toEqual([
      { target: 'door', yaw: 20, shot: 'door-wide', world: 'hangar', frames: 2, mode: 'hold', note: 'Hangar: door, wide' },
      { target: 'deck', pitch: 35, shot: 'deck-high', world: 'hangar', frames: 2, mode: 'hold', note: 'Hangar: deck, high' },
    ]);
    const frames = meridian.calls.filter((call) => call.args[0] === 'frame');
    expect(frames).toHaveLength(2);
    expect(frames[1]!.args).toEqual(expect.arrayContaining(['--frame', '2', '--profile', 'master', '--height', '1080', '--samples', '48', '--rays', '512']));
    expect(frames[0]!.args).not.toContain('--portrait');

    expect(worldPlatesLines(result)).toContain('✔ hangar: 2 plates (door-wide, deck-high) at 1920x1080');
    expect(existsSync(f.file('review/worlds/plates.html'))).toBe(true);
    expect(existsSync(join(f.root, '.cache', 'meridian', 'clip-world-plates'))).toBe(false);
  });

  it('ST-256: A plate without a plate view is left alone', async () => {
    const f = fixture({
      plates: [
        { id: 'door-wide', view: 'target: door' },
        { id: 'generated-wide', ref: 'sets/hangar/plates/generated-wide.png' },
      ],
    });
    put(f.file('sets/hangar/plates/generated-wide.png'), 'a generated image');
    const meridian = stand();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });

    expect(readFileSync(f.file('sets/hangar/plates/generated-wide.png'), 'utf8')).toBe('a generated image');
    const plates = (parseYaml(readFileSync(f.file('sets.yaml'), 'utf8')) as { sets: { plates: { id: string; ref?: string }[] }[] }).sets[0]!.plates;
    expect(plates.find((plate) => plate.id === 'generated-wide')?.ref).toBe('sets/hangar/plates/generated-wide.png');
    expect(plates.find((plate) => plate.id === 'door-wide')?.ref).toBe('sets/hangar/plates/door-wide.png');
    expect(meridian.input?.shots.map((shot) => shot.shot)).toEqual(['door-wide']);
    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')));
    expect(record.plates.map((plate) => plate.id)).toEqual(['door-wide']);
  });

  it('ST-256: Without Meridian the run is refused', async () => {
    const f = fixture({ installed: false });
    const before = readFileSync(f.file('sets.yaml'), 'utf8');
    const meridian = stand();
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));

    expect(reason).toContain('Meridian is not installed – run meridian install');
    expect(reason).toContain('hangar');
    expect(meridian.calls).toEqual([]);
    expect(existsSync(f.file('sets/hangar/plates'))).toBe(false);
    expect(existsSync(f.file('sets/hangar/world-plates.json'))).toBe(false);
    expect(readFileSync(f.file('sets.yaml'), 'utf8')).toBe(before);
  });

  it('ST-256: A plate view Meridian cannot solve is refused with its message', async () => {
    const f = fixture();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    const files = ['sets/hangar/plates/door-wide.png', 'sets/hangar/plates/deck-high.png', 'sets/hangar/world-plates.json', 'sets.yaml'];
    const earlier = files.map((file) => readFileSync(f.file(file)));
    // The user changes the world, so the plates would be rendered again; Meridian cannot solve the view.
    put(f.file('sets/hangar/world/venue.yaml'), 'version: 1\nenvironment: {sun: [1, 1, 0]}\n');

    const meridian = stand();
    meridian.stage = [3, { ok: false, world: 'hangar', check: 'cameras', message: 'door: hidden from every camera position' }];
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));

    expect(reason).toContain('hangar');
    expect(reason).toContain('door: hidden from every camera position');
    expect(files.map((file) => readFileSync(f.file(file)))).toEqual(earlier);
    expect(meridian.calls.some((call) => call.args[0] === 'frame')).toBe(false);
  });
});

describe('world plates, around the scenarios', () => {
  it('names the plate when Meridian names its shot', async () => {
    const f = fixture();
    const meridian = stand();
    meridian.stage = [3, { ok: false, world: 'hangar', message: 'door-wide: the target door is outside the set' }];
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));
    expect(reason).toContain('set hangar, plate door-wide: door-wide: the target door is outside the set');
  });

  it('refuses a frame Meridian cannot render and keeps what was there', async () => {
    const f = fixture();
    const meridian = stand();
    meridian.frame = [2, { ok: false, error: 'ValueError', message: 'a frame outside the world' }];
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));
    expect(reason).toContain('set hangar, plate door-wide: a frame outside the world');
    expect(existsSync(f.file('sets/hangar/plates'))).toBe(false);
    expect(readFileSync(f.file('sets.yaml'), 'utf8')).not.toContain('ref:');
  });

  it('refuses a missing venue file and an odd or small master short side, naming every set at once', async () => {
    const f = fixture();
    rmSync(f.file('sets/hangar/world/venue.yaml'));
    const meridian = stand();
    expect(await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }))).toContain(
      'set hangar: the venue file sets/hangar/world/venue.yaml does not exist',
    );
    for (const master of [[1920, 1081], [200, 100], [9000, 4400]] as [number, number][]) {
      const g = fixture({ master });
      const reason = await refused(renderWorldPlates(g.root, g.project, { ...quiet, run: stand().run }));
      expect(reason, master.join('x')).toContain("the master format's short side is");
    }
    expect(meridian.calls.some((call) => call.args[0] === 'stage')).toBe(false);
  });

  it('renders a 9:16 master in portrait', async () => {
    const f = fixture({ master: [1080, 1920] });
    const meridian = stand();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    expect(imageSize(f.file('sets/hangar/plates/door-wide.png'))).toEqual([1080, 1920]);
    const frame = meridian.calls.find((call) => call.args[0] === 'frame')!;
    expect(frame.args).toContain('--portrait');
    expect(frame.args).toEqual(expect.arrayContaining(['--height', '1080']));
  });

  it('records the credits of the references of a set world', async () => {
    const f = fixture();
    put(f.file('sets/hangar/world/references.yaml'), 'references: {}\n');
    const meridian = stand();
    meridian.references = {
      references: [
        { id: 'r0a1b2c', role: 'texture', title: 'Concrete', credit: 'A. Photographer, CC BY 4.0', rights: 'licensed' },
        { id: 'r3d4e5f', role: 'study', title: 'A photograph', credit: 'someone', rights: 'study' },
      ],
    };
    await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')));
    expect(record.credits).toEqual([{ id: 'r0a1b2c', role: 'texture', title: 'Concrete', credit: 'A. Photographer, CC BY 4.0', rights: 'licensed' }]);
    expect(creditsOf({ references: { r1: { role: 'mesh', credit: 'c' } } })).toEqual([{ id: 'r1', role: 'mesh', credit: 'c' }]);
  });

  it('leaves a set without a set world and a set world without a plate view alone', async () => {
    const f = fixture({ world: false, plates: [{ id: 'door-wide' }] });
    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    expect(result).toEqual({ kind: 'nothing' });
    expect(meridian.calls).toEqual([]);
    expect(worldPlatesLines(result)).toHaveLength(1);
  });

  it('hashes every file of the set world but .meridian/', () => {
    const f = fixture();
    const world = f.file('sets/hangar/world');
    const before = hashSetWorld(world);
    put(join(world, '.meridian', 'other.bin'), 'more cache');
    expect(hashSetWorld(world)).toBe(before);
    put(join(world, 'studio', 'prefabs', 'crates.yaml'), 'prefabs: {a: 1}\n');
    expect(hashSetWorld(world)).not.toBe(before);
  });

  it('refuses an episode, whose sets are the canon\'s', async () => {
    const f = fixture();
    put(f.file('project.yaml'), readFileSync(f.file('project.yaml'), 'utf8').replace('kind: music-video\n', '').replace('title: Clip', 'title: Clip\nkind: episode\nseries: show\nepisode: 1'));
    expect(await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run }))).toContain('series canon');
  });

  it('writes the refs by id when the set bible gains a set or reorders its plates while Meridian renders', async () => {
    const f = fixture();
    const meridian = stand();
    meridian.onStage = () => {
      const bible = parseYaml(readFileSync(f.file('sets.yaml'), 'utf8')) as { version: number; sets: { plates: unknown[] }[] };
      bible.sets[0]!.plates.reverse();
      bible.sets.unshift({ id: 'bridge', name: 'Bridge', description: 'A bridge.', prompt: 'bridge', plates: [{ id: 'door-wide', angle: 'x' }] } as never);
      writeFileSync(f.file('sets.yaml'), JSON.stringify(bible));
    };
    await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    const sets = (parseYaml(readFileSync(f.file('sets.yaml'), 'utf8')) as { sets: { id: string; plates: { id: string; ref?: string }[] }[] }).sets;
    expect(sets.map((set) => set.id)).toEqual(['bridge', 'hangar']);
    expect(sets[0]!.plates).toEqual([{ id: 'door-wide', angle: 'x' }]);
    expect(Object.fromEntries(sets[1]!.plates.map((plate) => [plate.id, plate.ref]))).toEqual({
      'door-wide': 'sets/hangar/plates/door-wide.png',
      'deck-high': 'sets/hangar/plates/deck-high.png',
    });
  });

  it('refuses and installs nothing when a set or plate is gone from the set bible or the file no longer checks', async () => {
    for (const edit of [
      (bible: { sets: { plates: { id: string }[] }[] }) => void bible.sets[0]!.plates.pop(),
      (bible: { sets: unknown[] }) => void (bible.sets.length = 0),
      (bible: { sets: { id: unknown }[] }) => void (bible.sets[0]!.id = 'Not A Valid Id'),
    ]) {
      const f = fixture();
      const meridian = stand();
      meridian.onStage = () => {
        const bible = parseYaml(readFileSync(f.file('sets.yaml'), 'utf8')) as never;
        edit(bible);
        writeFileSync(f.file('sets.yaml'), JSON.stringify(bible));
      };
      const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));
      expect(reason).toContain('sets.yaml changed while Meridian rendered');
      expect(reason).toContain('nothing was installed');
      expect(existsSync(f.file('sets/hangar/plates'))).toBe(false);
      expect(existsSync(f.file('sets/hangar/world-plates.json'))).toBe(false);
      expect(readFileSync(f.file('sets.yaml'), 'utf8')).not.toContain('sets/hangar/plates/');
    }
  });

  it('names the set of an answer that names no world by whole names: hallway is not hall', async () => {
    const hall = (id: string): string => `  - id: ${id}
    name: ${id}
    description: A place.
    prompt: ${id}
    world: sets/${id}/world/venue.yaml
    plates:
      - id: view-one
        angle: one
        view:
          target: door
`;
    const f = fixture({ extra: hall('hall') + hall('hallway') });
    for (const id of ['hall', 'hallway']) put(f.file(`sets/${id}/world/venue.yaml`), 'version: 1\n');
    const meridian = stand();
    meridian.stage = [2, { ok: false, error: 'ValueError', message: 'hallway: the floor is too small' }];
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }));
    expect(reason).toContain('set hallway: hallway: the floor is too small');
    expect(reason).not.toContain('set hall:');
  });
});

/** A series canon "orbit" with the set "bridge" (plate "helm" with a plate view) in a workspace that has Meridian. */
function canonFixture(master: [number, number] = [1080, 1920]): { root: string; canon: string; file: (path: string) => string } {
  const f = fixture();
  const canon = join(f.root, 'projects', 'orbit');
  put(
    join(canon, 'series.yaml'),
    `version: 1
slug: orbit
title: Orbit
formats:
  master:
    aspect: "${master[0] > master[1] ? '16:9' : '9:16'}"
    width: ${master[0]}
    height: ${master[1]}
    fps: 30
providers: {}
`,
  );
  put(
    join(canon, 'sets.yaml'),
    `version: 1
sets:
  - id: bridge
    name: Bridge
    description: The bridge of a ship.
    prompt: bridge
    world: sets/bridge/world/venue.yaml
    plates:
      - id: helm
        angle: the helm
        view:
          target: helm
`,
  );
  put(join(canon, 'sets', 'bridge', 'world', 'venue.yaml'), 'version: 1\n');
  return { root: f.root, canon, file: (path) => join(canon, path) };
}

describe('world plates --plan, --series, --set, and current plates (ST-257)', () => {
  it('ST-257: A plan renders nothing and writes the plan viewer', async () => {
    const f = fixture();
    const before = readFileSync(f.file('sets.yaml'), 'utf8');
    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { plan: true });

    expect(result).toEqual({ kind: 'planned', sets: [{ set: 'hangar', plates: ['door-wide', 'deck-high'] }], viewer: join('review', 'worlds', 'plates.html') });
    expect(readFileSync(f.file('review/worlds/plates.html'), 'utf8')).toBe('<html>plan</html>');
    expect(existsSync(f.file('sets/hangar/plates'))).toBe(false);
    expect(existsSync(f.file('sets/hangar/world-plates.json'))).toBe(false);
    expect(readFileSync(f.file('sets.yaml'), 'utf8')).toBe(before);
    expect(meridian.calls.some((call) => call.args[0] === 'frame')).toBe(false);
    expect(meridian.calls.filter((call) => call.args[0] === 'stage')).toHaveLength(1);
    expect(meridian.input?.shots.map((shot) => shot.shot)).toEqual(['door-wide', 'deck-high']);
    expect(worldPlatesLines(result)).toEqual(['✔ hangar: 2 plates planned (door-wide, deck-high), nothing rendered', 'Plan viewer: review/worlds/plates.html']);
    expect(existsSync(join(f.root, '.cache', 'meridian', 'clip-world-plates'))).toBe(false);
  });

  it('a plan solves every plate view, current plates included, and is refused with Meridian\'s message', async () => {
    const f = fixture();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    const meridian = stand();
    meridian.stage = [3, { ok: false, world: 'hangar', message: 'door-wide: hidden from every camera position' }];
    const reason = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { plan: true }));
    expect(reason).toContain('set hangar, plate door-wide: door-wide: hidden from every camera position');
    expect(meridian.calls.some((call) => call.args[0] === 'stage')).toBe(true);
  });

  it('ST-257: The plates of a canon are rendered into the canon', async () => {
    const c = canonFixture();
    const meridian = stand();
    const result = await renderCanonWorldPlates(c.root, c.canon, { ...quiet, run: meridian.run });

    expect(result.kind).toBe('rendered');
    // The size comes from the series' master format: 9:16 at its short side.
    expect(imageSize(c.file('sets/bridge/plates/helm.png'))).toEqual([1080, 1920]);
    expect(meridian.calls.find((call) => call.args[0] === 'frame')!.args).toContain('--portrait');
    const bible = parseYaml(readFileSync(c.file('sets.yaml'), 'utf8')) as { sets: { plates: { ref?: string }[] }[] };
    expect(bible.sets[0]!.plates[0]!.ref).toBe('sets/bridge/plates/helm.png');
    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(c.file('sets/bridge/world-plates.json'), 'utf8')));
    expect(record.size).toMatchObject({ orientation: 'portrait', shortSide: 1080 });
    expect(existsSync(c.file('review/worlds/plates.html'))).toBe(true);
    expect(SeriesSchema.parse(parseYaml(readFileSync(c.file('series.yaml'), 'utf8'))).slug).toBe('orbit');
  });

  it('ST-257: Current plates are not rendered again', async () => {
    const f = fixture();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    const images = ['door-wide', 'deck-high'].map((id) => readFileSync(f.file(`sets/hangar/plates/${id}.png`)));

    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    expect(meridian.calls).toEqual([]);
    expect(result).toEqual({ kind: 'current', plates: 2 });
    expect(worldPlatesLines(result)).toEqual(['world plates: 2 plates current']);
    expect(['door-wide', 'deck-high'].map((id) => readFileSync(f.file(`sets/hangar/plates/${id}.png`)))).toEqual(images);
  });

  it('ST-257: A changed plate view renders that plate only', async () => {
    const f = fixture();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    const wide = readFileSync(f.file('sets/hangar/plates/door-wide.png'));
    put(f.file('sets/hangar/plates/door-wide.png'), Buffer.concat([wide, Buffer.from('kept')]));
    put(f.file('sets.yaml'), readFileSync(f.file('sets.yaml'), 'utf8').replace('pitch: 35', 'pitch: 35\n          yaw: 90'));

    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { set: 'hangar' });

    // Every plate view is staged, so the plan viewer shows them all; only the changed one is rendered.
    expect(meridian.input?.shots.map((shot) => shot.shot)).toEqual(['door-wide', 'deck-high']);
    expect(meridian.input?.shots[1]).toMatchObject({ target: 'deck', pitch: 35, yaw: 90 });
    const frames = meridian.calls.filter((call) => call.args[0] === 'frame');
    expect(frames).toHaveLength(1);
    expect(framed(meridian)).toEqual(['deck-high']);
    expect(frames[0]!.args).toEqual(expect.arrayContaining(['--frame', '2']));
    // door-wide is the file of the first run, untouched.
    expect(readFileSync(f.file('sets/hangar/plates/door-wide.png')).subarray(-4).toString()).toBe('kept');
    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')));
    expect(record.plates).toEqual([
      { id: 'door-wide', ref: 'sets/hangar/plates/door-wide.png', view: { target: 'door', yaw: 20 } },
      { id: 'deck-high', ref: 'sets/hangar/plates/deck-high.png', view: { target: 'deck', pitch: 35, yaw: 90 } },
    ]);
    expect(worldPlatesLines(result)).toEqual([
      '✔ hangar: 1 plate (deck-high) at 1920x1080',
      'Plan viewer: review/worlds/plates.html',
      'world plates: 1 plate current',
    ]);
    // Both plates are current now.
    const again = stand();
    expect((await renderWorldPlates(f.root, f.project, { ...quiet, run: again.run })).kind).toBe('current');
    expect(again.calls).toEqual([]);
  });
});

/** The plates a run rendered: the image each `frame` call writes. */
function framed(meridian: { calls: { args: string[] }[] }): string[] {
  return meridian.calls
    .filter((call) => call.args[0] === 'frame')
    .map((call) => basename(call.args[call.args.indexOf('--out') + 1]!, '.png'));
}

describe('world plates, around the scenarios of ST-257', () => {
  it('renders every plate again when the set world, the master format, the quality or an image changed', async () => {
    const edits: [string, (f: Fixture) => void][] = [
      ['the set world', (f) => put(f.file('sets/hangar/world/venue.yaml'), 'version: 1\nenvironment: {sun: [1, 1, 0]}\n')],
      ['a file beside the venue file', (f) => put(f.file('sets/hangar/world/studio/prefabs/crates.yaml'), 'prefabs: {a: 1}\n')],
      ['the master format', (f) => put(f.file('project.yaml'), readFileSync(f.file('project.yaml'), 'utf8').replace('width: 1920', 'width: 1280').replace('height: 1080', 'height: 720'))],
      ['a missing image', (f) => rmSync(f.file('sets/hangar/plates/deck-high.png'))],
      ['the ref in the set bible', (f) => put(f.file('sets.yaml'), readFileSync(f.file('sets.yaml'), 'utf8').replace(/ {8}ref: sets\/hangar\/plates\/deck-high.png\n/, ''))],
    ];
    for (const [what, edit] of edits) {
      const f = fixture();
      await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
      edit(f);
      const meridian = stand();
      const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
      expect(result.kind, what).toBe('rendered');
      expect(meridian.input?.shots.map((shot) => shot.shot), what).toEqual(['door-wide', 'deck-high']);
      expect(framed(meridian), what).toEqual(what === 'a missing image' || what === 'the ref in the set bible' ? ['deck-high'] : ['door-wide', 'deck-high']);
    }
  });

  it('renders every plate again when world names another venue file of the same folder, and when a record names none', async () => {
    const f = fixture();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    put(f.file('sets/hangar/world/retry.yaml'), 'version: 1\n');
    put(f.file('sets.yaml'), readFileSync(f.file('sets.yaml'), 'utf8').replace('world: sets/hangar/world/venue.yaml', 'world: sets/hangar/world/retry.yaml'));
    // The folder holds a new file, so the hash changed too: render once to make the retry file current.
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    const record = WorldPlatesRecordSchema.parse(JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')));
    expect(record.world).toBe('sets/hangar/world/retry.yaml');

    // Switch back: the folder and the views are as they were, only the venue file the set names differs.
    put(f.file('sets.yaml'), readFileSync(f.file('sets.yaml'), 'utf8').replace('world: sets/hangar/world/retry.yaml', 'world: sets/hangar/world/venue.yaml'));
    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    expect(result.kind).toBe('rendered');
    expect(meridian.input?.sets).toEqual({ hangar: 'sets/hangar/venue.yaml' });
    expect(meridian.input?.shots.map((shot) => shot.shot)).toEqual(['door-wide', 'deck-high']);

    // A record of an earlier version names no venue file: it is never current.
    const earlier = JSON.parse(readFileSync(f.file('sets/hangar/world-plates.json'), 'utf8')) as Record<string, unknown>;
    delete earlier.world;
    put(f.file('sets/hangar/world-plates.json'), JSON.stringify(earlier));
    const again = stand();
    expect((await renderWorldPlates(f.root, f.project, { ...quiet, run: again.run })).kind).toBe('rendered');
  });

  it('does not touch the set world, Meridian\'s caches or other sets when --set names one set', async () => {
    const other = `  - id: bay
    name: Bay
    description: A bay.
    prompt: bay
    world: sets/bay/world/venue.yaml
    plates:
      - id: bay-wide
        angle: wide
        view:
          target: bay
`;
    const f = fixture({ extra: other });
    put(f.file('sets/bay/world/venue.yaml'), 'version: 1\n');
    const meridian = stand();
    await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { set: 'bay' });
    expect(meridian.input?.sets).toEqual({ bay: 'sets/bay/venue.yaml' });
    expect(existsSync(f.file('sets/bay/plates/bay-wide.png'))).toBe(true);
    expect(existsSync(f.file('sets/hangar/plates'))).toBe(false);
    expect(existsSync(f.file('sets/hangar/world-plates.json'))).toBe(false);
  });

  it('refuses a set the set bible does not have and a set without a set world, naming the ids that have one', async () => {
    const f = fixture({ extra: '  - id: dock\n    name: Dock\n    description: A dock.\n    prompt: dock\n    plates: []\n' });
    const meridian = stand();
    const unknown = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { set: 'attic' }));
    expect(unknown).toContain('set attic is not in the set bible');
    expect(unknown).toContain('sets with a set world: hangar');
    const without = await refused(renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run }, { set: 'dock' }));
    expect(without).toContain('set dock has no set world');
    expect(without).toContain('sets with a set world: hangar');
    const none = fixture({ world: false, plates: [{ id: 'door-wide' }] });
    expect(await refused(renderWorldPlates(none.root, none.project, { ...quiet, run: meridian.run }, { set: 'hangar' }))).toContain('no set has a set world');
    expect(meridian.calls).toEqual([]);
  });

  it('plans a canon, one set of it, and says so when a canon has nothing to plan', async () => {
    const c = canonFixture([1920, 1080]);
    const meridian = stand();
    const result = await renderCanonWorldPlates(c.root, c.canon, { ...quiet, run: meridian.run }, { plan: true, set: 'bridge' });
    expect(result.kind).toBe('planned');
    expect(existsSync(c.file('review/worlds/plates.html'))).toBe(true);
    expect(existsSync(c.file('sets/bridge/plates'))).toBe(false);

    rmSync(c.file('sets.yaml'));
    expect(await renderCanonWorldPlates(c.root, c.canon, { ...quiet, run: meridian.run })).toEqual({ kind: 'nothing' });
  });

  it('says one plate is current in the singular, and counts the sets that are current beside one that is rendered', async () => {
    expect(worldPlatesLines({ kind: 'current', plates: 1 })).toEqual(['world plates: 1 plate current']);
    const other = `  - id: bay
    name: Bay
    description: A bay.
    prompt: bay
    world: sets/bay/world/venue.yaml
    plates:
      - id: bay-wide
        angle: wide
        view:
          target: bay
`;
    const f = fixture({ extra: other });
    put(f.file('sets/bay/world/venue.yaml'), 'version: 1\n');
    await renderWorldPlates(f.root, f.project, { ...quiet, run: stand().run });
    put(f.file('sets/bay/world/venue.yaml'), 'version: 1\nenvironment: {sun: [0, 0, 1]}\n');
    const meridian = stand();
    const result = await renderWorldPlates(f.root, f.project, { ...quiet, run: meridian.run });
    // The current hangar is staged beside bay for the plan viewer, but only bay's plate is rendered.
    expect(meridian.input?.sets).toEqual({ hangar: 'sets/hangar/venue.yaml', bay: 'sets/bay/venue.yaml' });
    expect(framed(meridian)).toEqual(['bay-wide']);
    expect(worldPlatesLines(result)).toContain('world plates: 2 plates current');
  });
});
