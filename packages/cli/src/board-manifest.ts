import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, normalize } from 'node:path';
import { projectPaths } from '@coreslopper/core';

// What the board reads from a project's manifest (`assets/manifest.jsonl`): the lines a model can come from, and the
// generation that made a filed asset (ST-093). Read-only.

/** A line of the manifest; a line that does not parse is left out, and its fields are checked where they are read. */
export interface ManifestLine {
  operation?: unknown;
  cameraShot?: unknown;
  provider?: unknown;
  model?: unknown;
  seed?: unknown;
  references?: unknown;
  files?: unknown;
  status?: unknown;
}

export async function manifestLines(projectDir: string): Promise<ManifestLine[]> {
  const raw = await readFile(projectPaths(projectDir).manifest, 'utf8').catch(() => '');
  return raw.split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const value = JSON.parse(line) as unknown;
      return value && typeof value === 'object' && !Array.isArray(value) ? [value as ManifestLine] : [];
    } catch {
      return [];
    }
  });
}

/** The provider and model of a generation. */
export interface UsedModel {
  provider: string;
  /** The slug or workflow the manifest records. */
  model: string;
  /** The catalog model it belongs to, when config/models.yaml lists it (ADR 0062). */
  label?: string;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const absolute = (projectDir: string, path: string) => (isAbsolute(path) ? normalize(path) : join(projectDir, path));

/**
 * The hash of a file's content, kept per path, size and modification time: the board is a long-running server, and a
 * refresh then hashes only the files that changed.
 */
const hashes = new Map<string, string>();
async function contentHash(path: string, size: number, mtimeMs: number): Promise<string | undefined> {
  const key = `${path}\0${size}\0${mtimeMs}`;
  const known = hashes.get(key);
  if (known) return known;
  try {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    const digest = hash.digest('hex');
    if (hashes.size >= 10_000) hashes.clear();
    hashes.set(key, digest);
    return digest;
  } catch {
    return undefined;
  }
}

async function fingerprint(path: string): Promise<{ size: number; hash: () => Promise<string | undefined> } | undefined> {
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) return undefined;
  return { size: info.size, hash: () => contentHash(path, info.size, info.mtimeMs) };
}

const okLine = (line: ManifestLine): line is ManifestLine & { provider: string; model: string } =>
  line.status === 'ok' && typeof line.provider === 'string' && typeof line.model === 'string';

/**
 * The provider and model of the latest manifest line that made `assetPath` (relative to the project). The manifest
 * names a generation's own output files, not the asset it was filed at, so a line made the asset when one of its
 * files has the asset's content. A restore pass (`upscaleVideo`) is followed back to the generation of the clip it
 * restored, so the model is the one that made the clip. Undefined when the asset is missing or no line matches.
 */
export async function assetGeneration(projectDir: string, assetPath: string, lines: ManifestLine[]): Promise<UsedModel | undefined> {
  const asset = await fingerprint(absolute(projectDir, assetPath));
  if (!asset) return undefined;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]!;
    if (!okLine(line)) continue;
    if (!(await madeIt(projectDir, line, asset))) continue;
    if (line.operation !== 'upscaleVideo') return { provider: line.provider, model: line.model };
    return restoredFrom(projectDir, line, lines.slice(0, index));
  }
  return undefined;
}

async function madeIt(projectDir: string, line: ManifestLine, asset: NonNullable<Awaited<ReturnType<typeof fingerprint>>>): Promise<boolean> {
  for (const file of strings(line.files)) {
    const output = await fingerprint(absolute(projectDir, file));
    if (!output || output.size !== asset.size) continue;
    const [mine, theirs] = await Promise.all([asset.hash(), output.hash()]);
    if (mine !== undefined && mine === theirs) return true;
  }
  return false;
}

/** The generation whose output a restore pass took as its reference: the latest earlier line that names it among its files. */
function restoredFrom(projectDir: string, restore: ManifestLine, earlier: ManifestLine[]): UsedModel | undefined {
  const sources = new Set(strings(restore.references).map((ref) => absolute(projectDir, ref)));
  const made = earlier
    .filter(okLine)
    .filter((line) => line.operation !== 'upscaleVideo' && strings(line.files).some((file) => sources.has(absolute(projectDir, file))))
    .at(-1);
  return made ? { provider: made.provider, model: made.model } : undefined;
}
