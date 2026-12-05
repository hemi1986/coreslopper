// What a render hands the components of a local motion kit (ADR 0065): their merged props, the project data files and
// the public paths of the files both name.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildVideoProps, renderInputsHash } from '../packages/cli/src/render.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

/** A workspace whose local motion manifest has the given entries (`z` is zod), with files in its project. */
async function workspace(entries: string, projectFiles: Record<string, string> = {}): Promise<KitWorkspace> {
  const files: Record<string, string> = { 'local/motion/manifest.ts': `import { z } from 'zod';\n${manifestSource(entries)}` };
  for (const [path, content] of Object.entries(projectFiles)) files[`projects/demo/${path}`] = content;
  const created = await localMotionWorkspace(files);
  workspaces.push(created);
  return created;
}

const propsOf = (target: KitWorkspace) =>
  inWorkspace(target, async () => (await buildVideoProps({ projectDir: target.projectDir })).props);

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const CARDS = `PulseCard: {
  staticProps: { colour: 'red', label: 'static' },
  assets: ['image', 'clips.*.src'],
  dataFiles: { board: { file: 'board.yaml', schema: z.object({ title: z.string(), crest: z.string() }), assets: ['crest'] } },
}, ScoreCard: { staticProps: { size: 2 }, assets: ['image'] }`;

const FILES = {
  'board.yaml': 'title: Final\ncrest: assets/local/crest.png\n',
  'assets/local/badge.png': 'png',
  'assets/local/crest.png': 'png',
};

const PUBLIC = (file: string) => `projects/demo/assets/local/${file}`;

describe('the local values of the video props', () => {
  it('merges the static props with motion.local and makes the files they name public', async () => {
    const target = await workspace(CARDS, FILES);
    const local = { label: 'shot', image: './assets/local/badge.png', clips: [{ src: 'assets/local/badge.png' }, { title: 'none' }] };
    await editShots(target, { 'shot-005': { motion: { component: 'PulseCard', local } } });

    const props = await propsOf(target);

    const served = {
      label: 'shot',
      image: PUBLIC('badge.png'),
      clips: [{ src: PUBLIC('badge.png') }, { title: 'none' }],
    };
    expect(props.localProps).toEqual({ 'shot-005': { PulseCard: { colour: 'red', ...served } } });
    expect(props.shots[4]!.motion?.local).toEqual(served);
    expect(props.localData).toEqual({ board: { title: 'Final', crest: PUBLIC('crest.png') } });
    expect(props.localFiles).toEqual([PUBLIC('badge.png'), PUBLIC('crest.png')]);
  });

  it('gives each local layer of a mixed shot its own static props over the shared motion.local', async () => {
    const target = await workspace(CARDS, FILES);
    const layers = [
      { type: 'motion', component: 'PulseCard', zIndex: 0 },
      { type: 'motion', component: 'Grid', zIndex: 1 },
      { type: 'motion', component: 'ScoreCard', zIndex: 2 },
    ];
    await editShots(target, {
      'shot-005': { source: 'mixed', layers, motion: { local: { image: 'assets/local/badge.png' } } },
    });

    const props = await propsOf(target);

    expect(props.localProps).toEqual({
      'shot-005': {
        PulseCard: { colour: 'red', label: 'static', image: PUBLIC('badge.png') },
        ScoreCard: { size: 2, image: PUBLIC('badge.png') },
      },
    });
  });

  it('gives each entry of a local overlay its static props and makes the files its props name public', async () => {
    const target = await workspace("ScoreBug: { overlay: true, staticProps: { colour: 'red', label: 'static' }, assets: ['logo'] }", FILES);
    const stamp = { component: 'InkStamp', props: { text: 'OK' } };
    const overlay = [{ component: 'ScoreBug', props: { label: 'shot', logo: 'assets/local/badge.png' } }, stamp, { component: 'ScoreBug' }];
    await editShots(target, { 'shot-005': { motion: { component: 'TitleCard', props: { overlay } } } });

    const props = await propsOf(target);

    expect(props.shots[4]!.motion?.props.overlay).toEqual([
      { component: 'ScoreBug', props: { colour: 'red', label: 'shot', logo: PUBLIC('badge.png') } },
      stamp,
      { component: 'ScoreBug', props: { colour: 'red', label: 'static' } },
    ]);
    expect(props.localFiles).toEqual([PUBLIC('badge.png')]);
  });

  it('adds nothing for a project that uses neither a local component nor a data file', async () => {
    const target = await workspace(CARDS);
    const plain = await localMotionWorkspace();
    workspaces.push(plain);

    const props = await propsOf(target);

    expect(Object.keys(props)).toEqual(Object.keys(await propsOf(plain)));
  });

  it('changes the inputs hash when a file a local component names is another one', async () => {
    const target = await workspace(CARDS, FILES);
    const hashWith = async (image: string) => {
      await editShots(target, { 'shot-005': { motion: { component: 'PulseCard', local: { image } } } });
      const props = await propsOf(target);
      return inWorkspace(target, () => renderInputsHash(props, target.root));
    };
    const other = join(target.projectDir, 'assets/local/other.png');
    await mkdir(dirname(other), { recursive: true });
    await writeFile(other, 'png');

    expect(await hashWith('assets/local/other.png')).not.toBe(await hashWith('assets/local/badge.png'));
  });
});
