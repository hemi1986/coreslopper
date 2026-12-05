import { z } from 'zod';
import { ValidationError } from './errors.js';
import { motionPropsFor, renderedMotionComponents } from './motion-props.js';
import { TerminalPropsSchema, type TerminalProps } from './motion-schemas.js';
import type { Shot } from './schema.js';

/**
 * A terminal recording (`terminal/<name>.yaml`) and the Terminal motion component that plays a range of its entries
 * (feature terminal-motion). Browser-safe: validation reads the file, the render gets the parsed value.
 */

export const TERMINAL_ENTRY_KINDS = ['command', 'output'] as const;
export const TERMINAL_TONES = ['ok', 'error', 'muted'] as const;

/** The refused value, when it is a scalar: a YAML alias can make a list or a mapping contain itself. */
const got = (input: unknown) => (typeof input === 'object' && input !== null ? '' : `; got ${JSON.stringify(input)}`);

const optionalText = z.string({ error: 'must be a string' }).optional();

/** A mapping with these keys and no other; zod's own message names an unknown key. */
const mapping = <S extends z.ZodRawShape>(shape: S, message: string) =>
  z.strictObject(shape, { error: (issue) => (issue.code === 'invalid_type' ? message : undefined) });

/** An entry of a terminal recording: a command or its output, with the time it was recorded. */
export const TerminalEntrySchema = mapping(
  {
    at: z.iso.datetime({ local: true, offset: true, error: (issue) => `must be an ISO 8601 date-time${got(issue.input)}` }),
    kind: z.enum(TERMINAL_ENTRY_KINDS, { error: (issue) => `must be ${TERMINAL_ENTRY_KINDS.join(' or ')}${got(issue.input)}` }),
    text: z.string({ error: 'must be a string' }),
    tone: z.enum(TERMINAL_TONES, { error: (issue) => `must be ok, error or muted${got(issue.input)}` }).optional(),
  },
  'must be a mapping with at, kind and text',
);
export type TerminalEntry = z.infer<typeof TerminalEntrySchema>;

/** Strict, so that a misspelt key is not ignored. */
export const TerminalRecordingSchema = mapping(
  {
    title: optionalText,
    prompt: optionalText,
    entries: z.array(TerminalEntrySchema, { error: 'must be a list of entries' }).min(1, { error: 'must hold at least one entry' }),
  },
  'must be a mapping with a list of entries',
);
export type TerminalRecording = z.infer<typeof TerminalRecordingSchema>;

/** The content of the recording `file`, checked; the refusal names the file, the entry number and the field. */
export function parseTerminalRecording(value: unknown, file: string): TerminalRecording {
  const parsed = TerminalRecordingSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  const path = issue.path.map(String);
  const [head, index, ...field] = path;
  const place = head === 'entries' && index !== undefined ? ['entry', String(Number(index) + 1), ...field] : path;
  throw new ValidationError(`${[file, ...place].join(' ')}: ${issue.message}.`);
}

/** The parsed Terminal props of a shot, or undefined when it renders no Terminal or they are invalid. */
export function terminalProps(shot: Pick<Shot, 'motion' | 'source' | 'layers'>): TerminalProps | undefined {
  if (!renderedMotionComponents(shot).includes('Terminal')) return undefined;
  const parsed = TerminalPropsSchema.safeParse(motionPropsFor(shot, 'Terminal'));
  return parsed.success ? parsed.data : undefined;
}

/** The range of a Terminal shot lies inside its recording; the refusal names the shot, the range and the entry count. */
export function checkTerminalRange(shotId: string, props: TerminalProps, recording: TerminalRecording): void {
  const [first, last] = props.entries;
  const count = recording.entries.length;
  if (last > count) {
    throw new ValidationError(
      `Terminal shot "${shotId}": entries [${first}, ${last}] lie outside ${props.recording}, which has ${count} ${count === 1 ? 'entry' : 'entries'}.`,
    );
  }
}

