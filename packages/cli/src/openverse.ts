import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { stringify } from 'yaml';
import {
  LOTTIE_SRC,
  OPENVERSE_MEDIA_TYPES,
  OpenverseSourceSchema,
  ValidationError,
  openverseLicenceAllowed,
  openverseLicenceName,
  openverseSidecarPath,
  readYamlFile,
  storyboardMediaPaths,
  writeTextAtomic,
  type LibrarySound,
  type LoadedProject,
  type OpenverseMediaType,
  type OpenverseSource,
  type UsedOpenverseImage,
} from '@coreslopper/core';
import { OpenverseClient, type OpenverseAspect, type OpenverseResult } from '@coreslopper/providers';
import { addLibrarySound, soundDir } from './sound-library.js';

// `openverse search` and `openverse fetch` (ST-089): openly licensed images and
// sounds from Openverse, only under a licence that allows commercial use and
// changes. An image lands in `assets/openverse/` with its provenance sidecar; a
// sound goes into the sound library through `sound add`.

const NAME = /^[a-z0-9][a-z0-9_-]*$/;
/** The image formats a fetch takes: the ones the renderer and the image tools read. */
const IMAGE_TYPES: Record<string, string> = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp' };
const ASPECTS: OpenverseAspect[] = ['wide', 'tall', 'square'];

export const openverseDir = (projectRoot: string) => join(projectRoot, 'assets', 'openverse');

export function parseMediaType(value: unknown): OpenverseMediaType {
  if (typeof value === 'string' && (OPENVERSE_MEDIA_TYPES as readonly string[]).includes(value)) return value as OpenverseMediaType;
  throw new ValidationError(`--type must be image or audio; got ${String(value)}`);
}

/** One search result as `openverse search` prints it, one JSON line each. */
export interface OpenverseLine {
  id: string;
  type: OpenverseMediaType;
  title?: string;
  creator?: string;
  licence: string;
  licence_code: string;
  licence_version?: string;
  licence_url?: string;
  landing_url?: string;
  url?: string;
  width?: number;
  height?: number;
  /** Audio: seconds. */
  duration?: number;
  attribution?: string;
}

const opt = <T>(value: T | null | undefined): T | undefined => (value === null || value === undefined || value === '' ? undefined : value);

/** Openverse's attribution text as a credit: without `<` and `>`, which the platforms refuse in a description. */
export function creditOf(attribution: string | null | undefined): string | undefined {
  const credit = attribution?.replace(/[<>]/g, '').trim();
  return credit || undefined;
}

export function openverseLine(result: OpenverseResult, type: OpenverseMediaType): OpenverseLine {
  const line: OpenverseLine = {
    id: result.id,
    type,
    title: opt(result.title),
    creator: opt(result.creator),
    licence: openverseLicenceName(result.license ?? undefined, result.license_version),
    licence_code: result.license ?? '',
    licence_version: opt(result.license_version),
    licence_url: opt(result.license_url),
    landing_url: opt(result.foreign_landing_url),
    url: opt(result.url),
    ...(type === 'image' ? { width: opt(result.width), height: opt(result.height) } : { duration: typeof result.duration === 'number' ? Math.round(result.duration) / 1000 : undefined }),
    attribution: opt(result.attribution),
  };
  return Object.fromEntries(Object.entries(line).filter(([, value]) => value !== undefined)) as unknown as OpenverseLine;
}

export interface OpenverseSearchOptions {
  type: unknown;
  limit?: unknown;
  aspect?: unknown;
}

/** CMD `openverse search`: the results under the fixed licence filter; a result outside it is dropped all the same. */
export async function openverseSearch(query: string, options: OpenverseSearchOptions, client = new OpenverseClient()): Promise<OpenverseLine[]> {
  if (!query?.trim()) throw new ValidationError('openverse search needs a query');
  const type = parseMediaType(options.type);
  let limit: number | undefined;
  if (options.limit !== undefined && options.limit !== '') {
    limit = Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1) throw new ValidationError(`--limit must be a whole number, 1 or more; got ${String(options.limit)}`);
  }
  let aspect: OpenverseAspect | undefined;
  if (options.aspect !== undefined && options.aspect !== '') {
    if (type !== 'image') throw new ValidationError('--aspect applies to images only');
    if (!ASPECTS.includes(options.aspect as OpenverseAspect)) throw new ValidationError(`--aspect must be wide, tall, or square; got ${String(options.aspect)}`);
    aspect = options.aspect as OpenverseAspect;
  }
  const results = await client.search(query.trim(), type, { limit, aspect });
  return results.filter((result) => openverseLicenceAllowed(result.license ?? undefined)).map((result) => openverseLine(result, type));
}

