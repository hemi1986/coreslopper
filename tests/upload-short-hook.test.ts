import { afterEach, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { UploadDataSchema, type ValidationError } from '../packages/core/src/index.ts';
import { loadUploadData } from '../packages/cli/src/upload-text.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fixture, uploadYaml } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

// ST-129: the upload data names each Short's hook (ADR 0066).

const hook = {
  line: 'l1',
  frame0: 'A laptop burns on a desk, the title line in white capitals',
  why_stop: 'Fire and a sentence every developer has said',
};

async function write(dir: string, mutate: (upload: ReturnType<typeof uploadYaml>) => unknown): Promise<string> {
  const upload = uploadYaml();
  const file = join(dir, 'review', 'upload.yaml');
  await writeFile(file, stringify(mutate(upload) ?? upload));
  return file;
}

describe('the hook of a Short in the upload data', () => {
  it('ST-129: A Short entry with its hook validates', async () => {
    const dir = await fixture();
    const file = await write(dir, (upload) => {
      upload.shorts[0] = { ...upload.shorts[0]!, hook } as never;
    });

    await expect(validateChangedFile(file)).resolves.toBeDefined();
    expect((await loadUploadData(dir)).shorts[0]!.hook).toEqual(hook);
  });

  it('ST-129: A hook line that is not in the timing is refused', async () => {
    const dir = await fixture();
    const file = await write(dir, (upload) => {
      upload.shorts[0] = { ...upload.shorts[0]!, hook: { ...hook, line: 'l99' } } as never;
    });

    const error = (await validateChangedFile(file).catch((caught: unknown) => caught)) as ValidationError;
    expect(error.details).toEqual(['shorts.0.hook.line: "l99" is no line of the timing']);
  });

  it('ST-129: A hook without its frame-0 sentence is refused', async () => {
    const dir = await fixture();
    const file = await write(dir, (upload) => {
      upload.shorts[0] = { ...upload.shorts[0]!, hook: { ...hook, frame0: '   ' } } as never;
    });

    const error = (await validateChangedFile(file).catch((caught: unknown) => caught)) as ValidationError;
    expect(error.details.join('\n')).toMatch(/shorts\.0\.hook\.frame0/);
  });

  it('ST-129: Upload data without hooks still validates', async () => {
    const dir = await fixture();
    const file = join(dir, 'review', 'upload.yaml');
    expect(await readFile(file, 'utf8')).not.toContain('hook');

    await expect(validateChangedFile(file)).resolves.toBeDefined();
    const data = await loadUploadData(dir);
    expect(data.shorts).toHaveLength(3);
    expect(data.shorts_note).toBeUndefined();
  });

  it('bounds the optional texts and trims them', () => {
    const parse = (extra: object) => UploadDataSchema.safeParse({ ...uploadYaml(), ...extra });
    expect(parse({ shorts_note: 'x'.repeat(501) }).success).toBe(false);
    expect(parse({ shorts_note: '  ' }).success).toBe(false);
    const long = { ...uploadYaml().shorts[0]!, length_reason: 'y'.repeat(301) };
    expect(parse({ shorts: [long] }).success).toBe(false);
    const applied = { ...uploadYaml().shorts[0]!, hook: { ...hook, applies: 'z'.repeat(301) } };
    expect(parse({ shorts: [applied] }).success).toBe(false);
    const ok = parse({ shorts_note: ' no opener ', shorts: [{ ...uploadYaml().shorts[0]!, length_reason: ' a chorus ', hook: { ...hook, applies: ' x ' } }] });
    expect(ok.success && ok.data.shorts_note).toBe('no opener');
  });
});
