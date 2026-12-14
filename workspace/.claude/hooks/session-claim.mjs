#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook, after every tool step of a session (CMD-RecordTerminalActivity, ST-173).
 *
 * One live agent session works on a project or series (ADR 0069). A terminal session holds the project's session claim
 * while its last tool use there is younger than 10 minutes; the board reads the claim from the workspace's cache
 * (`.cache/agent-sessions/<slug>.json`, the file a hosted session's claim lives in) and starts no second session on it.
 *
 * The hook reads which project a tool step touched: a file path under `projects/<slug>/`, a command that names
 * `projects/<slug>`, or a command that runs in a folder under it (the step's `cwd`). A step that names none records
 * nothing; one that names several records each. The spelling is the file system's, the claim's name the folder's: on a
 * case-insensitive disk `projects/Demo-Song` reaches the folder `demo-song` and claims it under that name, and so does the
 * workspace's own path in another case, as long as that spelling leads to the workspace folder itself.
 * - No live claim, or the session's own: the claim is written (origin `terminal`, the session, the last activity now).
 *   A hosted session's own steps keep its own claim as it is.
 * - Another session's live claim: the claim stays, and the agent is told once in 5 minutes per session and project to stop
 *   and tell the user. The hook never blocks a tool step; a subagent's step is never told, as a helper cannot stop the user.
 * - The headless review runs (art director, opening judge; `CORESLOPPER_HEADLESS_REVIEW` is set) claim nothing.
 *
 * It also tells a terminal session the answers nobody waited for (CMD-AnnounceBoardAnswer, ST-175): a board question of a
 * project whose live claim this session holds, answered or dismissed at least 5 seconds ago and not delivered yet, is printed
 * once as a line and recorded as delivered (`delivered_to: hook`), under the project's question lock. A hosted session's
 * answers are the board's to send; a subagent's step and a headless review run are told nothing.
 * It never fails a tool step: any error ends in exit 0 without output. Plain file reads and one small write: it runs after
 * every tool step and stays far below 100 ms. The claim's shape is `SessionClaimSchema` (`packages/core/src/agent-session.ts`);
 * this file stays free of imports because it runs in any workspace without the repository's packages.
 */
import { closeSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** A terminal session's claim is live while its last activity is younger than this (`TERMINAL_CLAIM_MINUTES` in core). */
export const TERMINAL_CLAIM_MINUTES = 10;
/** A session is told about a project's other session at most once in this many minutes. */
export const WARN_INTERVAL_MINUTES = 5;
/** The environment variable the headless review runs set (`packages/cli/src/claude-agent.ts`). */
export const HEADLESS_ENV = 'CORESLOPPER_HEADLESS_REVIEW';

/**
 * An answer or dismissal is announced once it is this old (`BOARD_ANSWER_ANNOUNCE_AFTER_MS` in core): an ask call that waits
 * for it reads it once a second and delivers it before.
 */
export const ANNOUNCE_AFTER_MS = 5_000;
/** A question lock older than this is a dead holder's (`withFileLock` in the CLI). */
const LOCK_STALE_MS = 60_000;
/** The largest question file the board reads (`QUESTION_FILE_MAX` of the board): twice a surface's 256 KB. */
const QUESTION_FILE_MAX = 512 * 1024;
/** A board question's key, the name of its file in `review/questions/`. */
const QUESTION_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;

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
const NAMED = /(?:^|[^\w./-])(\.\/|\/[^\s'"`;|&()<>]*\/)?(projects)\/([a-z0-9][a-z0-9-]*)(?=$|[\s/'"`;|&()<>\\])/gi;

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

/**
 * The folder name of a project or series a step reached by the spelling `name` under `<directory>/` of the workspace, or
 * undefined: the folder must exist by that spelling (so `Projects/x` counts only on a disk that does not tell the case),
 * and its name is the entry of `projects/` that equals it – exactly, else ignoring the case when only one entry does – and
 * is a slug. The claim is kept under that name, whatever the spelling was.
 */
function canonicalSlug(workspace, directory, name, exists) {
  if (!exists(join(workspace, directory, name))) return undefined;
  let entries;
  try {
    entries = readdirSync(join(workspace, 'projects'));
  } catch {
    return undefined;
  }
  const lower = name.toLowerCase();
  const alike = entries.filter((entry) => entry.toLowerCase() === lower);
  const found = entries.includes(name) ? name : alike.length === 1 ? alike[0] : undefined;
  return found !== undefined && SLUG.test(found) ? found : undefined;
}

/** Whether two paths are one folder on disk (device and inode), whatever their spelling. */
export function sameFolderOnDisk(a, b) {
  try {
    const one = statSync(a, { bigint: true });
    const two = statSync(b, { bigint: true });
    return one.isDirectory() && one.dev === two.dev && one.ino === two.ino;
  } catch {
    return false;
  }
}

/** A folder name as a disk that ignores the case and the Unicode normalisation compares it. */
const fold = (name) => name.normalize('NFC').toLowerCase();

/**
 * Whether the folder `spelled` is the workspace: one of its own spellings, or another spelling the disk leads to the very
 * workspace folder (device and inode) – another case, another Unicode normalisation. Only a folder whose name folds to the
 * workspace's is asked, so the disk is consulted rarely.
 */
function isWorkspace(spellings, spelled, sameFolder) {
  if (spellings.includes(spelled)) return true;
  return spellings.some((root) => fold(basename(spelled)) === fold(basename(root)) && sameFolder(spelled, root));
}

/** The path's segments below the workspace, however the workspace's own path is spelled, or undefined outside it. */
function segmentsBelow(spellings, absolute, sameFolder) {
  for (const root of spellings) {
    const inside = relative(root, absolute);
    const outside = inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside);
    if (!outside) return inside.split(sep);
  }
  // Another spelling of the workspace: find it among the path's folders, nearest first.
  const below = [];
  for (let folder = absolute, parent = dirname(folder); parent !== folder; folder = parent, parent = dirname(folder)) {
    if (below.length > 0 && isWorkspace(spellings, folder, sameFolder)) return below.reverse();
    below.push(basename(folder));
  }
  return undefined;
}

/** The project a path lies in or at, as `canonicalSlug` names it, or undefined. */
function slugOfPath(workspace, spellings, cwd, path, exists, sameFolder) {
  const parts = segmentsBelow(spellings, resolve(cwd, path), sameFolder);
  if (parts?.[0]?.toLowerCase() === 'projects' && parts[1] !== undefined && parts[1] !== '') return canonicalSlug(workspace, parts[0], parts[1], exists);
  return undefined;
}

/**
 * The projects and series a tool step touched, in the order the input names them, each once; only folders that exist. A path
 * field and a command name them; so does the folder a command runs in (`cwd`), since a session that did `cd projects/<slug>`
 * works there with relative paths.
 */
export function projectsTouched(workspace, payload, exists = existsSync, sameFolder = sameFolderOnDisk) {
  const input = payload?.tool_input;
  if (!input || typeof input !== 'object') return [];
  const spellings = roots(workspace);
  const cwd = typeof payload.cwd === 'string' && payload.cwd !== '' ? payload.cwd : workspace;
  const slugs = [];
  const add = (slug) => {
    if (slug !== undefined && !slugs.includes(slug)) slugs.push(slug);
  };
  for (const field of PATH_FIELDS) if (typeof input[field] === 'string' && input[field] !== '') add(slugOfPath(workspace, spellings, cwd, input[field], exists, sameFolder));
  if (typeof input.command === 'string') {
    for (const match of input.command.matchAll(NAMED)) {
      const prefix = match[1];
      // An absolute prefix counts only when it is this workspace's own `…/projects`, in whatever spelling the disk accepts.
      if (prefix !== undefined && prefix !== './' && !isWorkspace(spellings, resolve(prefix), sameFolder)) continue;
      add(canonicalSlug(workspace, match[2], match[3], exists));
    }
    add(slugOfPath(workspace, spellings, cwd, '.', exists, sameFolder));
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

/** An instant as the board's schema reads it: an ISO 8601 date and time with a zone (`datetime({ offset: true })`). */
const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
const instant = (value) => typeof value === 'string' && INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const count = (value) => Number.isInteger(value) && value > 0;
const text = (value) => typeof value === 'string' && value !== '';

/**
 * A claim file that says what `SessionClaimSchema` says, else undefined: a claim the board cannot read holds nobody there,
 * so it holds nobody here.
 */
function readClaim(workspace, slug) {
  const claim = readJson(claimPath(workspace, slug));
  if (!claim || typeof claim !== 'object' || Array.isArray(claim)) return undefined;
  if (!text(claim.project) || (claim.origin !== 'board' && claim.origin !== 'terminal') || !instant(claim.since)) return undefined;
  if (claim.session !== undefined && claim.session !== null && !text(claim.session)) return undefined;
  if (claim.lastActivity !== undefined && !instant(claim.lastActivity)) return undefined;
  if ((claim.pid !== undefined && !count(claim.pid)) || (claim.board !== undefined && !count(claim.board)) || (claim.waiting !== undefined && !count(claim.waiting))) return undefined;
  if (claim.pidStart !== undefined && !text(claim.pidStart)) return undefined;
  return claim;
}

/**
 * Whether a claim is live, as the board decides it (`claimLive` of core and `otherBoardRuns` of the agent host): a terminal
 * session's while its last activity – else its start – is younger than 10 whole minutes; a hosted session's while the Claude
 * Code process of a board runs – the pid it wrote together with the board's, started when `pidStart` says (else the pid was
 * reused).
 */
export function isLive(claim, now) {
  if (claim.origin === 'terminal') {
    const last = Date.parse(claim.lastActivity ?? claim.since);
    return Math.floor(Math.max(0, now.getTime() - last) / MINUTE) < TERMINAL_CLAIM_MINUTES;
  }
  if (claim.board === undefined || claim.pid === undefined || !processRuns(claim.pid)) return false;
  const started = claim.pidStart === undefined ? undefined : processStart(claim.pid);
  return started === undefined || started === claim.pidStart;
}

/** The slug's claim while it is live, else undefined. */
export function liveClaim(workspace, slug, now) {
  const claim = readClaim(workspace, slug);
  return claim && isLive(claim, now) ? claim : undefined;
}

/**
 * Write the claim in one step: a temporary file the board's scan ignores, then the rename. Right before the rename the claim is
 * read again: when the board (or another terminal) has taken the project in the meantime, nothing is written. Returns whether
 * it wrote. The temporary file never stays.
 */
function writeClaim(workspace, slug, claim, now, beforeRename) {
  const path = claimPath(workspace, slug);
  mkdirSync(join(workspace, '.cache', 'agent-sessions'), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(claim, null, 2)}\n`);
    beforeRename?.();
    const taken = liveClaim(workspace, slug, now);
    if (taken && (taken.session !== claim.session || taken.origin === 'board')) return false;
    renameSync(temporary, path);
    return true;
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * Whether this session may be told about the project's other session now: the first time, and again once 5 minutes have
 * passed. The marker is created exclusively, so parallel tool steps tell it once. It records when and who held the claim
 * (EVT-SecondSessionWarned).
 */
function mayWarn(workspace, slug, session, holder, now) {
  const path = warningPath(workspace, slug, session);
  mkdirSync(join(workspace, '.cache', 'agent-session-warnings', slug), { recursive: true });
  const create = () => {
    const fd = openSync(path, 'wx');
    try {
      writeFileSync(fd, `${JSON.stringify({ warnedAt: now.toISOString(), claimHolder: holder.session ?? holder.origin })}\n`);
    } finally {
      closeSync(fd);
    }
  };
  try {
    create();
    return true;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  // A marker that is empty (its creator has not written it yet) or unreadable is fresh, unless its file is older than the interval.
  const fresh = (file) => {
    const warnedAt = Date.parse(readJson(file)?.warnedAt ?? '');
    const last = Number.isNaN(warnedAt) ? statSync(file, { throwIfNoEntry: false })?.mtimeMs : warnedAt;
    const reference = Number.isNaN(warnedAt) ? Date.now() : now.getTime();
    return last === undefined || reference - last < WARN_INTERVAL_MINUTES * MINUTE;
  };
  if (fresh(path)) return false;
  // A stale marker is moved aside: only the step whose rename succeeds goes on. When what it moved is fresh after all – a
  // parallel step replaced the stale marker in between – it is put back and this step tells nothing. This narrows the race
  // to a third step that finds no marker at all in that instant; a second identical warning is the worst it can do.
  const stale = `${path}.stale-${process.pid}`;
  try {
    renameSync(path, stale);
  } catch {
    return false;
  }
  try {
    if (fresh(stale)) {
      try {
        linkSync(stale, path);
      } catch {
        // Another step has put a marker there, or the disk has no hard links (exFAT, FAT, some shares): either way it tells nothing.
      }
      return false;
    }
    create();
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  } finally {
    rmSync(stale, { force: true });
  }
}

const warning = (slug, holder) =>
  `A ${holder.origin === 'board' ? 'board' : 'terminal'} session is working on projects/${slug} (since ${clock(holder.since)}). Stop and tell the user: two sessions on one project overwrite each other.`;

/**
 * Record one tool step (`exists`, `sameFolder` and `beforeRename` are seams of the tests: a disk that ignores the case, and the moment between
 * writing the temporary file and renaming it). Returns the slugs whose claim this session now holds and the warnings to print; a headless review
 * run, a payload without a session and a step that names no project give neither.
 */
export function record(workspace, payload, { now = new Date(), env = process.env, exists = existsSync, sameFolder = sameFolderOnDisk, beforeRename } = {}) {
  const none = { claimed: [], warnings: [] };
  if (env[HEADLESS_ENV]) return none;
  const session = payload?.session_id;
  if (typeof session !== 'string' || !SESSION.test(session)) return none;
  const claimed = [];
  const warnings = [];
  for (const slug of projectsTouched(workspace, payload, exists, sameFolder)) {
    const holder = liveClaim(workspace, slug, now);
    // A board claim's session is written when Claude Code reports it (`system/init`), before its first tool step can run, so a
    // hosted session's own step finds its id here; a claim without one is no session this step could be.
    if (holder && holder.session !== session) {
      // Another session's live claim stays as it is; a helper of a session is not the one to stop the user.
      if (!payload.agent_id && mayWarn(workspace, slug, session, holder, now)) warnings.push(warning(slug, holder));
      continue;
    }
    // A hosted session's own step keeps its own claim.
    if (holder?.origin === 'board') continue;
    if (writeClaim(workspace, slug, { project: slug, origin: 'terminal', session, since: holder?.since ?? now.toISOString(), lastActivity: now.toISOString() }, now, beforeRename)) claimed.push(slug);
  }
  return { claimed, warnings };
}

/** The projects and series whose live claim this terminal session holds. */
function heldProjects(workspace, session, now) {
  let names;
  try {
    names = readdirSync(join(workspace, '.cache', 'agent-sessions'));
  } catch {
    return [];
  }
  const held = [];
  for (const name of names.sort()) {
    if (!name.endsWith('.json') || name.endsWith('.conversation.json')) continue;
    const slug = name.slice(0, -'.json'.length);
    if (!SLUG.test(slug)) continue;
    const claim = readClaim(workspace, slug);
    if (claim?.origin === 'terminal' && claim.session === session && isLive(claim, now)) held.push(slug);
  }
  return held;
}

const plain = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The line that tells a session the answer or dismissal of a question (`boardAnswerLine` in core), when the question is one to
 * announce now: answered or dismissed at least ANNOUNCE_AFTER_MS ago, not delivered, and readable as a board question of that
 * key. Else undefined.
 */
function answerLine(question, key, now) {
  if (!plain(question) || question.key !== key || !text(question.title) || question.delivered_at !== undefined) return undefined;
  const at = question.status === 'answered' ? question.answered_at : question.status === 'dismissed' ? question.dismissed_at : undefined;
  if (!instant(at) || now.getTime() - Date.parse(at) < ANNOUNCE_AFTER_MS) return undefined;
  if (question.status === 'dismissed') return `The user dismissed the board question "${key}" (${question.title}).`;
  const answer = question.answer;
  if (!plain(answer) || !text(answer.action) || (answer.context !== undefined && !plain(answer.context))) return undefined;
  return `The user answered the board question "${key}" (${question.title}): ${answer.action} ${JSON.stringify(answer.context ?? {})}`;
}

/**
 * Run `work` under the project's question lock (`review/.questions.lock`, as the CLI and the board take it); a lock another
 * process holds is not waited for – the next tool step tries again – unless its holder died a minute ago. Returns undefined
 * when the lock was held.
 */
function withQuestionLock(dir, work) {
  const lock = join(dir, 'review', '.questions.lock');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      closeSync(openSync(lock, 'wx'));
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const modified = statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
      if (modified !== undefined && Date.now() - modified <= LOCK_STALE_MS) return undefined;
      rmSync(lock, { force: true });
      continue;
    }
    try {
      return work();
    } finally {
      rmSync(lock, { force: true });
    }
  }
  return undefined;
}

/**
 * Tell this terminal session the answers and dismissals nobody waited for on the projects whose live claim it holds
 * (CMD-AnnounceBoardAnswer): each is recorded as delivered under the question lock before its line is returned, so it is told
 * once, also across parallel tool steps. A subagent's step, a headless review run and a step without a session are told nothing.
 */
export function announceAnswers(workspace, payload, { now = new Date(), env = process.env } = {}) {
  if (env[HEADLESS_ENV] || payload?.agent_id) return [];
  const session = payload?.session_id;
  if (typeof session !== 'string' || !SESSION.test(session)) return [];
  const lines = [];
  for (const slug of heldProjects(workspace, session, now)) {
    const dir = join(workspace, 'projects', slug);
    let names;
    try {
      names = readdirSync(join(dir, 'review', 'questions'));
    } catch {
      continue;
    }
    for (const name of names.sort()) {
      const key = name.endsWith('.json') ? name.slice(0, -'.json'.length) : '';
      if (!QUESTION_KEY.test(key)) continue;
      const path = join(dir, 'review', 'questions', name);
      // Only a regular file of a question's size is read (as the board reads them); one with nothing to tell is passed without the lock.
      const info = statSync(path, { throwIfNoEntry: false });
      if (!info?.isFile() || info.size > QUESTION_FILE_MAX) continue;
      if (answerLine(readJson(path), key, now) === undefined) continue;
      const line = withQuestionLock(dir, () => {
        const question = readJson(path);
        const told = answerLine(question, key, now);
        if (told === undefined) return undefined;
        const temporary = `${path}.tmp-${process.pid}`;
        try {
          writeFileSync(temporary, `${JSON.stringify({ ...question, delivered_at: now.toISOString(), delivered_to: 'hook' }, null, 2)}\n`);
          renameSync(temporary, path);
        } finally {
          rmSync(temporary, { force: true });
        }
        return told;
      });
      if (line !== undefined) lines.push(line);
    }
  }
  return lines;
}

async function main() {
  const workspace = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const lines = [];
  let payload;
  try {
    payload = JSON.parse(await readStdin());
    lines.push(...record(workspace, payload).warnings);
  } catch {
    // A hook that fails must not disturb the tool step; the next one tries again.
  }
  try {
    if (payload !== undefined) lines.push(...announceAnswers(workspace, payload));
  } catch {
    // An answer the hook could not announce stays undelivered for the next tool step.
  }
  // The answers are recorded delivered already: the process leaves only once their line is written out.
  if (lines.length) {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: lines.join('\n') } })}\n`, () => process.exit(0));
  } else process.exit(0);
}

/** Whether this file is the program Node runs: `argv[1]` as given (a link path is fine) or as its real path, which `import.meta.url` is. */
function isMain() {
  if (!process.argv[1]) return false;
  if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) return true;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) await main();
