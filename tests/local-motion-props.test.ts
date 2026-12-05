// A local component's props (ADR 0065): `motion.local` and the entry of a local overlay are checked by the schema of
// the local manifest only, while `motion.props` keeps the built-in kit's meaning.
import { rm } from 'node:fs/promises';
import { ValidationError } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

/** A workspace whose local motion manifest has the given entries; `z` is zod. */
async function workspace(entries: string): Promise<KitWorkspace> {
  const created = await localMotionWorkspace({ 'local/motion/manifest.ts': `import { z } from 'zod';\n${manifestSource(entries)}` });
  workspaces.push(created);
  return created;
}

const validate = (target: KitWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const PULSE_CARD = 'PulseCard: { props: z.object({ count: z.number() }) }';

describe('the props of a local motion component', () => {
  it("ST-109: A local component's props are checked by its schema", async () => {
    const target = await workspace(PULSE_CARD);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', local: { count: 'three' } } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Shot "shot-003" PulseCard motion.local.count: ');
  });
});
