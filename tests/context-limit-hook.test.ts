import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const HOOK = resolve(existsSync('workspace/.claude/hooks/context-limit.mjs') ? 'workspace/.claude/hooks/context-limit.mjs' : '.claude/hooks/context-limit.mjs');
let ws: string;

beforeEach(() => {
  ws = mkdtempSync(join(tmpdir(), 'context-limit-'));
  mkdirSync(join(ws, 'session', 'subagents'), { recursive: true });
});
afterEach(() => rmSync(ws, { recursive: true, force: true }));

const answer = (tokens: number) =>
  JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 0, cache_read_input_tokens: tokens, cache_creation_input_tokens: 0, output_tokens: 0 } } });

function step(tokens: number, payload: Record<string, unknown> = {}, tail = ''): string {
  writeFileSync(join(ws, 'session', 'subagents', 'agent-a1.jsonl'), `${answer(5_000)}\n${answer(tokens)}\n${tail}`);
  const out = execFileSync('node', [HOOK], {
    input: JSON.stringify({ agent_id: 'a1', agent_type: 'stage-runner', transcript_path: join(ws, 'session.jsonl'), ...payload }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: ws },
    encoding: 'utf8',
  });
  return out ? JSON.parse(out).hookSpecificOutput.additionalContext : '';
}

describe('context-limit hook', () => {
  it('says nothing while the context is small', () => {
    expect(step(100_000)).toBe('');
  });

  it('warns once, then tells the runner to hand off, then repeats as the context grows', () => {
    expect(step(112_000)).toContain('Finish the item you are on');
    expect(step(118_000)).toBe('');
    expect(step(131_000)).toContain('Hand off now');
    expect(step(133_000)).toBe('');
    expect(step(137_000)).toContain('Hand off now');
  });

  it('finds the last answer behind a tool result larger than one read', () => {
    const large = `${JSON.stringify({ type: 'user', message: { content: 'ä'.repeat(1_500_000) } })}\n`;
    expect(step(140_000, {}, large)).toContain('140k');
  });

  it('tells other agents and the main session nothing, and survives a missing transcript', () => {
    expect(step(140_000, { agent_type: 'art-director' })).toBe('');
    expect(step(140_000, { agent_id: undefined, agent_type: undefined })).toBe('');
    expect(step(140_000, { transcript_path: '/nowhere/x.jsonl' })).toBe('');
  });
});
