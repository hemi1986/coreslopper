import { spawn } from 'node:child_process';
import { ValidationError } from '@coreslopper/core';

/**
 * The headless runs of the review agents: `claude -p --agent <agent>` in its own context, and the
 * unwrapping of its `--output-format json` output. Shared by the art director's image review and the
 * opening judge.
 */

/**
 * Set in the environment of every headless review run: the workspace's session hook (`session-claim.mjs`, ST-173) claims no
 * project for such a run and never warns it – the review runs are no agent sessions (AGG-AgentSession).
 */
export const HEADLESS_REVIEW_ENV = 'CORESLOPPER_HEADLESS_REVIEW';

export interface ClaudeRunnerOptions {
  /** The agent to run headless. */
  agent: string;
  /** What failed messages call the run, e.g. "Art-director review". */
  label: string;
  /** The JSON schema of the structured answer; absent asks for plain text. */
  schema?: object;
  /** The tools the agent may use; default reading plus Bash. */
  tools?: string;
}

/** `claude -p --agent <agent>` in its own context: one prompt in, the raw output of the run back. */
export function claudeRunner(cwd: string, extraDirs: string[], options: ClaudeRunnerOptions): (prompt: string) => Promise<string> {
  const { agent, label, schema, tools = 'Read,Glob,Grep,Bash' } = options;
  return (prompt) =>
    new Promise((resolvePromise, reject) => {
      const bin = process.env.CORESLOPPER_CLAUDE_BIN ?? 'claude';
      const child = spawn(
        bin,
        [
          '-p',
          prompt,
          '--agent',
          agent,
          '--output-format',
          'json',
          ...(schema ? ['--json-schema', JSON.stringify(schema)] : []),
          '--allowedTools',
          tools,
          ...extraDirs.flatMap((dir) => ['--add-dir', dir]),
        ],
        { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, [HEADLESS_REVIEW_ENV]: '1' } },
      );
      let out = '';
      let err = '';
      const timeoutMs = Number(process.env.CORESLOPPER_REVIEW_TIMEOUT_MS ?? 10 * 60_000);
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new ValidationError(`${label} timed out after ${Math.round(timeoutMs / 1000)} s.`));
      }, timeoutMs);
      child.stdout.on('data', (chunk) => (out += chunk));
      child.stderr.on('data', (chunk) => (err += chunk));
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(new ValidationError(`Could not start "${bin}" for the ${label.toLowerCase()}: ${error.message}`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out.trim()) reject(new ValidationError(`${label} exited ${code}: ${err.slice(0, 300)}`));
        else resolvePromise(out);
      });
    });
}

/** The parsed `claude -p --output-format json` output, and its text; a failed run throws. Plain text passes through. */
export function claudeOutput(raw: string, label: string): { record?: Record<string, unknown>; text: string } {
  let payload: unknown = raw;
  try {
    payload = JSON.parse(raw);
  } catch {
    // plain text output
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (record.is_error === true) throw new ValidationError(`${label} failed: ${String(record.result ?? 'unknown error')}`);
    return { record, text: typeof record.result === 'string' ? record.result : String(raw) };
  }
  return { text: String(payload) };
}
