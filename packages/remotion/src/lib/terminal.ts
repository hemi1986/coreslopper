import { TERMINAL_OUTPUT_LINES_PER_SECOND, terminalPlayback } from '@coreslopper/core/browser';
import type { TerminalEntry, TerminalProps, TerminalRecording } from '@coreslopper/core';

/**
 * What a Terminal shot shows, as pure functions of the recording, the shot's props, the frame size and the time: the
 * rows on screen and the geometry of the layout.
 */

/** What a piece of a row is, which decides its colour. */
export type TerminalRole = 'time' | 'prompt' | 'plain' | 'ok' | 'error' | 'muted';

export interface TerminalSpan {
  role: TerminalRole;
  text: string;
}

/** One row of the screen. The cursor stands after its last character: `solid` while typing, else blinking. */
export interface TerminalRow {
  spans: TerminalSpan[];
  cursor?: 'solid' | 'blink';
}

/** Rows older than this many entries before the range are never on screen. */
const SCROLLBACK_ENTRIES = 200;
const TAB_COLUMNS = 8;

const clockOf = (at: string) => {
  const [, minutes = at, seconds = ':00'] = /T(\d{2}:\d{2})(:\d{2})?/.exec(at) ?? [];
  return `${minutes}${seconds}`;
};

/** Tabs to the next column of 8, so that one code point is one column. */
function expandTabs(line: string): string {
  let column = 0;
  let out = '';
  for (const character of line) {
    const piece = character === '\t' ? ' '.repeat(TAB_COLUMNS - (column % TAB_COLUMNS)) : character;
    out += piece;
    column += character === '\t' ? piece.length : 1;
  }
  return out;
}

/** The lines of an entry's text; the newline a YAML block ends with adds no empty line. */
const linesOf = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');

interface Prompt {
  /** The recorded time as shown before the prompt. */
  stamp(at: string): string;
  prompt: string;
}

/** The first `characters` of a command (all of it without), the time and the prompt before its first line. */
function commandRows(entry: TerminalEntry, { stamp, prompt }: Prompt, characters?: number): TerminalRow[] {
  const typed = characters === undefined ? entry.text : [...entry.text].slice(0, characters).join('');
  return linesOf(typed).map((line, index) => {
    const text: TerminalSpan = { role: entry.tone ?? 'plain', text: expandTabs(line) };
    if (index > 0) return { spans: [text] };
    return { spans: [{ role: 'time', text: stamp(entry.at) }, { role: 'prompt', text: prompt }, { ...text, text: ` ${text.text}` }] };
  });
}

/** The first `count` lines of an output (all of them without). */
const outputRows = (entry: TerminalEntry, count?: number): TerminalRow[] =>
  linesOf(entry.text)
    .slice(0, count)
    .map((line) => ({ spans: [{ role: entry.tone ?? 'plain', text: expandTabs(line) }] }));

const entryRows = (entry: TerminalEntry, prompt: Prompt) =>
  entry.kind === 'command' ? commandRows(entry, prompt) : outputRows(entry);

/**
 * A row as the screen rows it takes: it wraps after `columns` characters, as in a terminal, and a cursor takes a
 * column of its own.
 */
function wrapRow({ spans, cursor }: TerminalRow, columns: number): TerminalRow[] {
  const rows: TerminalRow[] = [{ spans: [] }];
  let used = 0;
  for (const span of spans) {
    const characters = [...span.text];
    for (let from = 0; from < characters.length; ) {
      if (used === columns) {
        rows.push({ spans: [] });
        used = 0;
      }
      const piece = characters.slice(from, from + columns - used);
      rows.at(-1)!.spans.push({ role: span.role, text: piece.join('') });
      used += piece.length;
      from += piece.length;
    }
  }
  if (cursor) {
    if (used === columns) rows.push({ spans: [] });
    rows.at(-1)!.cursor = cursor;
  }
  return rows;
}

/**
 * Every screen row `seconds` after the shot's start, oldest first: the entries before the range as scrollback, the
 * range as far as it has played, and where the terminal waits — a bare cursor until a recorded output comes, else a
 * new prompt.
 */
export function terminalRows(
  recording: TerminalRecording,
  props: TerminalProps,
  seconds: number,
  { portrait, columns }: { portrait: boolean; columns: number },
): TerminalRow[] {
  const prompt: Prompt = {
    prompt: portrait ? '$' : expandTabs(linesOf(recording.prompt ?? '$').join(' ')),
    stamp: (at) => (portrait ? `${clockOf(at)} ` : `[${clockOf(at)}] `),
  };
  const first = props.entries[0] - 1;
  const rows = recording.entries.slice(Math.max(0, first - SCROLLBACK_ENTRIES), first).flatMap((entry) => entryRows(entry, prompt));
  const { steps } = terminalPlayback(recording.entries, props);
  // A hair more, so that a time on a frame boundary counts the character or line due on it.
  const due = (since: number, perSecond: number) => Math.floor((seconds - since) * perSecond + 1e-6);
  let running: 'command' | 'output' | undefined;
  for (const { entry, start, end } of steps) {
    if (seconds < start) break;
    running = seconds < end ? entry.kind : undefined;
    const played =
      entry.kind === 'command'
        ? commandRows(entry, prompt, running ? due(start, props.cps) : undefined)
        : outputRows(entry, running ? due(start, TERMINAL_OUTPUT_LINES_PER_SECOND) + 1 : undefined);
    // One by one: spreading a very long output would overflow the call stack.
    for (const row of played) rows.push(row);
  }
  if (running === 'command') {
    rows.at(-1)!.cursor = 'solid';
  } else if (!running) {
    const next = steps.find((step) => step.start > seconds);
    const idle: TerminalSpan[] = [{ role: 'prompt', text: prompt.prompt }, { role: 'plain', text: ' ' }];
    rows.push({ spans: next?.entry.kind === 'output' ? [] : idle, cursor: 'blink' });
  }
  return rows.flatMap((row) => wrapRow(row, columns));
}

