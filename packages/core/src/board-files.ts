/**
 * Which files the board serves (CMD-OpenBoardFile, ADR 0030): one rule for the board's file route and for the
 * surface validator, which accepts only media the board can show.
 */

/** What the board serves from a project, relative to the project: its media folders and its documents. */
const PROJECT_FILES = /^(renders|review|assets|characters|sets|props)\/|^(brief\.md|treatment\.md|storyboard\.md|timing\.report\.md|lyrics\.txt|script\.yaml)$/;
/** What the board serves from a series canon. */
const SERIES_FILES = /^(characters|sets|props|assets|review)\/|^(bible\.md)$/;

/** Whose folder a served file lies in. */
export type BoardFileOwner = 'project' | 'series';

/**
 * Whether the board serves `path`, relative to a project's or a series canon's folder: only the whitelisted folders
 * and documents, never `project.yaml`, `state.json`, a dot file or a path that leaves the folder.
 */
export function boardServesFile(owner: BoardFileOwner, path: string): boolean {
  if (!(owner === 'series' ? SERIES_FILES : PROJECT_FILES).test(path)) return false;
  return !path.split('/').some((part) => part === '..' || part.startsWith('.'));
}
