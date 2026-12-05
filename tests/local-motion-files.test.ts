// The project files of a local motion kit (ADR 0065): the data files its manifest declares, and the files its
// components name in their props. Validation reads and checks them, so that a broken one never reaches a render.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ValidationError } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

/** A workspace whose local motion manifest has the given entries; `z` is zod. `projectFiles` are written into the project. */
async function workspace(entries: string, projectFiles: Record<string, string> = {}): Promise<KitWorkspace> {
  const files: Record<string, string> = { 'local/motion/manifest.ts': `import { z } from 'zod';\n${manifestSource(entries)}` };
  for (const [path, content] of Object.entries(projectFiles)) files[`projects/demo/${path}`] = content;
  const created = await localMotionWorkspace(files);
  workspaces.push(created);
  return created;
}

const validate = (target: KitWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const SCOREBOARD_CARD = `PulseCard: { dataFiles: { scoreboard: {
  file: 'scoreboard.yaml',
  schema: z.object({ teams: z.array(z.object({ name: z.string(), score: z.number() })) }),
} } }`;

describe('the data files of a local motion kit', () => {
  it('ST-110: A project data file that does not fit its schema is refused', async () => {
    const target = await workspace(SCOREBOARD_CARD, { 'scoreboard.yaml': 'teams:\n  - { name: Reds, score: ten }\n' });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('scoreboard.yaml teams.0.score: ');
  });

  it('ST-110: A project without the data file validates', async () => {
    const target = await workspace(SCOREBOARD_CARD);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard' } } });

    const { resolved, localData } = await validate(target);

    expect(resolved.shots[2]!.motion?.component).toBe('PulseCard');
    expect(localData).toEqual({});
  });

  it('returns the parsed data file by its key', async () => {
    const target = await workspace(SCOREBOARD_CARD, { 'scoreboard.yaml': 'teams:\n  - { name: Reds, score: 3 }\n' });

    await expect(validate(target)).resolves.toMatchObject({ localData: { scoreboard: { teams: [{ name: 'Reds', score: 3 }] } } });
  });
});

describe('the project files a local component names', () => {
  it('ST-110: A missing project file of a local component is refused', async () => {
    const target = await workspace("PulseCard: { props: z.object({ image: z.string() }), assets: ['image'] }");
    await editShots(target, { 'shot-005': { motion: { component: 'PulseCard', local: { image: 'assets/local/missing.png' } } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Shot "shot-005" PulseCard motion.local.image: assets/local/missing.png does not exist.');
  });
});

const CLIP_CARD = "PulseCard: { assets: ['image', 'clips.*.src'] }";

/** The demo project with shot-005 as a PulseCard with the given motion.local, and an image at assets/local/badge.png. */
async function clipCard(local: Record<string, unknown>): Promise<KitWorkspace> {
  const target = await workspace(CLIP_CARD, { 'assets/local/badge.png': 'png' });
  await editShots(target, { 'shot-005': { motion: { component: 'PulseCard', local } } });
  return target;
}

describe('asset paths', () => {
  it('accepts files that exist, and paths the props do not have', async () => {
    const local = { clips: [{ src: 'assets/local/badge.png' }, { label: 'no clip' }] };

    await expect(validate(await clipCard(local))).resolves.toMatchObject({ motion: { local: ['PulseCard'] } });
  });

  it('names the item of a list that points at a missing file', async () => {
    const target = await clipCard({ clips: [{ src: 'assets/local/badge.png' }, { src: 'assets/local/gone.mp4' }] });

    await expect(validate(target)).rejects.toThrow('Shot "shot-005" PulseCard motion.local.clips.1.src: assets/local/gone.mp4 does not exist.');
  });

  it.each([
    ['a path out of the project folder', '../../config/models.yaml', 'is not a path inside the project folder'],
    ['an absolute path', '/etc/hostname', 'is not a path inside the project folder'],
    ['a folder', 'assets/local', 'does not exist'],
    ['the project folder itself', '.', 'does not exist'],
    ['a name with a null byte', 'assets/\u0000.png', 'does not exist'],
    ['a number', 5, 'must name a project file'],
    ['null', null, 'must name a project file'],
    ['an empty text', '', 'must name a project file'],
  ])('refuses %s, naming the shot and the field', async (_case, image, message) => {
    const refused = validate(await clipCard({ image }));

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Shot "shot-005" PulseCard motion.local.image: ');
    await expect(refused).rejects.toThrow(message);
  });

  it('checks the files in the props of a local overlay', async () => {
    const target = await workspace("ScoreBug: { overlay: true, assets: ['logo'] }");
    const overlay = [{ component: 'ScoreBug', props: { logo: 'assets/local/gone.png' } }];
    await editShots(target, { 'shot-005': { motion: { component: 'TitleCard', props: { overlay } } } });

    await expect(validate(target)).rejects.toThrow(
      'Shot "shot-005" ScoreBug motion.props.overlay.0.props.logo: assets/local/gone.png does not exist.',
    );
  });

  it('checks the files a data file names, in its parsed value', async () => {
    const entries = `PulseCard: { dataFiles: { board: {
      file: 'scoreboard.yaml',
      schema: z.object({ teams: z.array(z.object({ logo: z.string() })), crest: z.string().default('assets/local/crest.png') }),
      assets: ['teams.*.logo', 'crest'],
    } } }`;
    const yaml = 'teams:\n  - { logo: assets/local/reds.png }\n';
    const target = await workspace(entries, { 'scoreboard.yaml': yaml });

    await expect(validate(target)).rejects.toThrow('scoreboard.yaml teams.0.logo: assets/local/reds.png does not exist.');

    const logo = join(target.projectDir, 'assets/local/reds.png');
    await mkdir(dirname(logo), { recursive: true });
    await writeFile(logo, 'png');
    await expect(validate(target)).rejects.toThrow('scoreboard.yaml crest: assets/local/crest.png does not exist.');

    await writeFile(join(target.projectDir, 'assets/local/crest.png'), 'png');
    await expect(validate(target)).resolves.toMatchObject({ localData: { board: { crest: 'assets/local/crest.png' } } });
  });
});
