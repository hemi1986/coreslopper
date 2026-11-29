import { z } from 'zod';
import { licenceNeedsCredit, licenceUnknown } from './release.js';

// Openverse (https://api.openverse.org/v1/): openly licensed images and audio
// the agent may search and fetch on its own (ST-089). Only licences that allow
// commercial use and changes are taken; the credit reaches the release.

/** The licences a search and a fetch accept: commercial use and changes allowed, never NC or ND. */
export const OPENVERSE_LICENCES = ['cc0', 'pdm', 'by', 'by-sa'] as const;

export const OPENVERSE_MEDIA_TYPES = ['image', 'audio'] as const;
export type OpenverseMediaType = (typeof OPENVERSE_MEDIA_TYPES)[number];

/** Whether an Openverse licence code (`by`, `by-nc`, …) is inside the fixed filter. */
export function openverseLicenceAllowed(code: string | undefined): boolean {
  return (OPENVERSE_LICENCES as readonly string[]).includes(code?.trim().toLowerCase() ?? '');
}

/** The licence as people write it: `CC BY 4.0`, `CC0 1.0`, `Public Domain Mark 1.0`, `CC BY-NC 2.0`. */
export function openverseLicenceName(code: string | undefined, version?: string | null): string {
  const id = code?.trim().toLowerCase() ?? '';
  if (!id) return 'unknown';
  const v = version?.trim() ? ` ${version.trim()}` : '';
  if (id === 'cc0') return `CC0${v}`;
  if (id === 'pdm') return `Public Domain Mark${v}`;
  return `CC ${id.toUpperCase()}${v}`;
}

/**
 * The provenance sidecar next to a fetched Openverse image,
 * `assets/openverse/<name>.source.yaml`: where it came from, under which
 * licence, and the credit text the release carries.
 */
export const OpenverseSourceSchema = z.object({
  version: z.literal(1).default(1),
  source: z.literal('openverse'),
  /** The Openverse id of the result. */
  id: z.string().min(1),
  type: z.enum(OPENVERSE_MEDIA_TYPES).default('image'),
  title: z.string().optional(),
  /** The page the file is published on; check its title before using the file. */
  landing_url: z.string().url(),
  file_url: z.string().url().optional(),
  creator: z.string().optional(),
  creator_url: z.string().url().optional(),
  /** The licence as people write it (`CC BY 4.0`). */
  licence: z.string().trim().min(1),
  licence_url: z.string().url().optional(),
  /** Openverse's attribution text; the release's credits carry it. */
  credit: z.string().min(1).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  /** When the file was fetched, ISO 8601. */
  retrieved: z.string().min(1),
});
export type OpenverseSource = z.infer<typeof OpenverseSourceSchema>;

/** The sidecar path of a media file: `<dir>/<name>.source.yaml` for `<dir>/<name>.<ext>`. */
export function openverseSidecarPath(file: string): string {
  const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  const dot = file.lastIndexOf('.');
  return `${dot > slash ? file.slice(0, dot) : file}.source.yaml`;
}

/**
 * The Openverse code of a licence name `openverseLicenceName` wrote (`CC BY 4.0` → `by`), or undefined for any
 * other name; the release check applies the fetch's filter to it again.
 */
export function openverseLicenceCodeOf(name: string | undefined): string | undefined {
  const text = name?.trim().toLowerCase().replace(/\s+/g, ' ') ?? '';
  const match = /^(cc0|public domain mark|cc ([a-z+-]+))(?: \d+(?:\.\d+)*)?$/.exec(text);
  if (!match) return undefined;
  if (match[1] === 'cc0') return 'cc0';
  if (match[1] === 'public domain mark') return 'pdm';
  return match[2];
}

/** An Openverse image a storyboard uses, as the release reads it; `licence` is undefined when the sidecar does not load. */
export interface UsedOpenverseImage {
  /** The path as the storyboard names it. */
  path: string;
  /** The sidecar's path, relative to the project. */
  sidecar: string;
  /** A file in `assets/openverse/` whose sidecar does not exist. */
  missing?: boolean;
  licence?: string;
  credit?: string;
}

/**
 * The TODO lines for the Openverse images a project uses: a sidecar that does
 * not load, an unknown licence, or a licence that asks for attribution without
 * its credit – the same flags as a library sound's (HS-261, HS-265); never an error.
 */
export function openverseImageTodos(images: UsedOpenverseImage[]): string[] {
  const todos: string[] = [];
  for (const image of images) {
    if (image.missing) todos.push(`image ${image.path}: ${image.sidecar} is missing, so its licence and credit are unknown (fetch the image again with openverse fetch)`);
    else if (image.licence === undefined) todos.push(`image ${image.path}: ${image.sidecar} does not load, so its licence is unknown (fix the sidecar or fetch the image again)`);
    else if (!openverseImageFailures([image]).length && !image.credit?.trim() && licenceNeedsCredit(image.licence)) {
      todos.push(`image ${image.path}: the licence "${image.licence}" asks for a credit that is missing (${image.sidecar} credit)`);
    }
  }
  return todos;
}

/**
 * The release failures of the Openverse images a project uses: a sidecar
 * licence the fetch's filter would refuse (NC, ND, unknown, anything but CC0,
 * Public Domain Mark, CC BY and CC BY-SA). The image must be replaced.
 */
export function openverseImageFailures(images: UsedOpenverseImage[]): string[] {
  const failures: string[] = [];
  for (const image of images) {
    if (image.licence === undefined) continue;
    if (licenceUnknown(image.licence) || !openverseLicenceAllowed(openverseLicenceCodeOf(image.licence))) {
      failures.push(`image ${image.path}: the licence "${image.licence}" (${image.sidecar}) is outside the Openverse filter (CC0, Public Domain Mark, CC BY, CC BY-SA); replace the image`);
    }
  }
  return failures;
}

/** Every media path a storyboard uses: a shot's or layer's `asset`, and a motion component's `motion.props.src`, in shot order. */
export function storyboardMediaPaths(storyboard: { shots: { asset?: string; layers?: { asset?: string }[]; motion?: { props?: Record<string, unknown> } }[] } | undefined): string[] {
  const paths: string[] = [];
  for (const shot of storyboard?.shots ?? []) {
    if (shot.asset) paths.push(shot.asset);
    for (const layer of shot.layers ?? []) if (layer.asset) paths.push(layer.asset);
    const src = shot.motion?.props?.src;
    if (typeof src === 'string' && src.trim()) paths.push(src);
  }
  return [...new Set(paths)];
}
