// The terminal recording and the Terminal shots the workspace's docs show (`remotion-motion`, "Terminal recordings")
// are examples that validate.
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { SHARED_PROP_KEYS, TerminalPropsSchema } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const payload = existsSync(join(process.cwd(), 'workspace', '.claude')) ? join(process.cwd(), 'workspace') : process.cwd();

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

/** The "Terminal recordings" section of the `remotion-motion` skill. */
async function section(): Promise<string> {
  const skill = await readFile(join(payload, '.claude', 'skills', 'remotion-motion', 'SKILL.md'), 'utf8');
  return skill.split('\n## Terminal recordings\n')[1]?.split('\n## ')[0] ?? '';
}

describe('the documented terminal recording', () => {
  it('names every own prop of a Terminal shot', async () => {
    const text = await section();

    const own = Object.keys(TerminalPropsSchema.shape).filter((prop) => !SHARED_PROP_KEYS.includes(prop));
    for (const prop of own) expect(text, prop).toContain(`| \`${prop}\``);
  });

  it('validates with the shots that play it', async () => {
    const [recording, motionShot, insetShot] = [...(await section()).matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!);
    const path = /^# projects\/<slug>\/(terminal\/\S+\.yaml)$/m.exec(recording!)![1]!;
    const target = await localMotionWorkspace({ [`projects/demo/${path}`]: recording! });
    workspaces.push(target);
    await editShots(target, { 'shot-004': parse(motionShot!), 'shot-006': parse(insetShot!) });

    const { resolved, terminalRecordings } = await inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

    expect(Object.keys(terminalRecordings)).toEqual([path]);
    expect(terminalRecordings[path]).toEqual(parse(recording!));
    expect(resolved.shots[3]!.motion?.component).toBe('Terminal');
    expect(resolved.shots[5]!.layers?.map((layer) => layer.component)).toContain('Terminal');
  });
});
