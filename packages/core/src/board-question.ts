/**
 * Board questions (AGG-BoardQuestion, ADR 0069): a question an agent session puts on the board as a surface, kept as
 * `review/questions/<key>.json` of its project or series. This module holds the pure rules – the input checks, the
 * file's schema and what asking again does; `packages/cli/src/ask.ts` does the file work.
 */
import { z } from 'zod';
import { ValidationError } from './errors.js';

/** A key: lowercase letters, digits and hyphens, 1 to 64 characters, starting with a letter or digit. */
export const BOARD_QUESTION_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const BOARD_QUESTION_TITLE_MAX = 120;
/** The longest wait of one ask call, in seconds: below the 10 minutes a tool call of Claude Code may take (HS-282). */
export const BOARD_QUESTION_WAIT_MAX = 540;

/** Where the session that asks runs: a terminal, or a session the board hosts. */
export const BoardQuestionOriginSchema = z.enum(['terminal', 'board']);
export type BoardQuestionOrigin = z.infer<typeof BoardQuestionOriginSchema>;

/** The answer of a question (EVT-BoardQuestionAnswered): the action the user clicked, its context and the surface's data. */
export const BoardAnswerSchema = z.object({
  action: z.string(),
  context: z.record(z.string(), z.unknown()).default({}),
  data: z.unknown().optional(),
});

/** `review/questions/<key>.json`. */
export const BoardQuestionSchema = z
  .object({
    key: z.string().regex(BOARD_QUESTION_KEY),
    title: z.string().min(1).max(BOARD_QUESTION_TITLE_MAX),
    /** The surface document as the agent wrote it: an array of A2UI messages (`validateSurface`). */
    surface: z.array(z.unknown()),
    asked_at: z.string().datetime(),
    asked_by: BoardQuestionOriginSchema,
    session: z.string().min(1).optional(),
    status: z.enum(['open', 'answered', 'dismissed']),
    answer: BoardAnswerSchema.optional(),
    answered_at: z.string().datetime().optional(),
    dismissed_at: z.string().datetime().optional(),
  })
  .passthrough()
  .superRefine((question, context) => {
    // An answered question holds its answer and when it came; a dismissed one when it was dismissed.
    if (question.status === 'answered') {
      if (question.answer === undefined) context.addIssue({ code: 'custom', path: ['answer'], message: 'An answered question holds its answer.' });
      if (question.answered_at === undefined) context.addIssue({ code: 'custom', path: ['answered_at'], message: 'An answered question holds answered_at.' });
    }
    if (question.status === 'dismissed' && question.dismissed_at === undefined) {
      context.addIssue({ code: 'custom', path: ['dismissed_at'], message: 'A dismissed question holds dismissed_at.' });
    }
  });
export type BoardQuestion = z.infer<typeof BoardQuestionSchema>;

/** The checked input of ask. */
export interface AskInput {
  key: string;
  /** Trimmed. */
  title: string;
  /** Seconds. */
  wait: number;
}

/**
 * Check ask's key, title and wait as typed (EVT-BoardQuestionRefused). The key is taken as typed, the title trimmed;
 * a missing wait is the longest.
 */
export function checkAskInput(input: { key: string; title: string; wait?: string }): AskInput {
  if (!BOARD_QUESTION_KEY.test(input.key)) {
    throw new ValidationError('--key takes lowercase letters, digits and hyphens, at most 64 characters.');
  }
  const title = input.title.trim();
  const length = [...title].length;
  if (length < 1 || length > BOARD_QUESTION_TITLE_MAX) throw new ValidationError('--title takes 1 to 120 characters.');
  let wait = BOARD_QUESTION_WAIT_MAX;
  if (input.wait !== undefined) {
    if (!/^\d+$/.test(input.wait) || Number(input.wait) > BOARD_QUESTION_WAIT_MAX) {
      throw new ValidationError('--wait takes whole seconds from 0 to 540.');
    }
    wait = Number(input.wait);
  }
  return { key: input.key, title, wait };
}

/** What one ask puts on the board. */
export interface AskedQuestion {
  key: string;
  title: string;
  surface: unknown[];
  askedBy: BoardQuestionOrigin;
  session?: string;
}

/**
 * What asking does to the question of that key (CMD-AskBoardQuestion): a new key is asked; an open question with
 * the same title and surface stays as it is; another title or surface replaces them and is asked now; an answered
 * or dismissed question stays as it is. `write` is the file to write, when anything changes.
 */
export function askBoardQuestion(existing: BoardQuestion | undefined, asked: AskedQuestion, now: Date): { question: BoardQuestion; write: boolean } {
  if (existing && existing.status !== 'open') return { question: existing, write: false };
  if (existing && existing.title === asked.title && sameJson(existing.surface, asked.surface)) return { question: existing, write: false };
  const question: BoardQuestion = {
    key: asked.key,
    title: asked.title,
    surface: asked.surface,
    asked_at: now.toISOString(),
    asked_by: asked.askedBy,
    ...(asked.session ? { session: asked.session } : {}),
    status: 'open',
  };
  return { question, write: true };
}

/** Two JSON values are the same when they serialize alike with sorted keys. */
function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted((value as Record<string, unknown>)[key])]));
  }
  return value;
}
