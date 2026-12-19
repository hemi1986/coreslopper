// A workspace with the series "orbit" and its episodes for `world render` across episodes (ST-262): a copy of the demo
// series and its episode, renamed, whose canon holds the sets "hangar" and "bridge" with a set world each. An episode
// plays all of its scenes in one of the two and has one world shot there, "shot-001", and Meridian is installed.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { parse, stringify } from 'yaml';
import { meridianPythonPath } from '../../packages/core/src/index.ts';
import { localMotionWorkspace, type KitWorkspace } from './local-motion-workspace.ts';

export type CanonSet = 'hangar' | 'bridge';

export interface Episode {
  dir: string;
  file: (path: string) => string;
  /** Writes `assets/worlds/shot-001.yaml`. */
  direction: (content: Record<string, unknown>) => Promise<void>;
}

export interface SeriesWorkspace extends KitWorkspace {
  /** A file of the series canon. */
  canon: (path: string) => string;
  /** Creates episode `number` as `projects/orbit-e0<number>`, playing in `set`. */
  episode: (number: number, set: CanonSet) => Promise<Episode>;
}

const DEMO_MEDIA = new Set(['assets', 'audio', 'renders', 'review']);

/** Copies a demo project without its media and derived files. */
async function copyDemo(name: string, target: string): Promise<void> {
  const demo = join(process.cwd(), 'projects', name);
  await cp(demo, target, {
    recursive: true,
    filter: (source) => !DEMO_MEDIA.has(relative(demo, source).split(sep)[0]!) && !basename(source).startsWith('timing.effective.json'),
  });
}

async function editYaml(path: string, change: (data: Record<string, any>) => void): Promise<void> {
  const data = parse(await readFile(path, 'utf8')) as Record<string, any>;
  change(data);
  await writeFile(path, stringify(data));
}

async function editJson(path: string, change: (data: Record<string, any>) => void): Promise<void> {
  const data = JSON.parse(await readFile(path, 'utf8')) as Record<string, any>;
  change(data);
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
}

export async function worldSeriesWorkspace(): Promise<SeriesWorkspace> {
  const base = await localMotionWorkspace();
  const root = base.root;
  const series = join(root, 'projects', 'orbit');
  const canon = (path: string) => join(series, path);

  await copyDemo('demo-series', series);
  await editYaml(canon('series.yaml'), (data) => Object.assign(data, { slug: 'orbit', title: 'Orbit' }));
  await editJson(canon('state.json'), (data) => Object.assign(data, { series: 'orbit' }));
  await editYaml(canon('sets.yaml'), (data) => {
    for (const id of ['hangar', 'bridge']) {
      data.sets.push({ id, name: id, description: `The ${id}.`, prompt: `${id}.`, refs: [], world: `sets/${id}/world/venue.yaml` });
    }
  });
  for (const id of ['hangar', 'bridge']) {
    await mkdir(canon(`sets/${id}/world`), { recursive: true });
    await writeFile(canon(`sets/${id}/world/venue.yaml`), `version: 1\nenvironment: {sun: [0, 1, 0]}\nname: ${id}\n`);
  }

  await mkdir(join(root, '.tools', 'meridian'), { recursive: true });
  await writeFile(join(root, '.tools', 'meridian', 'studio.py'), '');
  const python = join(root, '.tools', 'meridian', ...meridianPythonPath('linux').split('/'));
  await mkdir(join(python, '..'), { recursive: true });
  await writeFile(python, '');

  const episode = async (number: number, set: CanonSet): Promise<Episode> => {
    const slug = `orbit-e0${number}`;
    const dir = join(root, 'projects', slug);
    const file = (path: string) => join(dir, path);
    await copyDemo('demo-episode', dir);
    await editYaml(file('project.yaml'), (data) => Object.assign(data, { slug, series: 'orbit', episode: number, demo: false }));
    await editJson(file('state.json'), (data) => Object.assign(data, { project: slug }));
    await editYaml(file('script.yaml'), (data) => {
      for (const scene of data.scenes) scene.set = set;
    });
    await editYaml(file('storyboard.yaml'), (data) => {
      for (const shot of data.shots) {
        if (shot.refs?.sets) shot.refs.sets = [set];
      }
      const first = data.shots[0];
      data.shots[0] = {
        id: first.id,
        section: first.section,
        start: first.start,
        end: first.end,
        source: 'world',
        description: `The ${set} in episode ${number}.`,
        refs: { style: [], characters: [], sets: [set] },
      };
    });
    await mkdir(file('assets/worlds'), { recursive: true });
    const direction = (content: Record<string, unknown>) => writeFile(file('assets/worlds/shot-001.yaml'), stringify(content));
    await direction({ target: 'door', note: `The ${set}.` });
    return { dir, file, direction };
  };

  return { ...base, canon, episode };
}