export interface OpenverseFetchOptions {
  type: unknown;
  as: unknown;
  /** Audio: what the sound is typically used for (the library's `use_when`). */
  useWhen?: unknown;
  /** Audio: the library sound's title (default: the Openverse title). */
  title?: unknown;
}

export type OpenverseFetched =
  | { type: 'image'; file: string; sidecar: string; source: OpenverseSource }
  | { type: 'audio'; sound: LibrarySound };

function checkName(value: unknown): string {
  if (typeof value !== 'string' || !NAME.test(value) || value.length > 80) {
    throw new ValidationError(`--as must be a lower-case name of letters, digits, - and _ (up to 80); got ${String(value)}`);
  }
  return value;
}

function imageExtension(result: OpenverseResult): string {
  const fromType = IMAGE_TYPES[(result.filetype ?? '').toLowerCase()];
  if (fromType) return fromType;
  const fromUrl = IMAGE_TYPES[extname(new URL(result.url!).pathname).slice(1).toLowerCase()];
  if (fromUrl) return fromUrl;
  throw new ValidationError(`Openverse image ${result.id}: its file type "${result.filetype ?? extname(result.url ?? '')}" is not an image format the workflow reads (JPEG, PNG, WebP)`);
}

function refuseLicence(result: OpenverseResult, type: OpenverseMediaType): void {
  if (openverseLicenceAllowed(result.license ?? undefined)) return;
  throw new ValidationError(
    `Openverse ${type} ${result.id} has the licence ${openverseLicenceName(result.license ?? undefined, result.license_version)}; only CC0, Public Domain Mark, CC BY, and CC BY-SA are taken (commercial use and changes allowed).`,
  );
}

/** The project's `assets/openverse/` already holds `<name>` under any extension, or its sidecar. */
async function nameTaken(dir: string, name: string): Promise<string | undefined> {
  if (!existsSync(dir)) return undefined;
  return (await readdir(dir)).find((entry) => entry === `${name}.source.yaml` || (entry.startsWith(`${name}.`) && !entry.slice(name.length + 1).includes('.')));
}

/**
 * CMD `openverse fetch`: one result by id. An image goes to
 * `assets/openverse/<name>.<ext>` with `<name>.source.yaml`; a sound goes into
 * the sound library under the id `<name>`, with its licence, source and
 * credit. A licence outside the filter and a name that exists are refused
 * before anything is downloaded.
 */
