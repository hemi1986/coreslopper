import { z } from 'zod';
import { ValidationError } from './errors.js';
import { parseTerminalRecording, type TerminalEntry, type TerminalRecording } from './terminal.js';

/**
 * A terminal recording made from the shell calls of a `kataster.run` file (feature kataster-run-import). The product
 * knows this file format only, not the tool that wrote it. Browser-safe: the caller reads and writes the files.
 */

export const RUN_FORMAT = 'kataster.run';
export const RUN_VERSION = 2;
export const DEFAULT_MAX_OUTPUT_LINES = 20;

export interface ImportRunOptions {
  /** The recording's name, its `title`. */
  name: string;
  /** Lines an output keeps before its middle is cut; a positive integer. */
  maxLines?: number;
  /** Only the events whose `seq` lies in this range, inclusive; either end may stand alone. */
  from?: number;
  to?: number;
}

export interface ImportedRecording {
  recording: TerminalRecording;
  /** Outputs this import cut down to `maxLines`. */
  cut: number;
}

/** What the import reads of an event; every other field of the file is ignored. */
const RunEventSchema = z.looseObject({
  seq: z.number().int().nonnegative(),
  at: z.string(),
  durationMs: z.number().nonnegative(),
  type: z.string(),
});
const ShellCallSchema = z.looseObject({
  type: z.literal('tool'),
  kind: z.literal('shell'),
  command: z.string(),
  commandTruncated: z.boolean().optional(),
  commandChars: z.number().optional(),
  status: z.enum(['ok', 'error', 'unfinished']),
  output: z.looseObject({ text: z.string() }).optional(),
  withheld: z.unknown().optional(),
});

const isPositiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** An output within `max` lines: its first and its last lines, half and half (the first half rounds up), around `…`. */
function cutOutput(text: string, max: number): { text: string; cut: boolean } {
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length <= max) return { text, cut: false };
  const head = Math.ceil(max / 2);
  return { text: [...lines.slice(0, head), '…', ...lines.slice(lines.length - (max - head))].join('\n'), cut: true };
}

/** The time `ms` after `at`, in the form of the file's own times. */
function after(at: string, ms: number): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? at : new Date(time + ms).toISOString();
}

/**
 * The recording of the run file `text` (`file` names it in a refusal): a command entry and an output entry per shell
 * call, in the file's order. Throws a `ValidationError` that names the file and writes nothing.
 */
export function importRunRecording(text: string, file: string, options: ImportRunOptions): ImportedRecording {
  const { name, maxLines = DEFAULT_MAX_OUTPUT_LINES, from, to } = options;
  if (!isPositiveInteger(maxLines)) throw new ValidationError('--max-lines takes a positive integer.');
  if (from !== undefined && to !== undefined && from > to) throw new ValidationError(`--from ${from} lies above --to ${to}.`);

  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw new ValidationError(`${file} is not JSON.`);
  }
  const head = (document !== null && typeof document === 'object' ? document : {}) as { format?: unknown; version?: unknown; events?: unknown };
  if (head.format !== RUN_FORMAT) throw new ValidationError(`${file} is not a ${RUN_FORMAT} file (its format is ${JSON.stringify(head.format ?? null)}).`);
  if (head.version !== RUN_VERSION) {
    throw new ValidationError(`${file} has version ${JSON.stringify(head.version ?? null)}; import-run reads version ${RUN_VERSION}.`);
  }
  const events = z.array(RunEventSchema).safeParse(head.events);
  if (!events.success) throw new ValidationError(`${file}: events must be a list of events with seq, at, durationMs and type.`);

  const entries: TerminalEntry[] = [];
  let cut = 0;
  let inRange = 0;
  for (const event of events.data) {
    if ((from !== undefined && event.seq < from) || (to !== undefined && event.seq > to)) continue;
    inRange += 1;
    const call = ShellCallSchema.safeParse(event);
    if (!call.success || call.data.withheld !== undefined) continue;
    const { command, commandTruncated, commandChars, status, output } = call.data;
    entries.push({ at: event.at, kind: 'command', text: command });
    const finished = after(event.at, event.durationMs);
    if (commandTruncated) {
      entries.push({ at: event.at, kind: 'output', text: `# command cut, ${commandChars ?? command.length} characters`, tone: 'muted' });
    }
    if (status === 'unfinished' || !output || output.text === '') continue;
    const shown = cutOutput(output.text, maxLines);
    if (shown.cut) cut += 1;
    entries.push({ at: finished, kind: 'output', text: shown.text, ...(status === 'error' ? { tone: 'error' as const } : {}) });
  }
  if (!entries.length) {
    const range = from !== undefined || to !== undefined ? ` in the range ${from ?? 0} to ${to ?? 'the end'}` : '';
    throw new ValidationError(`${file} has no shell call to import${range}${inRange ? '' : ' (no event lies in it)'}.`);
  }
  return { recording: parseTerminalRecording({ title: name, entries }, file), cut };
}
