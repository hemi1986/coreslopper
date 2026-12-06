import { z } from 'zod';
import { ValidationError } from './errors.js';
import { parseTerminalRecording, type TerminalEntry, type TerminalRecording } from './terminal.js';

/**
 * A terminal recording made from the shell calls and commits of a `kataster.run` file (feature kataster-run-import). The product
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

/** What the import needs of every event: its place and its kind. */
const RunEventSchema = z.looseObject({ seq: z.number().int().nonnegative(), type: z.string() });
/** What a shell call that becomes entries needs besides. */
const ShellCallSchema = z.looseObject({
  at: z.string(),
  durationMs: z.number().nonnegative(),
  command: z.string(),
  commandTruncated: z.boolean().optional(),
  commandChars: z.number().int().nonnegative().optional(),
  status: z.enum(['ok', 'error', 'unfinished']),
  output: z.looseObject({ text: z.string() }).optional(),
  withheld: z.unknown().optional(),
});

const count = z.number().int().nonnegative();
const singleLine = z.string().regex(/^[^\r\n]*$/, 'must not hold a line break');

/** What a `commit` event that becomes entries needs. */
const CommitSchema = z.looseObject({
  at: z.string(),
  hash: z.string().regex(/^[0-9a-f]+$/, 'must be a hexadecimal hash').optional(),
  subject: z.string().optional(),
  stats: z.looseObject({ files: count, additions: count, deletions: count }).optional(),
  files: z
    .array(
      z.looseObject({
        path: singleLine,
        previousPath: singleLine.optional(),
        status: z.enum(['added', 'modified', 'deleted', 'renamed']),
        binary: z.boolean().optional(),
        diff: z.string(),
      }),
    )
    .optional(),
});

const STATUS_LETTER = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' } as const;

/**
 * The output of `git show` for a commit: the subject, a blank line, the stats line and the file list, then every
 * file's diff. Empty when the event holds nothing to show.
 */
function commitOutput(commit: z.infer<typeof CommitSchema>): string {
  const { subject, stats, files = [] } = commit;
  const details: string[] = [];
  if (stats) details.push(`${stats.files} files changed, ${stats.additions} insertions(+), ${stats.deletions} deletions(-)`);
  for (const file of files) {
    const letter = STATUS_LETTER[file.status];
    details.push(file.status === 'renamed' && file.previousPath ? `${letter} ${file.previousPath} -> ${file.path}` : `${letter} ${file.path}`);
  }
  for (const file of files) {
    if (file.binary) details.push(`Binary file ${file.path}`);
    else if (normalised(file.diff) !== '') details.push(normalised(file.diff));
  }
  const head = subject ? normalised(subject).trim() : '';
  if (!details.length) return head;
  return head ? `${head}\n\n${details.join('\n')}` : details.join('\n');
}

const isPositiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** An output with `\r\n` as `\n` and no trailing newline. */
const normalised = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n+$/, '');

/** An output within `max` lines: its first and its last lines, half and half (the first half rounds up), around `…`. */
function cutOutput(text: string, max: number): { text: string; cut: boolean } {
  const lines = text.split('\n');
  if (lines.length <= max) return { text, cut: false };
  const head = Math.ceil(max / 2);
  return { text: [...lines.slice(0, head), '…', ...lines.slice(lines.length - (max - head))].join('\n'), cut: true };
}

/**
 * The time `ms` after `at`, in the form of `at`: with `Z` or its own offset, or without one. The sum is made on the
 * wall-clock fields, so it never depends on the machine's time zone. A time that does not parse stays as it is: the
 * recording's validation refuses it. Undefined when the sum is no date.
 */
function after(at: string, ms: number): string | undefined {
  const [, wall = at, zone = ''] = /^(.*?)(Z|[+-]\d\d:\d\d)?$/.exec(at) ?? [];
  const base = Date.parse(`${wall}Z`);
  if (Number.isNaN(base)) return at;
  const sum = new Date(base + ms);
  return Number.isNaN(sum.getTime()) ? undefined : `${sum.toISOString().slice(0, -1)}${zone}`;
}

const describeIssue = (what: string, seq: number, issue: z.core.$ZodIssue) =>
  `${what} ${seq} ${issue.path.length ? issue.path.map(String).join('.') : 'a field'}: ${issue.message}`;

/**
 * The recording of the run file `text` (`file` names it in a refusal): a command entry and an output entry per shell
 * call, and a `git show` pair per commit, in the file's order. Throws a `ValidationError` that names the file and writes nothing.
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
  if (!events.success) throw new ValidationError(`${file}: events must be a list of events with seq and type.`);

  const ranged = from !== undefined || to !== undefined;
  const entries: TerminalEntry[] = [];
  let cut = 0;
  let inRange = 0;
  const pushOutput = (at: string, text: string, tone?: 'error') => {
    const shown = cutOutput(text, maxLines);
    if (shown.cut) cut += 1;
    entries.push({ at, kind: 'output', text: shown.text, ...(tone ? { tone } : {}) });
  };
  for (const event of events.data) {
    if ((from !== undefined && event.seq < from) || (to !== undefined && event.seq > to)) continue;
    inRange += 1;
    if (event.type === 'commit') {
      const commit = CommitSchema.safeParse(event);
      if (!commit.success) throw new ValidationError(`${file}: ${describeIssue('commit', event.seq, commit.error.issues[0]!)}.`);
      const { at, hash } = commit.data;
      const output = commitOutput(commit.data);
      if (!hash && output === '') continue;
      entries.push({ at, kind: 'command', text: hash ? `git show ${hash}` : 'git show' });
      if (output !== '') pushOutput(at, output);
      continue;
    }
    if (event.type !== 'tool' || event.kind !== 'shell') continue;
    if (event.withheld) continue;
    const call = ShellCallSchema.safeParse(event);
    if (!call.success) {
      throw new ValidationError(`${file}: ${describeIssue('shell call', event.seq, call.error.issues[0]!)}.`);
    }
    const { command, commandTruncated, commandChars, status, output, at, durationMs } = call.data;
    const finished = after(at, durationMs);
    if (finished === undefined) throw new ValidationError(`${file}: shell call ${event.seq} ends at a time that is no date (durationMs ${durationMs}).`);
    entries.push({ at, kind: 'command', text: command });
    if (commandTruncated) {
      entries.push({ at, kind: 'output', text: `# command cut, ${commandChars ?? command.length} characters`, tone: 'muted' });
    }
    const text = output ? normalised(output.text) : '';
    if (status === 'unfinished' || text === '') continue;
    pushOutput(finished, text, status === 'error' ? 'error' : undefined);
  }
  if (!entries.length) {
    const range = ranged ? ` in the range ${from ?? 0} to ${to ?? 'the end'}${inRange ? '' : ' (no event lies in it)'}` : '';
    throw new ValidationError(`${file} has no shell call or commit to import${range}.`);
  }
  return { recording: parseTerminalRecording({ title: name, entries }, file), cut };
}