/** A mixed shot draws its layers by zIndex; the layers drawn before a Terminal layer lie below it. */
function hasMediaBelowTerminal(shot: Pick<Shot, 'source' | 'layers'>): boolean {
  if (shot.source !== 'mixed' || !shot.layers) return false;
  const drawn = [...shot.layers].sort((a, b) => a.zIndex - b.zIndex);
  const terminal = drawn.findIndex((layer) => layer.type === 'motion' && layer.component === 'Terminal');
  return drawn.slice(0, terminal).some((layer) => layer.type !== 'motion');
}

/**
 * What a Terminal shot needs without its recording: valid props, and for `layout: inset` a media layer below. The
 * recording and the range are checked by `validateProject`, which reads the file.
 */
export function validateTerminal(shot: Pick<Shot, 'id' | 'motion' | 'source' | 'layers'>): void {
  if (!renderedMotionComponents(shot).includes('Terminal')) return;
  const parsed = TerminalPropsSchema.safeParse(motionPropsFor(shot, 'Terminal'));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = ['motion.props', ...issue.path.map(String)].join('.');
    throw new ValidationError(`Terminal shot "${shot.id}" ${field}: ${issue.message}.`);
  }
  if (parsed.data.layout === 'inset' && !hasMediaBelowTerminal(shot)) {
    throw new ValidationError(
      `Terminal shot "${shot.id}": layout inset needs a mixed shot with a media layer below the Terminal layer.`,
    );
  }
}

/** The wait before the first entry of a range. */
export const TERMINAL_LEAD_IN_SECONDS = 0.4;
/** The shortest recorded gap the playback keeps, also for a time that runs backwards. `maxPause` wins when lower. */
export const TERMINAL_MIN_PAUSE_SECONDS = 0.3;
export const TERMINAL_OUTPUT_LINES_PER_SECOND = 24;

/** One entry of the range as it plays, in seconds from the shot's start. */
export interface TerminalStep {
  /** The entry number in the recording, from 1. */
  number: number;
  entry: TerminalEntry;
  start: number;
  /** A command is typed, an output is complete. */
  end: number;
}

/**
 * The retimed playback of a range inside its recording: commands type at `cps` characters a second, outputs appear
 * line by line, and the recorded gap between two entries is kept between the shortest pause and `maxPause`. The
 * entries before the range are scrollback and take no time.
 */
export function terminalPlayback(
  recorded: readonly TerminalEntry[],
  { entries: [first, last], cps, maxPause }: Pick<TerminalProps, 'entries' | 'cps' | 'maxPause'>,
): { steps: TerminalStep[]; seconds: number } {
  let seconds = TERMINAL_LEAD_IN_SECONDS;
  const steps = recorded.slice(first - 1, last).map((entry, index): TerminalStep => {
    if (index > 0) {
      const gap = (Date.parse(entry.at) - Date.parse(recorded[first + index - 2]!.at)) / 1000;
      seconds += Math.min(maxPause, Math.max(TERMINAL_MIN_PAUSE_SECONDS, gap));
    }
    const start = seconds;
    seconds +=
      entry.kind === 'command' ? [...entry.text].length / cps : entry.text.split('\n').length / TERMINAL_OUTPUT_LINES_PER_SECOND;
    return { number: first + index, entry, start, end: seconds };
  });
  return { steps, seconds };
}

/** The warning for a range that plays longer than its shot, which cuts it off. */
export function terminalOverrunWarning(
  shot: { id: string; startSeconds: number; endSeconds: number },
  props: TerminalProps,
  recording: TerminalRecording,
): string | undefined {
  const over = terminalPlayback(recording.entries, props).seconds - (shot.endSeconds - shot.startSeconds);
  const rounded = Math.round(over * 100) / 100;
  return rounded > 0 ? `Terminal shot "${shot.id}" plays ${rounded} s past its end; the shot cuts it off.` : undefined;
}
