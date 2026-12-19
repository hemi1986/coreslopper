/**
 * Which files the board serves (CMD-OpenBoardFile, ADR 0030): one rule for the board's file route and for the
 * surface validator, which accepts only media the board can show.
 */
import { WORLD_PLATES_VIEWER } from './set-world.js';
import { WORLD_PLAN_VIEWER } from './world-render.js';

/** What the board serves from a project, relative to the project: its media folders and its documents. */
const PROJECT_FILES = /^(renders|review|assets|characters|sets|props)\/|^(brief\.md|treatment\.md|storyboard\.md|timing\.report\.md|lyrics\.txt|script\.yaml)$/;
/** Of `assets/blockouts/` the board serves only a shot's rendered preview and depth videos (ST-228). */
const BLOCKOUT_VIDEO = /^assets\/blockouts\/shot-[0-9]{3}\.(?:preview|depth)\.mp4$/;
/** What the board serves from a series canon. */
const SERIES_FILES = /^(characters|sets|props|assets|review)\/|^(bible\.md)$/;

/**
 * The plan viewer of `name`, relative to a project's or a series canon's folder: the plates' (`plates.html`) or the
 * shots' (`shots.html`), and undefined for any other name. These two are all the board serves with scripts (HS-309).
 */
export function boardPlanViewer(name: string): string | undefined {
  return [WORLD_PLATES_VIEWER, WORLD_PLAN_VIEWER].find((viewer) => viewer === `review/worlds/${name}`);
}

/** Whose folder a served file lies in. */
export type BoardFileOwner = 'project' | 'series';

/**
 * Whether the board serves `path`, relative to a project's or a series canon's folder: only the whitelisted folders
 * and documents, never `project.yaml`, `state.json`, a dot file or a path that leaves the folder.
 */
export function boardServesFile(owner: BoardFileOwner, path: string): boolean {
  if (path.startsWith('assets/blockouts/')) {
    if (owner !== 'project' || !BLOCKOUT_VIDEO.test(path)) return false;
  } else if (!(owner === 'series' ? SERIES_FILES : PROJECT_FILES).test(path)) return false;
  return !path.split('/').some((part) => part === '..' || part.startsWith('.'));
}
