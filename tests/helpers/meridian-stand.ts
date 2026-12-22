// Meridian as a stand-in for the tests of `world render` (ST-260) and, for the feature check (ST-275), `world plates`:
// it answers the way F1, F4, F7, F10 and F11 of the research say and writes what they say. Its stage record holds per set a signature – the hash of the venue file it
// was staged from – and the world state, and `--match` and `--carry` work on them as F9 says (ST-262).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { parse as parseYaml, stringify } from 'yaml';
import type { ProcessResult, RunProcess } from '../../packages/cli/src/meridian.ts';

export function put(path: string, content: string | Buffer = ''): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** A black PNG of the given size. */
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
  header[8] = 8; // bit depth; colour type 0 is grey
  const rows = Buffer.alloc((width + 1) * height);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export interface Call {
  command: string;
  args: string[];
}

export interface StageRecord {
  version: number;
  shots: { shot: string; world: string }[];
  sets: Record<string, { signature: string; state_in: Record<string, unknown>; state_out: Record<string, unknown> }>;
}

export interface Stand {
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
  /** The stage record of `--match` as Meridian read it. */
  match?: StageRecord;
  /** Meridian's generator code, part of every set's signature (F9): another one makes the same set differ. */
  generator?: string;
  /** The production.yaml as `produce` read it. */
  production?: { portrait: boolean };
  /** What Meridian wrote on stderr while it ran. */
  progress: string[];
}

/** A new stand-in. */
export function meridianStand(): Stand {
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
      if (name === 'doctor') return answer(...(stub.doctor ?? [0, { ok: true, version: '0.6.0', gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6' }]));
      if (name === 'stage') {
        if (stub.stage) return answer(...stub.stage);
        const out = flag('--out');
        const input = parseYaml(readFileSync(rest[0]!, 'utf8')) as NonNullable<Stand['input']>;
        const takes = input.shots as { world: string; actions?: { object: string; pos?: unknown; rot?: unknown }[] }[];
        stub.input = input;
        stub.match = rest.includes('--match') ? (JSON.parse(readFileSync(flag('--match'), 'utf8')) as StageRecord) : undefined;
        const sets: StageRecord['sets'] = {};
        for (const [set, venue] of Object.entries(input.sets)) {
          const signature = createHash('sha256')
            .update(readFileSync(join(dirname(rest[0]!), venue)))
            .update(stub.generator ?? '')
            .digest('hex');
          const earlier = stub.match?.sets[set];
          if (earlier && earlier.signature !== signature) {
            return answer(2, { ok: false, error: 'ValueError', message: `${set}: physical set differs from --match. Check placement, assets, light and seed` });
          }
          const carried = rest.includes('--carry') ? (earlier?.state_out ?? {}) : {};
          const moved = takes
            .filter((shot) => shot.world === set)
            .flatMap((shot) => shot.actions ?? [])
            .map((action) => [action.object, { pos: action.pos ?? [0, 1, 0], rot: action.rot ?? [0, 0, 0] }]);
          sets[set] = { signature, state_in: carried, state_out: { ...carried, ...Object.fromEntries(moved) } };
        }
        // `local` is a shot's frame range in its set's clock (F8): `frame` renders a plate at its first one.
        const clocks = new Map<unknown, number>();
        const shots = input.shots.map((shot) => {
          const start = clocks.get(shot.world) ?? 0;
          const local = [start, start + Number(shot.frames)];
          clocks.set(shot.world, local[1]!);
          return { shot: shot.shot, world: shot.world, local };
        });
        put(join(out, 'stage.json'), JSON.stringify({ version: 1, shots, sets }));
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
      if (name === 'frame') {
        // F7: one still of a staged set, `--height` high and 16:9 wide, the other way round with `--portrait`.
        const short = Number(flag('--height'));
        const long = 2 * Math.round((short * 8) / 9);
        const size = rest.includes('--portrait') ? [short, long] : [long, short];
        const file = flag('--out');
        put(file, png(size[0]!, size[1]!));
        return answer(0, { ok: true, file, size, frame: Number(flag('--frame')) });
      }
      if (name === 'references') return answer(0, { ok: true, references: [] });
      return answer(2, { ok: false, error: 'ValueError', message: `unknown command ${String(name)}` });
    },
  };
  return stub;
}
