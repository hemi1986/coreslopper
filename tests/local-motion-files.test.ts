// The project files of a local motion kit (ADR 0065): the data files its manifest declares, and the files its
// components name in their props. Validation reads and checks them, so that a broken one never reaches a render.
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
