/**
 * Board questions (AGG-BoardQuestion, ADR 0069): a question an agent session puts on the board as a surface, kept as
 * `review/questions/<key>.json` of its project or series. This module holds the pure rules – the input checks, the
 * file's schema and what asking again does; `packages/cli/src/ask.ts` does the file work.
 */
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { failingSurfaceChecks, resolveActionContext, surfaceActions, surfaceComponents } from './surface-model.js';

/** A key: lowercase letters, digits and hyphens, 1 to 64 characters, starting with a letter or digit. */
export const BOARD_QUESTION_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const BOARD_QUESTION_TITLE_MAX = 120;
/** The longest wait of one ask call, in seconds: below the 10 minutes a tool call of Claude Code may take (HS-282). */
export const BOARD_QUESTION_WAIT_MAX = 540;
/** How long after it was asked an unanswered question is left open: one constant, not an option (Q20). */
export const BOARD_QUESTION_PATIENCE_MS = 30 * 60_000;

/** Where the session that asks runs: a terminal, or a session the board hosts. */
export const BoardQuestionOriginSchema = z.enum(['terminal', 'board']);
export type BoardQuestionOrigin = z.infer<typeof BoardQuestionOriginSchema>;

/**
 * Where the answer or dismissal of a question went (EVT-BoardAnswerDelivered): `ask` printed it, the board sent it into
 * the project's hosted session (`board`), or the session hook printed it at a terminal session's tool use (`hook`).
 */
export const BoardAnswerDeliverySchema = z.enum(['ask', 'board', 'hook']);
export type BoardAnswerDelivery = z.infer<typeof BoardAnswerDeliverySchema>;

/** The answer of a question (EVT-BoardQuestionAnswered): the action the user clicked, its context and the surface's data. */
export const BoardAnswerSchema = z.object({
  action: z.string(),
  context: z.record(z.string(), z.unknown()).default({}),
  data: z.unknown().optional(),
});
export type BoardAnswer = z.infer<typeof BoardAnswerSchema>;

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
    delivered_at: z.string().datetime().optional(),
    delivered_to: BoardAnswerDeliverySchema.optional(),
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
    // Only an answer or a dismissal is delivered, and a delivery says when and where it went.
    if ((question.delivered_at === undefined) !== (question.delivered_to === undefined)) {
      context.addIssue({ code: 'custom', path: ['delivered_to'], message: 'A delivered question holds delivered_at and delivered_to.' });
    }
    if (question.delivered_at !== undefined && question.status === 'open') {
      context.addIssue({ code: 'custom', path: ['delivered_at'], message: 'An open question is not delivered.' });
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

/** Check a key as typed (`--key`): the rules of a board question's key. */
export function checkKey(key: string): string {
  if (!BOARD_QUESTION_KEY.test(key)) throw new ValidationError('--key takes lowercase letters, digits and hyphens, at most 64 characters.');
  return key;
}

/**
 * Check a key and a title as typed, for a board question and for an agent report alike (EVT-BoardQuestionRefused,
 * EVT-AgentReportRefused). The key is taken as typed, the title trimmed.
 */
export function checkKeyAndTitle(input: { key: string; title: string }): { key: string; title: string } {
  checkKey(input.key);
  const title = input.title.trim();
  const length = [...title].length;
  if (length < 1 || length > BOARD_QUESTION_TITLE_MAX) throw new ValidationError('--title takes 1 to 120 characters.');
  return { key: input.key, title };
}

/**
 * Check ask's key, title and wait as typed (EVT-BoardQuestionRefused). The key is taken as typed, the title trimmed;
 * a missing wait is the longest.
 */
export function checkAskInput(input: { key: string; title: string; wait?: string }): AskInput {
  const { key, title } = checkKeyAndTitle(input);
  let wait = BOARD_QUESTION_WAIT_MAX;
  if (input.wait !== undefined) {
    if (!/^\d+$/.test(input.wait) || Number(input.wait) > BOARD_QUESTION_WAIT_MAX) {
      throw new ValidationError('--wait takes whole seconds from 0 to 540.');
    }
    wait = Number(input.wait);
  }
  return { key, title, wait };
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

/** How old a question is at `now` (RM-BoardAnswer, HS-282). */
export interface BoardQuestionAge {
  /** Whole seconds since it was asked. */
  waitedSeconds: number;
  /** Milliseconds until it is left open; 0 once 30 minutes or more have passed since it was asked. */
  leftOpenInMs: number;
}

/** The age of a question: the one place that counts the 30 minutes since it was asked. */
export function boardQuestionAge(question: BoardQuestion, now: Date): BoardQuestionAge {
  const age = now.getTime() - Date.parse(question.asked_at);
  return { waitedSeconds: Math.floor(age / 1000), leftOpenInMs: Math.max(0, BOARD_QUESTION_PATIENCE_MS - age) };
}

/**
 * Deliver the answer or dismissal of a question (EVT-BoardAnswerDelivered): it records when and where it went, once.
 * An open question and one delivered before stay as they are. `write` is the file to write, when anything changes.
 */
export function deliverBoardAnswer(question: BoardQuestion, to: BoardAnswerDelivery, now: Date): { question: BoardQuestion; write: boolean } {
  if (question.status === 'open' || question.delivered_at !== undefined) return { question, write: false };
  return { question: { ...question, delivered_at: now.toISOString(), delivered_to: to }, write: true };
}

/**
 * How long an answer or dismissal stays unannounced (CMD-AnnounceBoardAnswer): an ask call that waits for the question
 * reads it once a second and delivers what it reads, so one still undelivered this long after it came has no ask call
 * waiting for it. The session hook (`workspace/.claude/hooks/session-claim.mjs`) holds the same figure.
 */
export const BOARD_ANSWER_ANNOUNCE_AFTER_MS = 5_000;

/**
 * The line that tells a session the answer or dismissal of a question (CMD-AnnounceBoardAnswer); undefined for an open
 * question. The session hook words it the same way.
 */
export function boardAnswerLine(question: BoardQuestion): string | undefined {
  if (question.status === 'dismissed') return `The user dismissed the board question "${question.key}" (${question.title}).`;
  if (question.status !== 'answered' || question.answer === undefined) return undefined;
  return `The user answered the board question "${question.key}" (${question.title}): ${question.answer.action} ${JSON.stringify(question.answer.context)}`;
}

/**
 * Announce the answer or dismissal of a question to the session on its project (CMD-AnnounceBoardAnswer): the line to tell
 * it and the question delivered (EVT-BoardAnswerDelivered). Undefined – nothing to announce – for an open question and one
 * delivered before: an answer is announced once.
 */
export function announceBoardAnswer(question: BoardQuestion, to: Exclude<BoardAnswerDelivery, 'ask'>, now: Date): { line: string; question: BoardQuestion } | undefined {
  const line = boardAnswerLine(question);
  const delivery = deliverBoardAnswer(question, to, now);
  return line !== undefined && delivery.write ? { line, question: delivery.question } : undefined;
}

/** Why the board refused an answer (EVT-BoardAnswerRefused); the page shows its own text for each. */
export type BoardAnswerRefusalReason = 'answered' | 'dismissed' | 'changed' | 'no-action' | 'required' | 'no-question';

/**
 * A refused answer: the English text, the reason, and the names the text holds – the inputs that are required, the
 * action that is not offered, or the key of no question – so the board's page can say it in its own language.
 */
export class BoardAnswerRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: BoardAnswerRefusalReason,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'BoardAnswerRefused';
  }
}

