import { ZodError } from 'zod';
import { isRemovedProviderMessage } from './provider-table.js';

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

export class ConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ConfigError';
  }
}

/**
 * One line per issue, `path: message`. When a file names a removed provider, only those lines are kept: the other
 * issues (fields that only that provider had) follow from it and would hide what to change (ST-207).
 */
export function formatZodError(error: ZodError): string[] {
  const removed = error.issues.filter((issue) => isRemovedProviderMessage(issue.message));
  return (removed.length ? removed : error.issues).map((issue) => {
    const path = issue.path.length ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
}

export function asErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
