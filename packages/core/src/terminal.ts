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

/** An entry of a terminal recording: a command or its output, with the time it was recorded. */
export const TerminalEntrySchema = z.strictObject({
  at: z.iso.datetime({ local: true, offset: true }),
  kind: z.enum(TERMINAL_ENTRY_KINDS),
  text: z.string(),
  tone: z.enum(TERMINAL_TONES).optional(),
});
export type TerminalEntry = z.infer<typeof TerminalEntrySchema>;

/** Strict, so that a misspelt key is not ignored. */
export const TerminalRecordingSchema = z.strictObject({
  title: z.string().optional(),
  prompt: z.string().optional(),
  entries: z.array(TerminalEntrySchema).min(1),
});
export type TerminalRecording = z.infer<typeof TerminalRecordingSchema>;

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
