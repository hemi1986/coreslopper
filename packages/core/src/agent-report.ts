/**
 * Agent reports (AGG-AgentReport, ADR 0069): a surface without a question that an agent puts on a project's Agent tab,
 * kept as `review/reports/<key>.json` of its project or series. This module holds the pure rules – the file's schema,
 * the limit and what showing a report does; `packages/cli/src/agent-report.ts` does the file work.
 */
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { BOARD_QUESTION_KEY, BOARD_QUESTION_TITLE_MAX } from './board-question.js';
import type { BoardFileOwner } from './board-files.js';

/** A project or series keeps at most this many agent reports (recommendation, not reviewed by the user – delegated, 2026-12-13). */
export const AGENT_REPORT_LIMIT = 20;

/** `review/reports/<key>.json`: the key and title under the rules of a board question's. */
export const AgentReportSchema = z
  .object({
    key: z.string().regex(BOARD_QUESTION_KEY),
    title: z.string().min(1).max(BOARD_QUESTION_TITLE_MAX),
    /** The surface document as the agent wrote it: an array of A2UI messages (`validateSurface` as a report). */
    surface: z.array(z.unknown()),
    shown_at: z.string().datetime(),
  })
  .passthrough();
export type AgentReport = z.infer<typeof AgentReportSchema>;

/** What one agent-report puts on the Agent tab. */
export interface ShownReport {
  key: string;
  title: string;
  surface: unknown[];
}

/**
 * Show a report (CMD-ShowAgentReport): the report to write, new or in place of the one of its key
 * (EVT-AgentReportShown). `existingKeys` are the keys of the reports the project already has. Refused with a
 * ValidationError, and nothing to write (EVT-AgentReportRefused), when the key is new and the project already has
 * `AGENT_REPORT_LIMIT` reports.
 */
export function showAgentReport(existingKeys: readonly string[], shown: ShownReport, now: Date): AgentReport {
  if (!existingKeys.includes(shown.key) && existingKeys.length >= AGENT_REPORT_LIMIT) {
    throw new ValidationError(`This project already has ${AGENT_REPORT_LIMIT} reports. Remove one first.`);
  }
  return { key: shown.key, title: shown.title, surface: shown.surface, shown_at: now.toISOString() };
}

/** Why a report cannot be removed: the project or series has none of that key (EVT-AgentReportRemoveRefused). */
export class NoAgentReport extends ValidationError {
  readonly reason = 'no-report';
  readonly names: string[];
  constructor(key: string, scope: BoardFileOwner) {
    super(`No report "${key}" in this ${scope}.`);
    this.name = 'NoAgentReport';
    this.names = [key];
  }
}

/** What removing a report did. */
export interface RemovedReport {
  key: string;
  removedAt: string;
}

/**
 * Remove a report (CMD-RemoveAgentReport): the report to delete (EVT-AgentReportRemoved). `existingKeys` are the keys of
 * the report files the project or series has. Refused with NoAgentReport, and nothing to delete, when it has none of
 * that key.
 */
export function removeAgentReport(existingKeys: readonly string[], key: string, scope: BoardFileOwner, now: Date): RemovedReport {
  if (!existingKeys.includes(key)) throw new NoAgentReport(key, scope);
  return { key, removedAt: now.toISOString() };
}
