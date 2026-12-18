/**
 * ST-224: the workspace artifacts hook checks `assets/blockouts/*.json` on edit with the same checks as `blockout`,
 * without rendering.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '@coreslopper/core';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { BLOCKOUT, blockoutWorkspace, type BlockoutWorkspace } from './helpers/blockout-project.ts';

const workspaces: BlockoutWorkspace[] = [];
const HOOK = resolve(
  existsSync('workspace/.claude/hooks/validate-artifacts.mjs')
    ? 'workspace/.claude/hooks/validate-artifacts.mjs'
    : '.claude/hooks/validate-artifacts.mjs',
);

async function workspace(options: Parameters<typeof blockoutWorkspace>[0] = {}): Promise<BlockoutWorkspace> {
  const created = await blockoutWorkspace(options);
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

function runHook(file: string) {
  return spawnSync(process.execPath, [HOOK], {
    cwd: process.cwd(),
    input: JSON.stringify({ tool_input: { file_path: file } }),
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('the blockout hook and validate-file', () => {
  it('validates a blockout file and reports its refusal without rendering', async () => {
    const target = await workspace();
    const valid = target.blockoutPath('shot-004');
    expect(await validateChangedFile(valid)).toBe('blockout');

    const invalid = await workspace({
      blockout: {
        ...BLOCKOUT,
        mannequins: BLOCKOUT.mannequins.map((mannequin) =>
          mannequin.character === 'mara' ? { ...mannequin, moves: [{ move: 'moonwalk', at: 0 }] } : mannequin,
        ),
      },
    });
    const error = (await validateChangedFile(invalid.blockoutPath('shot-004')).catch((caught: unknown) => caught)) as ValidationError;
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toContain('shot-004: unknown mannequin move moonwalk');
    expect(existsSync(join(invalid.projectDir, 'assets', 'blockouts', 'shot-004.preview.mp4'))).toBe(false);
  });

  it('the artifacts hook blocks a broken blockout and passes a valid one', async () => {
    const valid = await workspace();
    const ok = runHook(valid.blockoutPath('shot-004'));
    expect(ok.status, ok.stderr).toBe(0);

    const invalid = await workspace({
      blockout: {
        ...BLOCKOUT,
        mannequins: BLOCKOUT.mannequins.filter((mannequin) => mannequin.character === 'mara'),
      },
    });
    const blocked = runHook(invalid.blockoutPath('shot-004'));
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain('shot-004: the character teo is on screen but has no mannequin');
    expect(existsSync(join(invalid.projectDir, 'assets', 'blockouts', 'shot-004.preview.mp4'))).toBe(false);
    expect(await readFile(invalid.blockoutPath('shot-004'), 'utf8')).toContain('mara');

    // A render record beside the input is not a blockout input: the hook leaves it alone.
    const record = join(invalid.projectDir, 'assets', 'blockouts', 'shot-004.render.json');
    await writeFile(record, '{ not a blockout');
    expect(runHook(record).status).toBe(0);
  }, 120_000);

  it('ST-231: The artifacts hook names both broken rules on edit', async () => {
    const mara = BLOCKOUT.mannequins[0]!;
    const target = await workspace({
      blockout: { ...BLOCKOUT, seconds: 3, mannequins: [mara, { ...mara, facing: 90 }, BLOCKOUT.mannequins[1]!] },
    });

    const blocked = runHook(target.blockoutPath('shot-004'));

    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain('shot-004: seconds is 3 but the blockout lasts 3.0417 s (73 frames at 24 fps)');
    expect(blocked.stderr).toContain('shot-004: the character mara has 2 mannequins, a character on screen has exactly one');
  }, 120_000);
});
