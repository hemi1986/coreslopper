import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { InkLyricsSchema, readYamlFile, validateInkLyrics, type InkLyricsConfig, type LoadedProject, type ResolvedStoryboard, type Timing } from '@coreslopper/core';

/** The prod kit's running lyrics: a project file that, when present, makes the render draw InkLyrics. */
export const INK_LYRICS_FILE = 'ink-lyrics.yaml';

/**
 * The project's `ink-lyrics.yaml`, checked by its schema and against the timing and the storyboard (hidden lines,
 * shots named in `raise` and `shift`); undefined when the project has none.
 */
export async function readInkLyrics(
  project: Pick<LoadedProject, 'paths'>,
  timing: Timing,
  resolved: Pick<ResolvedStoryboard, 'shots'>,
): Promise<InkLyricsConfig | undefined> {
  const path = join(project.paths.root, INK_LYRICS_FILE);
  if (!existsSync(path)) return undefined;
  const config = await readYamlFile(path, InkLyricsSchema);
  validateInkLyrics(config, timing, resolved.shots.map((shot) => shot.id));
  return config;
}