/** What the user sent from the board: the action they clicked, the surface's data at the click, and when the question they saw was asked. */
export interface SentBoardAnswer {
  action: string;
  data: Record<string, unknown>;
  /** The `asked_at` of the question as the page drew it; another one means the agent asked again since. */
  askedAt: string;
}

/**
 * Answer a board question (CMD-AnswerBoardQuestion): the question answered – with the answer and its time beside it –
 * with the action, its context resolved
 * against the data, the data, and when (EVT-BoardQuestionAnswered). Refused with BoardAnswerRefused, and nothing to
 * write (EVT-BoardAnswerRefused), when the question is not open, was asked again since the page drew it, the action is not one of its surface's, or a
 * `required` check of the surface fails on the data – each failing input named.
 */
export function answerBoardQuestion(
  question: BoardQuestion,
  sent: SentBoardAnswer,
  now: Date,
): { question: BoardQuestion; answer: BoardAnswer; answeredAt: string } {
  refuseUnlessOpen(question, sent.askedAt);
  const components = surfaceComponents(question.surface);
  const action = surfaceActions(components).find((offered) => offered.name === sent.action);
  if (action === undefined) throw new BoardAnswerRefused(`This question has no action "${sent.action}".`, 'no-action', [sent.action]);
  const missing = [...new Set(failingSurfaceChecks(components, sent.data).map((check) => check.name))];
  if (missing.length > 0) throw new BoardAnswerRefused(missing.map((name) => `${name} is required.`).join(' '), 'required', missing);
  const answer: BoardAnswer = { action: action.name, context: resolveActionContext(action.context, sent.data), data: sent.data };
  const answeredAt = now.toISOString();
  return { question: { ...question, status: 'answered', answer, answered_at: answeredAt }, answer, answeredAt };
}

/**
 * Refuse a click on a question that is no longer the open one the page drew (EVT-BoardAnswerRefused): answered and
 * dismissed are final, and a question the agent asked again since – another `asked_at` than `shownAskedAt` – has a
 * surface the user never saw.
 */
export function refuseUnlessOpen(question: BoardQuestion, shownAskedAt: string | undefined): void {
  if (question.status === 'answered') throw new BoardAnswerRefused('This question was already answered.', 'answered');
  if (question.status === 'dismissed') throw new BoardAnswerRefused('This question was dismissed.', 'dismissed');
  if (shownAskedAt !== question.asked_at) {
    throw new BoardAnswerRefused('The question changed since it was shown. Refresh and answer again.', 'changed');
  }
}

/**
 * Dismiss a board question (CMD-DismissBoardQuestion): the question dismissed, with when beside it
 * (EVT-BoardQuestionDismissed). Refused with BoardAnswerRefused, and nothing to write (EVT-BoardAnswerRefused), when
 * the question was already answered or dismissed, or was asked again since the page drew it (`shownAskedAt`).
 */
export function dismissBoardQuestion(question: BoardQuestion, shownAskedAt: string | undefined, now: Date): { question: BoardQuestion; dismissedAt: string } {
  refuseUnlessOpen(question, shownAskedAt);
  const dismissedAt = now.toISOString();
  return { question: { ...question, status: 'dismissed', dismissed_at: dismissedAt }, dismissedAt };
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
