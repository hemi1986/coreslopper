#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook, after every tool step of the main session.
 *
 * A review round the user sends from the board while a session runs reaches it here: when an open round exists that
 * this workspace has not announced yet, the hook prints one `additionalContext` line per such round and records it
 * in `.claude/state/announced-rounds.json`, so each round is announced once. A subagent's tool step (the payload has
 * an `agent_id`) announces nothing. Plain file reads only: it runs after every tool step and stays far below 100 ms.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROUND = /^(\d{3,})\.json$/;

function readStdin() {
  return new Promise((resolvePromise) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolvePromise(data));
  });
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/** A round is open until a replies file answers every one of its notes; an unreadable round counts as open. */
function isOpen(round, replies) {
  if (!replies || !Array.isArray(replies.notes) || !round || !Array.isArray(round.notes)) return true;
  const answered = new Set(replies.notes.map((note) => note?.id));
  return !round.notes.every((note) => answered.has(note?.id));
}

/** Every open round of every project: `{ project, round, line }`. */
export function openRounds(workspace) {
  const projectsDir = join(workspace, 'projects');
  if (!existsSync(projectsDir)) return [];
  const found = [];
  for (const project of readdirSync(projectsDir).sort()) {
    const dir = join(projectsDir, project, 'review', 'rounds');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const match = ROUND.exec(name);
      if (!match) continue;
      const number = Number(match[1]);
      const round = readJson(join(dir, name));
      if (!isOpen(round, readJson(join(dir, `${match[1]}.replies.json`)))) continue;
      const from = !round
        ? ' (its file cannot be read)'
        : round.source === 'contact-sheet'
          ? ' from the contact sheet'
          : typeof round.video === 'string'
            ? ` on ${round.video}`
            : '';
      found.push({ project, round: number, line: `Review round ${number} of ${project}${from} is open: answer it after your current step, as /video-next describes.` });
    }
  }
  return found;
}

/** The record of announced rounds; an unreadable record is empty, so its rounds are announced again. */
function readRecord(path) {
  const record = readJson(path);
  return record && typeof record.announced === 'object' && record.announced !== null ? record : { version: 1, announced: {} };
}

/** Announce the open rounds this workspace has not announced yet; returns the lines and records them. */
export function announce(workspace, payload) {
  if (payload?.agent_id) return [];
  const open = openRounds(workspace);
  if (!open.length) return [];
  const path = join(workspace, '.claude', 'state', 'announced-rounds.json');
  const record = readRecord(path);
  const fresh = open.filter(({ project, round }) => !(Array.isArray(record.announced[project]) && record.announced[project].includes(round)));
  if (!fresh.length) return [];
  for (const { project, round } of fresh) {
    const list = Array.isArray(record.announced[project]) ? record.announced[project] : [];
    record.announced[project] = [...list, round].sort((a, b) => a - b);
  }
  mkdirSync(join(workspace, '.claude', 'state'), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(temporary, path);
  return fresh.map(({ line }) => line);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let payload;
  try {
    payload = JSON.parse(await readStdin());
  } catch {
    process.exit(0);
  }
  try {
    const lines = announce(process.env.CLAUDE_PROJECT_DIR ?? process.cwd(), payload);
    if (lines.length) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: lines.join('\n') } }));
    }
  } catch {
    // A hook that fails must not disturb the tool step; the next one tries again.
  }
  process.exit(0);
}
