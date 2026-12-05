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
