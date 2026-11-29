#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook, after every tool step of the main session.
 *
 * A review round the user sends from the board while a session runs reaches it here: when an open round exists that
 * this workspace has not announced yet, the hook prints one `additionalContext` line per such round. Each round is
 * claimed by creating its marker `.claude/state/announced-rounds/<slug>/<NNN>` exclusively, so parallel tool steps
 * announce it once. A subagent's tool step (the payload has an `agent_id`) announces nothing. Plain file reads only:
 * it runs after every tool step and stays far below 100 ms. It never fails a tool step: any error ends in exit 0
 * without output.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROUND = /^(\d{3,})\.json$/;
/** A project folder name as `new` writes it (ProjectConfigSchema's slug). */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
/** A render's file name in renders/. */
const VIDEO = /^[\w.-]+\.mp4$/;

function readStdin() {
  return new Promise((resolvePromise) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolvePromise(data));
    process.stdin.on('error', () => resolvePromise(''));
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

const markerDir = (workspace, project) => join(workspace, '.claude', 'state', 'announced-rounds', project);

/** The context line of one open round; nothing from the round but its source and a plain render name. */
function line(project, number, round) {
  const from = !round
    ? ' (its file cannot be read)'
    : round.source === 'contact-sheet'
      ? ' from the contact sheet'
      : typeof round.video === 'string' && VIDEO.test(round.video)
        ? ` on ${round.video}`
        : ' on a render';
  return `Review round ${number} of ${project}${from} is open: answer it after your current step, as /video-next describes.`;
}

/** Claim a round for this process: true when its marker did not exist and this process created it. */
function claim(workspace, project, name) {
  mkdirSync(markerDir(workspace, project), { recursive: true });
  try {
    closeSync(openSync(join(markerDir(workspace, project), name), 'wx'));
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  }
}

/** Announce the open rounds this workspace has not announced yet; returns the lines of the rounds this process claimed. */
export function announce(workspace, payload) {
  if (payload?.agent_id) return [];
  const projectsDir = join(workspace, 'projects');
  if (!existsSync(projectsDir)) return [];
  const lines = [];
  for (const project of readdirSync(projectsDir).sort()) {
    if (!SLUG.test(project)) continue;
    const dir = join(projectsDir, project, 'review', 'rounds');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const match = ROUND.exec(name);
      if (!match) continue;
      // An announced round is skipped before its files are read.
      if (existsSync(join(markerDir(workspace, project), match[1]))) continue;
      const round = readJson(join(dir, name));
      if (!isOpen(round, readJson(join(dir, `${match[1]}.replies.json`)))) continue;
      if (claim(workspace, project, match[1])) lines.push(line(project, Number(match[1]), round));
    }
  }
  return lines;
}

async function main() {
  try {
    const payload = JSON.parse(await readStdin());
    const lines = announce(process.env.CLAUDE_PROJECT_DIR || process.cwd(), payload);
    if (lines.length) {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: lines.join('\n') } })}\n`);
    }
  } catch {
    // A hook that fails must not disturb the tool step; the next one tries again.
  }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