export async function openverseFetch(
  projectDir: string,
  id: string,
  options: OpenverseFetchOptions,
  deps: { client?: OpenverseClient; root: string; now?: Date; /** Writes the sidecar; a test double makes it fail. */ writeText?: (path: string, content: string) => Promise<void> },
): Promise<OpenverseFetched> {
  const client = deps.client ?? new OpenverseClient();
  const now = deps.now ?? new Date();
  const type = parseMediaType(options.type);
  const name = checkName(options.as);
  if (!existsSync(join(projectDir, 'project.yaml'))) throw new ValidationError(`not a project: ${projectDir} has no project.yaml`);

  if (type === 'image') {
    const dir = openverseDir(projectDir);
    const taken = await nameTaken(dir, name);
    if (taken) throw new ValidationError(`the name "${name}" is taken: ${relative(projectDir, join(dir, taken))} exists; choose another with --as`);
    const result = await client.get(id, 'image');
    refuseLicence(result, 'image');
    if (!result.url || !result.foreign_landing_url) throw new ValidationError(`Openverse image ${id} has no file or landing page URL`);
    const extension = imageExtension(result);
    const bytes = await client.download(result.url, 'image');
    const source = OpenverseSourceSchema.parse({
      version: 1,
      source: 'openverse',
      id: result.id,
      type: 'image',
      ...(opt(result.title) ? { title: result.title } : {}),
      landing_url: result.foreign_landing_url,
      file_url: result.url,
      ...(opt(result.creator) ? { creator: result.creator } : {}),
      ...(opt(result.creator_url) ? { creator_url: result.creator_url } : {}),
      licence: openverseLicenceName(result.license ?? undefined, result.license_version),
      ...(opt(result.license_url) ? { licence_url: result.license_url } : {}),
      ...(creditOf(result.attribution) ? { credit: creditOf(result.attribution) } : {}),
      ...(opt(result.width) ? { width: result.width } : {}),
      ...(opt(result.height) ? { height: result.height } : {}),
      retrieved: now.toISOString(),
    });
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${name}.${extension}`);
    const sidecar = openverseSidecarPath(file);
    // The file lands under its name only after its sidecar is written: a failure leaves neither.
    const incoming = join(dir, `.${name}.${randomUUID()}.incoming`);
    await writeFile(incoming, bytes, { flag: 'wx' });
    try {
      await (deps.writeText ?? writeTextAtomic)(sidecar, `# Provenance of ${name}.${extension}, fetched from Openverse (openverse fetch). The release credits it when the storyboard uses the file.\n${stringify(source)}`);
      try {
        await rename(incoming, file);
      } catch (error) {
        await rm(sidecar, { force: true });
        throw error;
      }
    } finally {
      await rm(incoming, { force: true });
    }
    return { type: 'image', file, sidecar, source };
  }

  if (existsSync(soundDir(deps.root, name))) throw new ValidationError(`the id "${name}" is taken in the sound library; choose another with --as`);
  if (typeof options.useWhen !== 'string' || !options.useWhen.trim()) throw new ValidationError('openverse fetch --type audio needs --use-when: what the sound is typically used for');
  const result = await client.get(id, 'audio');
  refuseLicence(result, 'audio');
  if (!result.url || !result.foreign_landing_url) throw new ValidationError(`Openverse audio ${id} has no file or landing page URL`);
  const bytes = await client.download(result.url, 'audio');
  const temp = await mkdtemp(join(tmpdir(), 'coreslopper-openverse-'));
  try {
    const extension = (result.filetype ?? extname(new URL(result.url).pathname).slice(1) ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'audio';
    const download = join(temp, `${name}.${extension}`);
    await writeFile(download, bytes);
    const sound = await addLibrarySound(
      deps.root,
      {
        file: download,
        id: name,
        title: opt(typeof options.title === 'string' ? options.title : undefined) ?? opt(result.title) ?? name,
        useWhen: options.useWhen,
        source: result.foreign_landing_url,
        licence: openverseLicenceName(result.license ?? undefined, result.license_version),
        credit: creditOf(result.attribution),
      },
      now,
    );
    return { type: 'audio', sound };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/**
 * The Openverse images a project's storyboard uses (a shot's or layer's
 * `asset`, a motion component's `motion.props.src`): every used file with an
 * Openverse sidecar. A look reference is not in the storyboard, so it is never here.
 */
export async function usedOpenverseImages(project: Pick<LoadedProject, 'storyboard' | 'paths'>): Promise<UsedOpenverseImage[]> {
  const images: UsedOpenverseImage[] = [];
  for (const path of storyboardMediaPaths(project.storyboard)) {
    // A Lottie file's sidecar has its own schema; the release reads it as an animation (ST-090).
    if (LOTTIE_SRC.test(path)) continue;
    const absolute = isAbsolute(path) ? path : resolve(project.paths.root, path);
    const sidecar = openverseSidecarPath(absolute);
    const shown = relative(project.paths.root, sidecar).split('\\').join('/');
    if (!existsSync(sidecar)) {
      // A file in assets/openverse/ came from Openverse: without its sidecar, its licence and credit are unknown.
      const inside = relative(openverseDir(project.paths.root), absolute);
      if (inside && !inside.startsWith('..') && !isAbsolute(inside)) images.push({ path, sidecar: shown, missing: true });
      continue;
    }
    const source = await readYamlFile(sidecar, OpenverseSourceSchema).catch(() => undefined);
    images.push(source ? { path, sidecar: shown, licence: source.licence, ...(source.credit ? { credit: source.credit } : {}) } : { path, sidecar: shown });
  }
  return images;
}

/** The credit texts of the Openverse images the storyboard uses, once each. */
export async function usedImageCredits(project: Pick<LoadedProject, 'storyboard' | 'paths'>): Promise<string[]> {
  const credits = (await usedOpenverseImages(project)).map((image) => image.credit?.trim()).filter((credit): credit is string => Boolean(credit));
  return [...new Set(credits)];
}

/** Whether a file is an Openverse sidecar: `assets/openverse/<name>.source.yaml`. */
export function isOpenverseSidecar(file: string): boolean {
  const path = resolve(file).split('\\').join('/');
  return /\/assets\/openverse\/[^/]+\.source\.yaml$/.test(path);
}
