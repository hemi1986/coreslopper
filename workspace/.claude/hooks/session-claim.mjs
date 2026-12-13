#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook, after every tool step of a session (CMD-RecordTerminalActivity, ST-173).
 *
 * One live agent session works on a project or series (ADR 0069). A terminal session holds the project's session claim
 * while its last tool use there is younger than 10 minutes; the board reads the claim from the workspace's cache
 * (`.cache/agent-sessions/<slug>.json`, the file a hosted session's claim lives in) and starts no second session on it.
 *
 * The hook reads which project a tool step touched: a file path under `projects/<slug>/` or a command that names
 * `projects/<slug>`. A step that names none records nothing; one that names several records each.
 * - No live claim, or the session's own: the claim is written (origin `terminal`, the session, the last activity now).
 *   A hosted session's own steps keep its own claim as it is.
 * - Another session's live claim: the claim stays, and the agent is told once in 5 minutes per session and project to stop
 *   and tell the user. The hook never blocks a tool step; a subagent's step is never told, as a helper cannot stop the user.
 * - The headless review runs (art director, opening judge; `CORESLOPPER_HEADLESS_REVIEW` is set) claim nothing.
 * It never fails a tool step: any error ends in exit 0 without output. Plain file reads and one small write: it runs after
 * every tool step and stays far below 100 ms. The claim's shape is `SessionClaimSchema` (`packages/core/src/agent-session.ts`);
 * this file stays free of imports because it runs in any workspace without the repository's packages.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A terminal session's claim is live while its last activity is younger than this (`TERMINAL_CLAIM_MINUTES` in core). */
export const TERMINAL_CLAIM_MINUTES = 10;
/** A session is told about a project's other session at most once in this many minutes. */
export const WARN_INTERVAL_MINUTES = 5;
/** The environment variable the headless review runs set (`packages/cli/src/claude-agent.ts`). */
export const HEADLESS_ENV = 'CORESLOPPER_HEADLESS_REVIEW';

/** A project or series folder name as `new` writes it. */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
/** Claude Code's session id; anything else never becomes part of a file name. */
const SESSION = /^[\w-]{1,128}$/;
/** The fields of a tool's input that hold a file or folder. */
const PATH_FIELDS = ['file_path', 'notebook_path', 'path'];
/**
 * `projects/<slug>` in a command: bare, after `./`, or after the workspace's own absolute path (checked afterwards). The
 * match starts at a space, quote or operator, so `other/projects/x` and `../projects/x` name no project here.
 */
const NAMED = /(?:^|[^\w./-])(\.\/|\/[^\s'"`;|&()<>]*\/)?projects\/([a-z0-9][a-z0-9-]*)(?=$|[\s/'"`;|&()<>\\])/g;

const MINUTE = 60_000;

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

/** The workspace's own spellings: its path and, where a link leads elsewhere, its real path. */
function roots(workspace) {
  const found = [resolve(workspace)];
  try {
    const real = realpathSync(workspace);
    if (!found.includes(real)) found.push(real);
  } catch {
    // The workspace is gone; nothing will match.
  }
  return found;
}

/** The slug of `projects/<slug>` a path lies in or at, or undefined. */
function slugOfPath(spellings, cwd, path) {
  const absolute = resolve(cwd, path);
  for (const root of spellings) {
    const parts = relative(root, absolute).split(sep);
    if (parts[0] === 'projects' && parts[1] !== undefined && SLUG.test(parts[1])) return parts[1];
  }
  return undefined;
}

/** The projects and series a tool step touched, in the order the input names them, each once; only folders that exist. */
export function projectsTouched(workspace, payload) {
  const input = payload?.tool_input;
  if (!input || typeof input !== 'object') return [];
  const spellings = roots(workspace);
  const cwd = typeof payload.cwd === 'string' && payload.cwd !== '' ? payload.cwd : workspace;
  const slugs = [];
  const add = (slug) => {
    if (slug !== undefined && !slugs.includes(slug) && existsSync(join(workspace, 'projects', slug))) slugs.push(slug);
  };
  for (const field of PATH_FIELDS) if (typeof input[field] === 'string' && input[field] !== '') add(slugOfPath(spellings, cwd, input[field]));
  if (typeof input.command === 'string') {
    for (const match of input.command.matchAll(NAMED)) {
      const prefix = match[1];
      // An absolute prefix counts only when it is this workspace's own `…/projects`.
      if (prefix !== undefined && prefix !== './' && !spellings.some((root) => prefix === `${root}/`)) continue;
      add(match[2]);
    }
  }
  return slugs;
}

const claimPath = (workspace, slug) => join(workspace, '.cache', 'agent-sessions', `${slug}.json`);
const warningPath = (workspace, slug, session) => join(workspace, '.cache', 'agent-session-warnings', slug, session);

/** The clock time of an instant as the board shows it: `14:02`, in the computer's zone. */
function clock(at) {
  const date = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Whether a process runs (signal 0): another user's process still counts. */
function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/** When a process started: field 22 of `/proc/<pid>/stat`, where the platform has it (as the board writes `pidStart`). */
function processStart(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const start = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19];
    return start !== undefined && /^\d+$/.test(start) ? start : undefined;
  } catch {
    return undefined;
  }
}

/** A claim file that says what a claim must say, else undefined (an unreadable claim holds nobody). */
function readClaim(workspace, slug) {
  const claim = readJson(claimPath(workspace, slug));
  if (!claim || typeof claim !== 'object' || (claim.origin !== 'board' && claim.origin !== 'terminal')) return undefined;
  if (typeof claim.since !== 'string' || Number.isNaN(Date.parse(claim.since))) return undefined;
  return claim;
}

/**
 * Whether a claim is live: a terminal session's while its last activity is younger than 10 minutes; a hosted session's while
 * the board's Claude Code process runs – the pid it wrote, started when it says (else the pid was reused).
 */
function isLive(claim, now) {
  if (claim.origin === 'terminal') {
    const last = Date.parse(typeof claim.lastActivity === 'string' ? claim.lastActivity : claim.since);
    return Number.isNaN(last) || Math.floor(Math.max(0, now.getTime() - last) / MINUTE) < TERMINAL_CLAIM_MINUTES;
  }
  if (!Number.isInteger(claim.pid) || claim.pid <= 0 || !processRuns(claim.pid)) return false;
  const started = typeof claim.pidStart === 'string' ? processStart(claim.pid) : undefined;
  return started === undefined || started === claim.pidStart;
}

/** Write the claim in one step: a temporary file the board's scan ignores, then the rename. */
function writeClaim(workspace, slug, claim) {
  const path = claimPath(workspace, slug);
  mkdirSync(join(workspace, '.cache', 'agent-sessions'), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(claim, null, 2)}\n`);
  renameSync(temporary, path);
}

/**
 * Whether this session may be told about the project's other session now: the first time, and again once 5 minutes have
 * passed. The marker is created exclusively, so parallel tool steps tell it once. It records when and who held the claim
 * (EVT-SecondSessionWarned).
 */
function mayWarn(workspace, slug, session, holder, now) {
  const path = warningPath(workspace, slug, session);
  mkdirSync(join(workspace, '.cache', 'agent-session-warnings', slug), { recursive: true });
  const record = `${JSON.stringify({ warnedAt: now.toISOString(), claimHolder: holder.session ?? holder.origin })}\n`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      try {
        writeFileSync(fd, record);
      } finally {
        closeSync(fd);
      }
      return true;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
    const last = Date.parse(readJson(path)?.warnedAt ?? '');
    if (!Number.isNaN(last) && now.getTime() - last < WARN_INTERVAL_MINUTES * MINUTE) return false;
    rmSync(path, { force: true });
  }
  return false;
}

const warning = (slug, holder) =>
  `A ${holder.origin === 'board' ? 'board' : 'terminal'} session is working on projects/${slug} (since ${clock(holder.since)}). Stop and tell the user: two sessions on one project overwrite each other.`;

/**
 * Record one tool step. Returns the slugs whose claim this session now holds and the warnings to print; a headless review
 * run, a payload without a session and a step that names no project give neither.
 */
export function record(workspace, payload, { now = new Date(), env = process.env } = {}) {
  const none = { claimed: [], warnings: [] };
  if (env[HEADLESS_ENV]) return none;
  const session = payload?.session_id;
  if (typeof session !== 'string' || !SESSION.test(session)) return none;
  const claimed = [];
  const warnings = [];
  for (const slug of projectsTouched(workspace, payload)) {
    const current = readClaim(workspace, slug);
    const holder = current && isLive(current, now) ? current : undefined;
    if (holder && holder.session !== session) {
      // Another session's live claim stays as it is; a helper of a session is not the one to stop the user.
      if (!payload.agent_id && mayWarn(workspace, slug, session, holder, now)) warnings.push(warning(slug, holder));
      continue;
    }
    // A hosted session's own step keeps its own claim.
    if (holder?.origin === 'board') continue;
    writeClaim(workspace, slug, { project: slug, origin: 'terminal', session, since: holder?.since ?? now.toISOString(), lastActivity: now.toISOString() });
    claimed.push(slug);
  }
  return { claimed, warnings };
}

async function main() {
  try {
    const payload = JSON.parse(await readStdin());
    const { warnings } = record(process.env.CLAUDE_PROJECT_DIR || process.cwd(), payload);
    if (warnings.length) {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: warnings.join('\n') } })}\n`);
    }
  } catch {
    // A hook that fails must not disturb the tool step; the next one tries again.
  }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
