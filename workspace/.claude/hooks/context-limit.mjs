#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook, after every tool step of a stage runner.
 *
 * A stage runner's context stays below 150,000 tokens. This hook reads the context size of the runner's last answer
 * from its transcript and tells the runner to hand off to a fresh one: once from WARN on, again from STOP on, and
 * then after every further REPEAT tokens. Other agents and the main session are told nothing. Only the end of the
 * transcript is read. It never fails a tool step: any error ends in exit 0 without output.
 */
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const WARN = 110_000;
export const STOP = 130_000;
export const REPEAT = 5_000;
const CHUNK = 1024 * 1024;
const MAX_READ = 16 * CHUNK;
const AGENT_ID = /^[\w-]+$/;

/** The context size of one transcript line, when it is an answer that carries its usage. */
function sizeOf(line) {
  if (!line.includes('"usage"')) return undefined;
  try {
    const entry = JSON.parse(line);
    const usage = entry.type === 'assistant' ? entry.message?.usage : undefined;
    if (!usage) return undefined;
    const sum = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens']
      .reduce((total, key) => total + (Number(usage[key]) || 0), 0);
    return sum > 0 ? sum : undefined;
  } catch {
    return undefined;
  }
}

/** The context size of the transcript's last answer, read from the end of the file. */
export function contextSize(path) {
  const file = openSync(path, 'r');
  try {
    let position = fstatSync(file).size;
    const oldest = Math.max(0, position - MAX_READ);
    let rest = Buffer.alloc(0);
    while (position > oldest) {
      const length = Math.min(CHUNK, position - oldest);
      position -= length;
      const chunk = Buffer.alloc(length);
      readSync(file, chunk, 0, length, position);
      const data = Buffer.concat([chunk, rest]);
      // The first line of the data may continue further up: keep it for the next round.
      const cut = position > 0 ? data.indexOf(10) : -1;
      if (position > 0 && cut < 0) {
        rest = data;
        continue;
      }
      const lines = data.subarray(cut + 1).toString('utf8').split('\n');
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const size = sizeOf(lines[index]);
        if (size !== undefined) return size;
      }
      rest = data.subarray(0, cut + 1);
    }
    return undefined;
  } finally {
    closeSync(file);
  }
}

/** The runner's own transcript: the payload's path when it names one, else its place beside the session's. */
function transcriptOf(payload) {
  if (typeof payload.agent_transcript_path === 'string') return payload.agent_transcript_path;
  const session = payload.transcript_path;
  if (typeof session !== 'string' || !session.endsWith('.jsonl')) return undefined;
  if (session.endsWith(`agent-${payload.agent_id}.jsonl`)) return session;
  return join(session.slice(0, -'.jsonl'.length), 'subagents', `agent-${payload.agent_id}.jsonl`);
}

/** The line for the runner, or undefined while its context is small or it was told already. */
export function contextNotice(workspace, payload) {
  if (payload?.agent_type !== 'stage-runner' || !AGENT_ID.test(payload.agent_id ?? '')) return undefined;
  const path = transcriptOf(payload);
  const size = path ? contextSize(path) : undefined;
  if (size === undefined || size < WARN) return undefined;
  const marker = join(workspace, '.claude', 'state', 'context-limit', payload.agent_id);
  let told = 0;
  try {
    told = Number(readFileSync(marker, 'utf8')) || 0;
  } catch {
    // Not told yet.
  }
  const due = told === 0 || (told < STOP && size >= STOP) || (size >= STOP && size >= told + REPEAT);
  if (!due) return undefined;
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, String(size));
  const now = `Your context holds ${Math.round(size / 1000)}k tokens; the limit is 150k.`;
  return size >= STOP
    ? `${now} Hand off now: start no new work, write the handoff file and return STATUS: handoff, as "Handoff" in your instructions describes.`
    : `${now} Finish the item you are on, then hand off as "Handoff" in your instructions describes, unless the stage is done with it.`;
}

async function main() {
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    const notice = contextNotice(process.env.CLAUDE_PROJECT_DIR || process.cwd(), payload);
    if (notice) {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notice } })}\n`);
    }
  } catch {
    // A hook that fails must not disturb the tool step; the next one tries again.
  }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
