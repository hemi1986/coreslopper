import { afterEach, describe, expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { type ValidationError } from '../packages/core/src/index.ts';
import { loadUploadData } from '../packages/cli/src/upload-text.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fixture, uploadYaml } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

// ST-142: the upload data names a Short variant (ADR 0066, feature short-hooks).

type Short = ReturnType<typeof uploadYaml>['shorts'][number];

/** A fixture Short under another name, optionally a variant of `of`. */
function short(name: string, of?: string): Short & { variant_of?: string } {
  const base = uploadYaml().shorts[0]!;
  return { ...base, name, file: `renders/shorts/${name}-9x16.mp4`, thumbnail: `renders/shorts/${name}-thumb.jpg`, ...(of ? { variant_of: of } : {}) };
}

/** Writes the fixture's upload data with exactly these Shorts; returns its path. */
async function writeShorts(dir: string, shorts: Short[]): Promise<string> {
  const file = join(dir, 'review', 'upload.yaml');
  await writeFile(file, stringify({ ...uploadYaml(), shorts }));
  return file;
}

async function refusal(file: string): Promise<string[]> {
  const error = (await validateChangedFile(file).catch((caught: unknown) => caught)) as ValidationError;
  return error.details;
}

describe('the variant of a Short in the upload data', () => {
  it('ST-142: A variant of an earlier Short validates', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z1-works'), short('Z2-deploy'), short('Z3-friday'), short('Z4-works-b', 'Z1-works')]);

    await expect(validateChangedFile(file)).resolves.toBe('upload data');
    const data = await loadUploadData(dir);
    expect(data.shorts[3]).toMatchObject({ name: 'Z4-works-b', variant_of: 'Z1-works' });
    expect(data.shorts[0]!.variant_of).toBeUndefined();
  });

  it('ST-142: A variant of an unknown Short is refused', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z1-works'), short('Z2-deploy'), short('Z3-friday'), short('Z4-works-b', 'Z9-none')]);

    expect(await refusal(file)).toEqual(['shorts.3.variant_of: "Z9-none" is no other Short of this file']);
  });

  it('ST-142: A variant of a variant is refused', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z1-works'), short('Z2-deploy'), short('Z3-friday'), short('Z4-works-b', 'Z1-works'), short('Z5-works-c', 'Z4-works-b')]);

    expect(await refusal(file)).toEqual(['shorts.4.variant_of: "Z4-works-b" is itself a variant']);
  });

  it('ST-142: A variant listed before its original is refused', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z4-works-b', 'Z1-works'), short('Z1-works'), short('Z2-deploy'), short('Z3-friday')]);

    expect(await refusal(file)).toEqual(['shorts.0.variant_of: list "Z4-works-b" after "Z1-works"']);
  });

  it('a Short is no variant of itself, and a main video is no Short to vary', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z1-works', 'Z1-works'), short('Z2-deploy', 'main')]);

    expect(await refusal(file)).toEqual([
      'shorts.0.variant_of: "Z1-works" is no other Short of this file',
      'shorts.1.variant_of: "main" is no other Short of this file',
    ]);
  });

  it('refuses a variant name that breaks the Short name rule', async () => {
    const dir = await fixture();
    const file = await writeShorts(dir, [short('Z1-works'), short('Z2-works-b', ' Z1 works')]);

    expect(await refusal(file)).toEqual(['shorts.1.variant_of: name must be letters, digits, dashes, and underscores']);
  });
});