/** The advance of a monospace character, as a share of the type size. */
export const TERMINAL_CHARACTER_WIDTH = 0.6;

export interface TerminalView {
  /**
   * `window`: a window with a title bar over a backdrop. `inset`: the window alone, the media below it showing.
   * `none`: the text alone, which the camera moves over.
   */
  chrome: 'window' | 'inset' | 'none';
  /** The short prompt and the time without brackets. A square frame counts, being as narrow as a portrait one. */
  portrait: boolean;
  box: { left: number; top: number; width: number; height: number };
  columns: number;
  /** The screen rows the box holds. */
  rows: number;
  fontSize: number;
  lineHeight: number;
  pad: number;
  titleBar: number;
}

/**
 * The geometry of a layout in a frame: the window, and the type size its columns ask for. A portrait frame draws a
 * camera layout as a full window. An inset lies on the left 64 % of a landscape frame, and in a portrait one in the
 * lower half above the platforms' bottom controls.
 */
export function terminalView(layout: TerminalProps['layout'], width: number, height: number): TerminalView {
  const share = (left: number, top: number, w: number, h: number) => ({
    left: Math.round(width * left),
    top: Math.round(height * top),
    width: Math.round(width * w),
    height: Math.round(height * h),
  });
  const portrait = height >= width;
  const chrome = layout === 'inset' ? 'inset' : layout === 'camera' && !portrait ? 'none' : 'window';
  const [box, columns] =
    chrome === 'none'
      ? [share(0, 0, 1, 1), 64]
      : chrome === 'inset'
        ? portrait
          ? [share(0.04, 0.5, 0.92, 0.3), 40]
          : [share(0.025, 0.07, 0.614, 0.86), 64]
        : portrait
          ? [share(0.04, 0.1, 0.92, 0.8), 40]
          : [share(0.05, 0.07, 0.9, 0.86), 84];
  const pad = Math.round(Math.min(width, height) / 50);
  const fontSize = Math.floor((box.width - pad * 2) / (columns * TERMINAL_CHARACTER_WIDTH));
  const lineHeight = Math.round(fontSize * 1.32);
  const titleBar = chrome === 'none' ? 0 : Math.round(fontSize * 1.5);
  return {
    chrome,
    portrait,
    box,
    columns,
    rows: Math.max(1, Math.floor((box.height - titleBar - pad * 2) / lineHeight)),
    fontSize,
    lineHeight,
    pad,
    titleBar,
  };
}

/** Where the camera holds the cursor line, as a share of the frame's height. */
export const TERMINAL_CAMERA_ANCHOR = 0.6;
const PULLED_BACK = 0.72;
/** More rows than this within a second are long output. */
const LONG_OUTPUT_ROWS = 6;
const EASE_SECONDS = 0.8;

/**
 * The camera at a frame of the shot, from the number of screen rows at this and earlier frames: `row` is the row
 * (counted from the first one, in fractions) it holds at the anchor, `scale` its zoom. It eases to the cursor line by
 * averaging the last 0.8 s, pulls back while output is long, and never lets the cursor line leave the frame.
 */
export function terminalCamera(
  rowCountAt: (frame: number) => number,
  { frame, fps, view }: { frame: number; fps: number; view: TerminalView },
): { row: number; scale: number } {
  const average = (frames: number, step: number, value: (at: number) => number) => {
    let sum = 0;
    let samples = 0;
    for (let at = frame; at >= Math.max(0, frame - frames); at -= step) {
      sum += value(at);
      samples += 1;
    }
    return sum / samples;
  };
  const added = (at: number) => rowCountAt(at) - rowCountAt(Math.max(0, at - fps));
  const scale = average(fps, 3, (at) => (added(at) > LONG_OUTPUT_ROWS ? PULLED_BACK : 1));
  const below = view.box.height * (1 - TERMINAL_CAMERA_ANCHOR) - view.lineHeight / 2;
  const lag = Math.max(0, Math.floor(below / (view.lineHeight * scale)) - 1);
  const eased = average(Math.round(fps * EASE_SECONDS), 2, (at) => rowCountAt(at) - 1);
  return { row: Math.max(eased, rowCountAt(frame) - 1 - lag), scale };
}
