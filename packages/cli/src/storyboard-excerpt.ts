import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isSeq, LineCounter, parseDocument, type Node } from 'yaml';
import { ValidationError, drawnComponents } from '@coreslopper/core';

// storyboard (ST-156): a stage runner reads storyboard.yaml in excerpts instead of whole. Each block is printed as it
// stands in the file, preceded by its 1-based line range, so a Read with offset <from> and limit <to - from + 1>
// returns the same lines – the Read the Edit tool needs before it changes the block.

export interface ExcerptSelection {
  /** Everything outside the `shots` list: the lines before `shots:` (the `components` list included) and any after it. */
  header?: boolean;
  /** `shot-003..shot-005` (inclusive, storyboard order) or `shot-003,shot-007`. */
  shots?: string;
  /** The shots that draw the component: as `motion.component`, as a motion layer, or as an overlay. */
  component?: string;
  /** The shots of a section. */
  section?: string;
}

export interface ShotBlock {
  id: string;
  section: string;
  source: string;
  components: string[];
  /** 1-based, inclusive. */
  from: number;
  to: number;
}

interface Block {
  from: number;
  to: number;
}

interface StoryboardLayout {
  lines: string[];
  shots: ShotBlock[];
  /** The lines outside the `shots` list that hold anything but blanks. */
  header: Block[];
}

/** The 1-based line of an offset. */
function lineOf(counter: LineCounter, offset: number): number {
  return counter.linePos(offset).line;
}

/** The last line of a node: the line of its last character that is not whitespace. */
function lastLine(text: string, counter: LineCounter, node: Node): number {
  let end = (node.range?.[1] ?? 0) - 1;
  while (end > (node.range?.[0] ?? 0) && /\s/.test(text[end]!)) end -= 1;
  return lineOf(counter, end);
}

/** A block of whole lines, without the blank lines at its ends; undefined when nothing but blanks is left. */
function trimmed(lines: string[], from: number, to: number): Block | undefined {
  while (from <= to && lines[from - 1]!.trim() === '') from += 1;
  while (to >= from && lines[to - 1]!.trim() === '') to -= 1;
  return from <= to ? { from, to } : undefined;
}

/** Where each shot and the header stand in the storyboard's text. Reads the YAML only, not the schema. */
export function storyboardLayout(text: string): StoryboardLayout {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length > 0) throw new ValidationError(`storyboard.yaml is not valid YAML: ${doc.errors[0]!.message}`);
  const root = doc.contents;
  const pair = isMap(root) ? root.items.find((item) => (item.key as { value?: unknown } | null)?.value === 'shots') : undefined;
  const list = pair?.value;
  if (!pair || !isSeq(list)) throw new ValidationError('storyboard.yaml has no shots list.');
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const shots = list.items.map((item, index): ShotBlock => {
    const value = isMap(item) ? (item.toJSON() as Record<string, unknown>) : undefined;
    if (!value || typeof value.id !== 'string') throw new ValidationError(`storyboard.yaml: shot ${index + 1} has no id.`);
    const node = item as Node;
    return {
      id: value.id,
      section: typeof value.section === 'string' ? value.section : '-',
      source: typeof value.source === 'string' ? value.source : '-',
      components: [...new Set(drawnComponents(value as Parameters<typeof drawnComponents>[0]))],
      from: lineOf(lineCounter, node.range![0]),
      to: lastLine(text, lineCounter, node),
    };
  });
  const shotsLine = lineOf(lineCounter, (pair.key as Node).range![0]);
  const listEnd = shots.length > 0 ? shots.at(-1)!.to : shotsLine;
  const header = [trimmed(lines, 1, shotsLine - 1), trimmed(lines, listEnd + 1, lines.length)].filter((block): block is Block => block !== undefined);
  return { lines, shots, header };
}

/** The shots a `--shots` value names, in storyboard order; unknown ids are added to `unknown`. */
function selectShots(shots: ShotBlock[], spec: string, unknown: string[]): Set<string> {
  const ids = shots.map((shot) => shot.id);
  const range = spec.split('..');
  if (range.length === 2) {
    const [first, last] = range.map((id) => id.trim()) as [string, string];
    const from = ids.indexOf(first);
    const to = ids.indexOf(last);
    if (from < 0) unknown.push(`shot ${first}`);
    if (to < 0) unknown.push(`shot ${last}`);
    if (from < 0 || to < 0) return new Set();
    if (from > to) throw new ValidationError(`--shots ${spec} runs backwards: ${first} stands after ${last} in storyboard.yaml.`);
    return new Set(ids.slice(from, to + 1));
  }
  if (range.length > 2) throw new ValidationError(`--shots must be <a>..<b> or <id>,<id>, not ${JSON.stringify(spec)}.`);
  const named = spec.split(',').map((id) => id.trim()).filter((id) => id !== '');
  if (named.length === 0) throw new ValidationError('--shots names no shot.');
  for (const id of named) if (!ids.includes(id)) unknown.push(`shot ${id}`);
  return new Set(named.filter((id) => ids.includes(id)));
}

function block(lines: string[], { from, to }: Block): string {
  return [`# lines ${from}-${to}`, ...lines.slice(from - 1, to)].join('\n');
}

/** One line per shot: id, line range, section, source and the components it draws. */
export function formatShotIndex(shots: ShotBlock[]): string {
  const rows = shots.map((shot) => [shot.id, `${shot.from}-${shot.to}`, shot.section, shot.source, shot.components.join(',') || '-']);
  const widths = rows.reduce((max, row) => row.map((cell, index) => Math.max(cell.length, max[index] ?? 0)), [] as number[]);
  return rows.map((row) => row.map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index]!))).join('  ')).join('\n');
}

const isSelection = (selection: ExcerptSelection) =>
  Boolean(selection.header) || selection.shots !== undefined || selection.component !== undefined || selection.section !== undefined;

/**
 * The excerpt of a storyboard's text: the header blocks first, then the selected shots in storyboard order (a shot
 * selected twice is printed once). Without a selection, the shot index. Throws naming every unknown shot, section or
 * component before anything is printed.
 */
export function storyboardExcerpt(text: string, selection: ExcerptSelection = {}): string {
  const { lines, shots, header } = storyboardLayout(text);
  if (!isSelection(selection)) return formatShotIndex(shots);
  const unknown: string[] = [];
  const selected = new Set<string>();
  if (selection.shots !== undefined) for (const id of selectShots(shots, selection.shots, unknown)) selected.add(id);
  if (selection.section !== undefined) {
    const inSection = shots.filter((shot) => shot.section === selection.section);
    if (inSection.length === 0) unknown.push(`section ${selection.section}`);
    for (const shot of inSection) selected.add(shot.id);
  }
  if (selection.component !== undefined) {
    const drawing = shots.filter((shot) => shot.components.includes(selection.component!));
    if (drawing.length === 0) unknown.push(`component ${selection.component}`);
    for (const shot of drawing) selected.add(shot.id);
  }
  if (unknown.length > 0) throw new ValidationError(`storyboard.yaml has no ${unknown.join(', no ')}.`);
  const blocks = [...(selection.header ? header : []), ...shots.filter((shot) => selected.has(shot.id))];
  return blocks.map((entry) => block(lines, entry)).join('\n');
}

/** The excerpt of a project's storyboard.yaml. */
export async function readStoryboardExcerpt(projectDir: string, selection: ExcerptSelection = {}): Promise<string> {
  const path = join(projectDir, 'storyboard.yaml');
  if (!existsSync(path)) throw new ValidationError(`No storyboard.yaml in ${projectDir}.`);
  return storyboardExcerpt(await readFile(path, 'utf8'), selection);
}
