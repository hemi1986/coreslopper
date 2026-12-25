import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentEndRefused, AgentMessageRefused, AgentSessionRefused, AgentStopRefused, PermissionDecisionRefused, containerRefusal, noLiveSessionRefusal, noSessionRefusal, notWaitingRefusal, nothingRunningRefusal, BoardAnswerRefused, NoAgentReport, ValidationError, sessionId, boardServesFile, boardPlanViewer, loadChannel, repoRoot, LIBRARY_SOUND_FILE } from '@coreslopper/core';
import { MIME, PLAN_VIEWER_POLICY, body, json, send, serveMedia } from './board-http.js';
import { workspaceFolders, type FolderOptions } from './board-folders.js';
import { workspaceIndex } from './board-index.js';
import { liveChannel, type LiveOptions } from './board-live.js';
import { thumbnails } from './board-thumbs.js';
import { CONVERSATION_KEPT, CONVERSATION_SHOWN, agentHost, type AgentHostOptions } from './agent-host.js';
import { releaseRoutes } from './release-board-routes.js';
import { gpuRoutes, type GpuRoutesOptions } from './board-gpu.js';
import type { StillsDeps } from './contact-sheet-stills.js';
import { loadEvents, loadSnapshot } from './production-watch.js';
import { editNote, reviewData, submitRound } from './board-review.js';
import { SLUG, productionDetail, productionOverview, productionSeries, projectDirs, seriesDirs } from './board-production.js';
import {
  LIBRARY_FILE_LIMITS,
  libraryTarget,
  libraryTargets,
  onlyDemoProductions,
  safeName,
  type LibraryImportOptions,
  type LibraryImportOutcome,
  type LibraryUseOptions,
  type LibraryUseOutcome,
} from './library-entry.js';

// The board: a local web page over the workspace. Its production view shows
// every project and series as the pipeline leaves them (stages, budget,
// queue, reviews, renders, the next command for Claude Code). Its release
// view shows, per platform, which file goes where, the texts to paste with
// their limits, the settings to check, and the calendar; the user ticks off
// what is posted and enters the live URL, which lands in
// review/release-status.json. The guide view reads the workspace's docs/
// (DOC_FILE). Writes come only from its own page (see
// trustedWrite): the status files, the approval, and the autopilot's retry and
// takeover marks (and, on approval of a proposed date,
// release.release_date in project.yaml), the wizard's new projects and
// references, the character library (library/characters/, ADR 0034), the
// set library (library/sets/, ADR 0052) and the sound library
// (library/sounds/, ADR 0051).

export interface BoardOptions {
  /** The workspace (or repository) root; projects live in its projects/. */
  root?: string;
  port?: number;
  host?: string;
  now?: () => Date;
  /** Lay out the texts and the microsite data again after a status change (default: release without rendering). */
  refresh?: (projectDir: string) => Promise<void>;
  /** The vast GPU routes' clients and clock (tests); the defaults are the process's `.env` and vast.ai. */
  gpu?: Omit<GpuRoutesOptions, 'root'>;
  /** The contact sheet's still renderer (tests); the default bundles the project's composition. */
  stills?: StillsDeps;
  /** The live channel's timing and file watcher (tests); the defaults compare change times every second. */
  live?: Omit<LiveOptions, 'root'>;
  /** How the state of folders on a slow mount is kept (tests). */
  folders?: FolderOptions;
  /** The hosted agent sessions' process start, binary lookup and environment (tests); the defaults start the installed Claude Code. */
  agent?: Omit<AgentHostOptions, 'root' | 'now'>;
}

/** The page's own files in ./board/. */
const PAGE_FILE = /^[a-z][a-z0-9-]*\.(js|css)$/;
/** The workspace's docs the board shows: a top-level page, or an image under docs/assets/. */
const DOC_FILE = /^([a-z][a-z0-9-]*(?:\.de)?\.md|assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|png|jpe?g|svg))$/;
const pageDir = fileURLToPath(new URL('./board/', import.meta.url));

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/**
 * Whether a write request comes from the board's own page. Any page in the
 * user's browser can send a simple POST to 127.0.0.1, and one approval posts
 * a release in public: a write needs a loopback Host (no DNS rebinding), an
 * Origin of that same host when the browser sends one, and a JSON body
 * (which a cross-site page cannot send without a preflight the board never answers).
 */
export function trustedWrite(req: Pick<IncomingMessage, 'headers'>, upload = false): string | undefined {
  const host = req.headers.host ?? '';
  if (!LOOPBACK_HOST.test(host)) return 'writes are accepted from the board on 127.0.0.1 only';
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) return 'writes are accepted from the board page only';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return 'writes are accepted from the board page only';
  // An upload is a raw file body, which a cross-site page cannot send without a preflight either; it must name its origin.
  if (upload) {
    if (origin === undefined) return 'uploads are accepted from the board page only';
    if (!/^application\/octet-stream\b/i.test(req.headers['content-type'] ?? '')) return 'uploads need content-type application/octet-stream';
    return undefined;
  }
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return 'writes need content-type application/json';
  return undefined;
}

/**
 * Whether a read that opens a stream comes from the board's own page: a loopback Host (no DNS rebinding, ADR 0049),
 * and no other site as its origin. Ordinary reads answer any Host (G-209).
 */
export function trustedRead(req: Pick<IncomingMessage, 'headers'>, what = 'the live channel'): string | undefined {
  if (!LOOPBACK_HOST.test(req.headers.host ?? '')) return `${what} is open to the board on 127.0.0.1 only`;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return `${what} is open to the board page only`;
  return undefined;
}

/**
 * Whether the request comes from the computer the board runs on: a loopback address of the connection itself, which no
 * header can forge. A write that starts a local process (an agent session, ADR 0069) needs it beyond `trustedWrite`,
 * because a board that listens beyond the loopback (`--host`) would otherwise start Claude Code for any client that
 * sends the right headers.
 */
export function loopbackPeer(req: { socket?: { remoteAddress?: string | undefined } }, what = 'agent sessions start'): string | undefined {
  const address = req.socket?.remoteAddress ?? '';
  return /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/i.test(address) ? undefined : `${what} from the computer the board runs on only`;
}

/**
 * The page's own content security policy (G-215): its scripts and styles, the board's files, and its one request
 * origin, which is the board – so the live channel reaches only the board it came from.
 */
export const PAGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** What the board's library routes need from a kind's lifecycle descriptor. */
interface LibraryRouteKind {
  /** `characters` / `sets`: the listing key and the `library/<kind>/` folder. */
  kind: 'characters' | 'sets';
  /** The entry file a file route never serves. */
  entryName: string;
  /** The roles an upload may name. */
  roles: readonly string[];
  /** The row key of a use: `character` / `set`; also the import body's field. */
  useName: string;
  entryDir: (root: string, id: string) => string;
  load: (root: string, id: string) => Promise<unknown>;
  list: (root: string) => Promise<{ entries: readonly unknown[]; errors: { id: string; error: string }[] }>;
  add: (root: string, input: never, now?: Date) => Promise<{ id: string }>;
  update: (root: string, id: string, change: never) => Promise<unknown>;
  removeFile: (root: string, id: string, name: unknown) => Promise<unknown>;
  remove: (root: string, id: string) => Promise<unknown>;
  importFrom: (root: string, sourceDir: string, options: LibraryImportOptions) => Promise<LibraryImportOutcome[]>;
  useIn: (root: string, targetDir: string, id: string, options: LibraryUseOptions) => Promise<LibraryUseOutcome>;
}

/**
 * One library's routes: the URL family, the words its refusals and results
 * use, and the two hooks where the kinds genuinely differ. The flow, the
 * status codes, the write guard and the response shapes are the same for both.
 */
interface LibraryRouteSpec {
  /** The kind module; its lifecycle descriptor drives the routes. */
  module: () => Promise<{ libraryKind: LibraryRouteKind }>;
  /** `/api/library` or `/api/sets`. */
  api: string;
  /** `/library-files/` or `/set-files/`. */
  files: string;
  /** `/api/upload/library/` or `/api/upload/sets/`. */
  upload: string;
  /** The refusal for a role the kind does not take. */
  roleMessage: string;
  /** Whether `use` takes and checks `states` (characters). */
  states?: boolean;
  /** Load the entry before the role check (sets); nothing for characters. */
  beforeUpload?: (library: LibraryRouteKind, root: string, id: string) => Promise<void>;
  /** The result words of an import (`character` vs `set`, skipped sets). */
  importResult: (outcome: LibraryImportOutcome) => object;
  /** The result words of a use (`character`/`states` vs `set`/`plates`). */
  useResult: (outcome: LibraryUseOutcome) => object;
  /** Store an uploaded file: directly into the entry, or through a temp folder and `addFile`. */
  uploadFile: (root: string, id: string, req: IncomingMessage, query: URLSearchParams, role: string, now: Date) => Promise<void>;
}

/** Escape a URL prefix for a route's pattern. */
const routePattern = (prefix: string) => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CHARACTER_LIBRARY_ROUTES: LibraryRouteSpec = {
  module: () => import('./character-library.js'),
  api: '/api/library',
  files: '/library-files/',
  upload: '/api/upload/library/',
  roleMessage: 'role must be ref, sheet, or voice',
  states: true,
  importResult: (outcome) => ({
    character: outcome.sourceId,
    id: outcome.id!,
    created: outcome.created,
    added: outcome.added,
    missing: outcome.missing,
  }),
  useResult: (outcome) => ({ character: outcome.id, updated: outcome.updated, files: outcome.files, states: outcome.labels }),
  uploadFile: async (root, id, req, query, role, now) => {
    const character = await import('./character-library.js');
    const file = await character.libraryFileTarget(root, id, query.get('name') ?? '', role as 'ref' | 'sheet' | 'voice');
    const { receiveUpload } = await import('./board-wizard.js');
    await receiveUpload(req, file, LIBRARY_FILE_LIMITS.bytes);
    try {
      await character.recordLibraryFile(root, id, file, role as 'ref' | 'sheet' | 'voice', query.get('transcript') ?? undefined, now);
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    }
  },
};

const SET_LIBRARY_ROUTES: LibraryRouteSpec = {
  module: () => import('./set-library.js'),
  api: '/api/sets',
  files: '/set-files/',
  upload: '/api/upload/sets/',
  roleMessage: 'role must be ref or plate',
  // A set's upload loads the entry first, exactly as `set add-file` does.
  beforeUpload: async (library, root, id) => {
    await library.load(root, id);
  },
  importResult: (outcome) => ({
    set: outcome.sourceId,
    ...(outcome.id ? { id: outcome.id } : {}),
    created: outcome.created,
    ...(outcome.skipped ? { skipped: true } : {}),
    added: outcome.added,
    missing: outcome.missing,
  }),
  useResult: (outcome) => ({ set: outcome.id, updated: outcome.updated, files: outcome.files, plates: outcome.labels }),
  // The image lands in a temporary folder first; `addLibrarySetFile` copies it into the entry by content,
  // applies the plate rules and names it in set.yaml, so the board adds a file exactly as the command does.
  uploadFile: async (root, id, req, query, role, now) => {
    const sets = await import('./set-library.js');
    const folder = await mkdtemp(join(tmpdir(), 'coreslopper-set-upload-'));
    try {
      const file = join(folder, safeName(query.get('name') ?? ''));
      const { receiveUpload } = await import('./board-wizard.js');
      await receiveUpload(req, file, LIBRARY_FILE_LIMITS.bytes);
      await sets.addLibrarySetFile(root, id, file, { role: role as 'ref' | 'plate', angle: query.get('angle') ?? undefined, plate: query.get('plate') ?? undefined }, now);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
};

/**
 * A click on a board question (answer or dismissal): its result as JSON, or a refusal with its status and reason
 * (EVT-BoardAnswerRefused) so the page can say it in its own language.
 */
async function clickOnQuestion(res: ServerResponse, run: () => Promise<unknown>): Promise<void> {
  try {
    return json(res, await run());
  } catch (error) {
    if (!(error instanceof BoardAnswerRefused)) throw error;
    const { refusalResponse } = await import('./board-agent.js');
    const refused = refusalResponse(error);
    return json(res, refused.body, refused.status);
  }
}

/**
 * A refused start, message, stop or end of an agent session (EVT-AgentSessionRefused and the like) as the board answers it:
 * the reason and the names in its text, so the page can say it in its own language; 403 when hosted sessions are off
 * (`off`, a start only), 409 for the others.
 */
function agentRefusal(refused: { message: string; reason: string; names: string[] }): { status: number; body: { error: string; reason: string; names: string[] } } {
  return { status: refused.reason === 'off' ? 403 : 409, body: { error: refused.message, reason: refused.reason, names: refused.names } };
}

/** How often the board checks its hosted sessions for one that has sat idle for 60 minutes. */
const SESSION_CHECK_MS = 60_000;

/** The request handler, separate from the server so tests call it directly. */
export function boardHandler(options: BoardOptions = {}) {
  const root = options.root ?? repoRoot();
  const now = options.now ?? (() => new Date());
  const folders = workspaceFolders(options.folders);
  const index = workspaceIndex({ root, folders });
  const serveFile = thumbnails({ root });
  /** The release view's projects, from the folders' last known state: the release folder may be on a slow media drive. */
  const listProjects = async () => {
    const listed: string[] = [];
    for (const dir of await projectDirs(root)) {
      const has = async (folder: string, name: string) => (await folders.read(dir, folder)).entries?.some((entry) => entry.name === name) ?? false;
      if ((await has('review', 'calendar.yaml')) || (await has('renders/release', 'manifest.json'))) listed.push(dir);
    }
    return listed;
  };
  const release = releaseRoutes({ root, now, index, listProjects, serveFile, ...(options.refresh ? { refresh: options.refresh } : {}) });
  const gpu = gpuRoutes({ root, ...options.gpu });
  const live = liveChannel({ root, folders, ...options.live });
  const agent = agentHost({ root, now, ...options.agent });
  /**
   * Put the session offer (`next.session`, a SessionOffer) on the next action of every project and series that has one: a start only where the next
   * action is a command for Claude Code, and the live claim wherever there is one.
   */
  const withSessions = async <T extends { slug: string }>(items: T[]): Promise<T[]> => {
    const entries = items.filter((item): item is T & { next: { where: string; command?: string } } => !('error' in item) && 'next' in item);
    const offers = await agent.offers(entries.map((item) => item.slug));
    return items.map((item) => {
      const found = entries.find((entry) => entry === item);
      if (!found) return item;
      const offer = offers.get(item.slug)!;
      const startable = offer.startable && found.next.where === 'claude' && found.next.command !== undefined;
      return { ...item, next: { ...found.next, session: { ...offer, startable } } } as unknown as T;
    });
  };
  const workspaceDir = async (list: (root: string) => Promise<string[]>, slug: string, what: string) => {
    const dir = SLUG.test(slug) ? (await list(root)).find((entry) => entry.split(sep).at(-1) === slug) : undefined;
    if (!dir) throw new ValidationError(`unknown ${what} ${slug}`);
    return dir;
  };
  const scopeDir = (scope: string, slug: string) =>
    scope === 'series' ? workspaceDir(seriesDirs, slug, 'series') : workspaceDir(projectDirs, slug, 'project');
  /** One library's routes, driven by its lifecycle descriptor; true when it answered the request. */
  const libraryRoutes = (spec: LibraryRouteSpec) => {
    const filePattern = new RegExp(`^${routePattern(spec.files)}([^/]+)/([^/]+)$`);
    const entryPattern = new RegExp(`^${routePattern(spec.api)}/([^/]+)$`);
    const uploadPattern = new RegExp(`^${routePattern(spec.upload)}([^/]+)$`);
    const handle = async (req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<boolean> => {
      const { libraryKind: library } = await spec.module();
      const answer = (value: unknown) => {
        json(res, value);
        return true;
      };
      const listing = async () => {
        const { entries, errors } = await library.list(root);
        // `onlyDemos`: the workspace has no other production, so the board shows the demos' uses without its switch.
        return { [library.kind]: entries, errors, targets: await libraryTargets(root), onlyDemos: await onlyDemoProductions(root) };
      };
      const fileMatch = filePattern.exec(path);
      if (req.method === 'GET' && fileMatch) {
        const [, id, name] = fileMatch as unknown as [string, string, string];
        if (name.startsWith('.') || name === library.entryName) {
          send(res, 403, 'forbidden', 'text/plain');
          return true;
        }
        await serveFile(req, res, library.entryDir(root, id), name, query);
        return true;
      }
      if (req.method === 'GET' && path === spec.api) return answer(await listing());
      if (req.method === 'POST' && path === `${spec.api}/new`) {
        const entry = await library.add(root, (await body(req)) as never, now());
        return answer({ id: entry.id });
      }
      if (req.method === 'POST' && path === `${spec.api}/import`) {
        const change = (await body(req)) as Record<string, unknown>;
        const dir = await libraryTarget(root, change.scope, change.slug);
        const source = change[library.useName];
        const outcomes = await library.importFrom(root, dir, {
          sourceId: typeof source === 'string' && source ? source : undefined,
          into: typeof change.into === 'string' && change.into ? change.into : undefined,
          now: now(),
        });
        return answer({ results: outcomes.map(spec.importResult), ...(await listing()) });
      }
      if (req.method === 'POST' && path === `${spec.api}/use`) {
        const change = (await body(req)) as Record<string, unknown>;
        const dir = await libraryTarget(root, change.scope, change.slug);
        if (
          spec.states &&
          change.states !== undefined &&
          change.states !== 'all' &&
          !(Array.isArray(change.states) && change.states.every((state) => typeof state === 'string'))
        ) {
          throw new ValidationError('states must be a list of state ids or "all"');
        }
        const result = await library.useIn(root, dir, String(change.id ?? ''), spec.states ? { states: change.states as string[] | 'all' | undefined } : {});
        return answer({ result: spec.useResult(result), ...(await listing()) });
      }
      const entryMatch = entryPattern.exec(path);
      if (req.method === 'POST' && entryMatch) {
        const id = entryMatch[1]!;
        const change = (await body(req)) as Record<string, unknown>;
        if (change.action === 'update') await library.update(root, id, change as never);
        else if (change.action === 'remove-file') await library.removeFile(root, id, change.name);
        else if (change.action === 'delete') await library.remove(root, id);
        else throw new ValidationError('action must be update, remove-file, or delete');
        return answer(await listing());
      }
      const uploadMatch = uploadPattern.exec(path);
      if (req.method === 'POST' && uploadMatch) {
        const id = uploadMatch[1]!;
        await spec.beforeUpload?.(library, root, id);
        const role = query.get('role') ?? 'ref';
        if (!library.roles.includes(role)) throw new ValidationError(spec.roleMessage);
        await spec.uploadFile(root, id, req, query, role, now());
        return answer(await listing());
      }
      return false;
    };
    return {
      matches: (path: string) => path.startsWith(spec.api) || path.startsWith(spec.files) || path.startsWith(spec.upload),
      handle,
    };
  };
  /** The wizard for new projects, series, and episodes; true when it answered the request. */
  const wizardRoute = async (req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<boolean> => {
    const wizard = await import('./board-wizard.js');
    const answer = (value: unknown) => {
      json(res, value);
      return true;
    };
    if (req.method === 'GET' && path === '/api/new/options') return answer(await wizard.wizardOptions(root, process.env, index));
    if (req.method === 'POST' && path === '/api/new/video') {
      const dir = await wizard.createVideoProject(root, (await body(req)) as never);
      return answer({ slug: dir.split(sep).at(-1) });
    }
    if (req.method === 'POST' && path === '/api/new/series') {
      const dir = await wizard.createSeriesCanon(root, (await body(req)) as never);
      return answer({ slug: dir.split(sep).at(-1) });
    }
    if (req.method === 'POST' && path === '/api/new/meme') {
      const slug = (await wizard.createMeme(root, (await body(req)) as never)).split(sep).at(-1)!;
      return answer({ slug, next: `/new-meme ${slug}` });
    }
    if (req.method === 'POST' && path === '/api/new/episode') {
      const dir = await wizard.createEpisode(root, (await body(req)) as never);
      return answer({ slug: dir.split(sep).at(-1) });
    }
    const videoMatch = /^\/api\/new\/video\/([^/]+)(?:\/(lyrics|finish))?$/.exec(path);
    if (videoMatch) {
      const dir = await scopeDir('project', videoMatch[1]!);
      if (req.method === 'GET' && !videoMatch[2]) return answer(await wizard.videoWizardState(dir));
      if (req.method === 'POST' && videoMatch[2] === 'lyrics') {
        const change = (await body(req)) as { text?: unknown; preview?: unknown };
        if (change.preview) {
          const { lyricsSections, proposeTags } = await import('@coreslopper/core');
          const text = proposeTags(typeof change.text === 'string' ? change.text : '');
          return answer({ text, ...lyricsSections(text) });
        }
        await wizard.writeLyrics(dir, change.text);
        return answer(await wizard.videoWizardState(dir));
      }
      if (req.method === 'POST' && videoMatch[2] === 'finish') {
        await wizard.finishSetup(dir);
        return answer(await wizard.videoWizardState(dir));
      }
    }
    const referencesMatch = /^\/api\/new\/(project|series)\/([^/]+)\/references$/.exec(path);
    if (referencesMatch) {
      const dir = await scopeDir(referencesMatch[1]!, referencesMatch[2]!);
      if (req.method === 'GET') return answer(await wizard.loadReferences(dir));
      if (req.method === 'POST') {
        const change = (await body(req)) as Record<string, unknown>;
        if (change.action === 'link') await wizard.addReferenceLink(dir, change as never, now());
        else if (change.action === 'update') await wizard.updateReference(dir, change.id, change as never);
        else if (change.action === 'delete') await wizard.removeReference(dir, change.id);
        else throw new ValidationError('action must be link, update, or delete');
        return answer(await wizard.loadReferences(dir));
      }
    }
    const uploadMatch = /^\/api\/upload\/(project|series)\/([^/]+)\/(song|vocals|reference)$/.exec(path);
    if (req.method === 'POST' && uploadMatch) {
      const [, scope, slug, target] = uploadMatch as unknown as [string, 'project' | 'series', string, 'song' | 'vocals' | 'reference'];
      const dir = await scopeDir(scope, slug);
      const name = query.get('name') ?? '';
      if (target === 'reference') {
        const file = await wizard.referenceTarget(dir, name);
        await wizard.receiveUpload(req, file, wizard.UPLOAD_LIMITS.reference.bytes);
        try {
          const reference = await wizard.recordReferenceFile(dir, file, name.slice(0, 300), { kind: query.get('kind'), subject: query.get('subject'), note: query.get('note') }, now());
          return answer(reference);
        } catch (error) {
          await rm(file, { force: true });
          throw error;
        }
      }
      if (scope !== 'project') throw new ValidationError('a series has no song');
      const file = await wizard.audioTarget(dir, target, name);
      await wizard.receiveUpload(req, file, wizard.UPLOAD_LIMITS.audio.bytes);
      const { warnings } = await wizard.importUploadedSong(dir);
      return answer({ ...(await wizard.videoWizardState(dir)), warnings });
    }
    return false;
  };
  /**
   * The sound library: list, upload through `sound add`, edit and remove, and
   * the one WAV of an entry; true when it answered the request.
   */
  const soundsRoute = async (req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<boolean> => {
    const sounds = await import('./sound-library.js');
    const answer = (value: unknown) => {
      json(res, value);
      return true;
    };
    const listing = () => sounds.listLibrarySounds(root);
    // Only the WAV is served; an entry file or a dot file never is.
    const fileMatch = /^\/sound-files\/([^/]+)\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && fileMatch) {
      const [, id, name] = fileMatch as unknown as [string, string, string];
      if (name !== LIBRARY_SOUND_FILE) {
        send(res, 403, 'forbidden', 'text/plain');
        return true;
      }
      await serveMedia(req, res, sounds.soundDir(root, id), name);
      return true;
    }
    if (req.method === 'GET' && path === '/api/sounds') return answer(await listing());
    // The upload lands in a temporary folder and `addLibrarySound` converts and stores it exactly as `sound add` does.
    if (req.method === 'POST' && path === '/api/upload/sounds') {
      const { receiveUpload, UPLOAD_LIMITS } = await import('./board-wizard.js');
      const folder = await mkdtemp(join(tmpdir(), 'coreslopper-sound-upload-'));
      try {
        const file = join(folder, safeName(query.get('name') ?? 'sound'));
        await receiveUpload(req, file, UPLOAD_LIMITS.audio.bytes);
        const sound = await sounds.addLibrarySound(root, {
          file,
          title: query.get('title'),
          useWhen: query.get('use-when'),
          tags: query.get('tags'),
          cue: query.get('cue'),
          trim: query.get('trim'),
          licence: query.get('licence'),
          source: query.get('source'),
          credit: query.get('credit'),
        }, now());
        return answer({ sound, ...(await listing()) });
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    }
    const entryMatch = /^\/api\/sounds\/([^/]+)$/.exec(path);
    if (req.method === 'POST' && entryMatch) {
      const id = entryMatch[1]!;
      const change = (await body(req)) as Record<string, unknown>;
      if (change.action === 'update') {
        await sounds.updateLibrarySound(root, id, {
          title: change.title,
          useWhen: change.useWhen,
          tags: change.tags,
          cue: change.cue,
          trim: change.trim,
          licence: change.licence,
          source: change.source,
          credit: change.credit,
        });
      } else if (change.action === 'delete') {
        await sounds.removeLibrarySound(root, id);
      } else throw new ValidationError('action must be update or delete');
      return answer(await listing());
    }
    return false;
  };
  /** Both bible libraries, in dispatch order; one factory, two kind descriptors. */
  const libraryKindRoutes = [libraryRoutes(CHARACTER_LIBRARY_ROUTES), libraryRoutes(SET_LIBRARY_ROUTES)];

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    await answerRequest(req, res);
    if (req.method === 'GET') return;
    // What the board wrote shows in its next answer, also on a slow media drive.
    const named = (req.url ?? '').split(/[/?]/).filter((part) => SLUG.test(part)).map((slug) => join(root, 'projects', slug));
    named.forEach(folders.heat);
    folders.expire(named);
  };

  const answerRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      let url: URL;
      let path: string;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
        path = decodeURIComponent(url.pathname);
      } catch {
        // An address that is no URL (`//[`) or holds a malformed percent sequence (`%E0`) is a bad address, not a server error.
        return json(res, { error: 'malformed address' }, 400);
      }
      if (req.method !== 'GET') {
        const refused = trustedWrite(req, path.startsWith('/api/upload/'));
        if (refused) return json(res, { error: refused }, 403);
      }
      // The Refresh button: the next lists wait until every folder was read again.
      if (req.method === 'GET' && path === '/api/refresh') {
        folders.expire();
        return json(res, {});
      }
      // A project on screen is one the user cares about now: its slow folders are read often.
      const viewed = req.method === 'GET' ? /^\/api\/(?:production\/(?:projects|series)|projects|review)\/([^/]+)/.exec(path)?.[1] : undefined;
      if (viewed && SLUG.test(viewed)) folders.heat(join(root, 'projects', viewed));
      if (req.method === 'GET' && path === '/') {
        res.setHeader('content-security-policy', PAGE_CSP);
        return send(res, 200, await readFile(join(pageDir, 'index.html'), 'utf8'), MIME['.html']);
      }
      if (req.method === 'GET' && live.matches(path)) return await live.handle(res, trustedRead(req));
      const pageMatch = /^\/board\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && pageMatch) {
        if (!PAGE_FILE.test(pageMatch[1]!)) return send(res, 404, 'not found', 'text/plain');
        const file = await readFile(join(pageDir, pageMatch[1]!), 'utf8').catch(() => undefined);
        return file === undefined ? send(res, 404, 'not found', 'text/plain') : send(res, 200, file, MIME[extname(pageMatch[1]!)]);
      }
      const docMatch = /^\/docs\/(.+)$/.exec(path);
      if (req.method === 'GET' && docMatch) {
        if (!DOC_FILE.test(docMatch[1]!)) return send(res, 404, 'not found', 'text/plain');
        return serveMedia(req, res, join(root, 'docs'), docMatch[1]!);
      }
      if (req.method === 'GET' && path === '/api/production') {
        const overview = await productionOverview(root, index);
        return json(res, { projects: await withSessions(overview.projects), series: await withSessions(overview.series) });
      }
      if (req.method === 'GET' && path === '/api/activity') {
        const snapshot = await loadSnapshot(root);
        return json(res, {
          ...(snapshot ? { lastRound: snapshot.at, every: snapshot.every } : {}),
          stalled: Object.entries(snapshot?.projects ?? {}).filter(([, pulse]) => pulse.stalled).map(([slug]) => slug),
          events: await loadEvents(root, 50),
        });
      }
      const sheetMatch = /^\/api\/production\/projects\/([^/]+)\/contact-sheet$/.exec(path);
      if (req.method === 'GET' && sheetMatch) {
        const { contactSheet } = await import('./board-contact-sheet.js');
        return json(res, await contactSheet(await workspaceDir(projectDirs, sheetMatch[1]!, 'project'), root));
      }
      const stillsMatch = /^\/api\/production\/projects\/([^/]+)\/contact-sheet\/stills$/.exec(path);
      if (req.method === 'POST' && stillsMatch) {
        const { stillsRoute } = await import('./board-contact-sheet.js');
        return stillsRoute(res, await workspaceDir(projectDirs, stillsMatch[1]!, 'project'), root, options.stills);
      }
      const sendMatch = /^\/api\/production\/projects\/([^/]+)\/contact-sheet\/send$/.exec(path);
      if (req.method === 'POST' && sendMatch) {
        const { sendShotRound } = await import('./board-shot-round.js');
        return json(res, await sendShotRound(await workspaceDir(projectDirs, sendMatch[1]!, 'project'), now()));
      }
      const shotNotesMatch = /^\/api\/production\/projects\/([^/]+)\/contact-sheet\/([^/]+)\/notes$/.exec(path);
      if (req.method === 'POST' && shotNotesMatch) {
        const { shotNotesRoute } = await import('./board-shot-notes.js');
        const dir = await workspaceDir(projectDirs, shotNotesMatch[1]!, 'project');
        return json(res, await shotNotesRoute(dir, shotNotesMatch[2]!, () => body(req), now()));
      }
      const shotMatch = /^\/api\/production\/projects\/([^/]+)\/contact-sheet\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && shotMatch) {
        const { shotDetail } = await import('./board-shot-detail.js');
        return json(res, await shotDetail(await workspaceDir(projectDirs, shotMatch[1]!, 'project'), shotMatch[2]!, root));
      }
      const modelsMatch = /^\/api\/production\/(projects|series)\/([^/]+)\/models$/.exec(path);
      if (modelsMatch && (req.method === 'GET' || req.method === 'POST')) {
        const { changeModels, productionModels } = await import('./board-models.js');
        const series = modelsMatch[1] === 'series';
        const dir = await workspaceDir(series ? seriesDirs : projectDirs, modelsMatch[2]!, series ? 'series' : 'project');
        return json(res, req.method === 'GET' ? await productionModels(root, dir) : await changeModels(root, dir, (await body(req)) as never));
      }
      if (path === '/api/models/defaults' && req.method === 'POST') {
        const { saveModelDefaults } = await import('./board-models.js');
        return json(res, await saveModelDefaults(root, (await body(req)) as never));
      }
      const productionMatch = /^\/api\/production\/(projects|series)\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && productionMatch) {
        if (productionMatch[1] === 'series') {
          const detail = await productionSeries(await workspaceDir(seriesDirs, productionMatch[2]!, 'series'));
          return 'error' in detail ? json(res, detail, 500) : json(res, (await withSessions([detail]))[0]);
        }
        const detail = await productionDetail(await workspaceDir(projectDirs, productionMatch[2]!, 'project'));
        return json(res, 'error' in detail ? detail : (await withSessions([detail]))[0]);
      }
      // The agent routes carry what the user typed to an agent and what Claude Code answered: a loopback Host, like the live channel (HS-247).
      const agentRead = req.method === 'GET' && (path === '/api/agent' || path.startsWith('/api/agent/')) ? trustedRead(req, 'the agent panel') : undefined;
      if (agentRead) return json(res, { error: agentRead }, 403);
      if (req.method === 'GET' && path === '/api/agent') {
        const { waitingSummary } = await import('./board-agent.js');
        return json(res, { ...(await waitingSummary(root)), hosted: await agent.summary() });
      }
      const agentMatch = /^\/api\/agent\/(projects|series)\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && agentMatch) {
        const { askedQuestions, waitingPanel } = await import('./board-agent.js');
        const scope = agentMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, agentMatch[2]!);
        const panel = await waitingPanel(dir, scope);
        // The panel shows the newest 200 entries of the conversation; `entries` asks for more ("Show earlier").
        const asked = Number(url.searchParams.get('entries'));
        const shown = Number.isInteger(asked) && asked >= CONVERSATION_SHOWN ? Math.min(asked, CONVERSATION_KEPT) : CONVERSATION_SHOWN;
        // The conversation holds what the user wrote and what the agent ran: only the computer the board runs on reads it, whatever Host a client sends.
        // `session` names an earlier one of the project's last hosted sessions (a bad id is a 400); the last one is shown otherwise.
        const wanted = sessionId(url.searchParams.get('session') ?? undefined);
        const local = loopbackPeer(req) === undefined;
        const session = local ? await agent.view(panel.slug, shown, wanted) : null;
        const earlierSessions = local ? await agent.sessions(panel.slug, session?.session) : [];
        return json(res, { ...panel, offer: await agent.offer(panel.slug), session, earlierSessions, asked: await askedQuestions(dir) });
      }
      const tabMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/tab$/.exec(path);
      if (req.method === 'GET' && tabMatch) {
        const { agentTab } = await import('./board-agent-tab.js');
        const scope = tabMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, tabMatch[2]!);
        // The last sessions name what the user wrote to the agent: only the computer the board runs on reads them, whatever Host a client sends.
        const local = loopbackPeer(req) === undefined;
        const asked = Number(url.searchParams.get('questions'));
        return json(res, await agentTab(dir, scope, local ? await agent.sessions(dir.split(sep).at(-1)!) : [], Number.isInteger(asked) ? asked : undefined));
      }
      const sessionMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/sessions$/.exec(path);
      if (req.method === 'POST' && sessionMatch) {
        // The container hosts no session whoever asks: that refusal comes before the peer check (docs/board.md).
        if (agent.container) {
          const refused = agentRefusal(containerRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req);
        if (remote) return json(res, { error: remote }, 403);
        const scope = sessionMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, sessionMatch[2]!);
        const sent = await body(req);
        if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('Starting a session takes a JSON object.');
        const message = (sent as Record<string, unknown>).message;
        try {
          return json(res, await agent.start(scope, dir.split(sep).at(-1)!, message), 201);
        } catch (error) {
          if (!(error instanceof AgentSessionRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const resumeMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/resume$/.exec(path);
      if (req.method === 'POST' && resumeMatch) {
        // The container hosts no session whoever asks, like a start.
        if (agent.container) {
          const refused = agentRefusal(containerRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req, 'agent sessions are resumed');
        if (remote) return json(res, { error: remote }, 403);
        const scope = resumeMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, resumeMatch[2]!);
        const sent = await body(req);
        if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('Resuming a session takes a JSON object.');
        try {
          return json(res, await agent.resume(scope, dir.split(sep).at(-1)!, (sent as Record<string, unknown>).session), 201);
        } catch (error) {
          if (!(error instanceof AgentSessionRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const messageMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/messages$/.exec(path);
      if (req.method === 'POST' && messageMatch) {
        // The container hosts no session, so there is none to send to: that answer comes before the peer check, as for a start.
        if (agent.container) {
          const refused = agentRefusal(noSessionRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req, 'agent messages are sent');
        if (remote) return json(res, { error: remote }, 403);
        const scope = messageMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, messageMatch[2]!);
        const sent = await body(req);
        if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('Sending a message takes a JSON object.');
        try {
          return json(res, await agent.send(dir.split(sep).at(-1)!, (sent as Record<string, unknown>).message), 201);
        } catch (error) {
          if (!(error instanceof AgentMessageRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const stopMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/stop$/.exec(path);
      if (req.method === 'POST' && stopMatch) {
        // The container hosts no session, so no turn runs there: that answer comes before the peer check, as for a message.
        if (agent.container) {
          const refused = agentRefusal(nothingRunningRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req, 'agent turns are stopped');
        if (remote) return json(res, { error: remote }, 403);
        const dir = await scopeDir(stopMatch[1] === 'series' ? 'series' : 'project', stopMatch[2]!);
        try {
          return json(res, await agent.stop(dir.split(sep).at(-1)!), 201);
        } catch (error) {
          if (!(error instanceof AgentStopRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const endMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/end$/.exec(path);
      if (req.method === 'POST' && endMatch) {
        // The container hosts no session, so none is live there: that answer comes before the peer check, as for a stop.
        if (agent.container) {
          const refused = agentRefusal(noLiveSessionRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req, 'agent sessions are ended');
        if (remote) return json(res, { error: remote }, 403);
        const dir = await scopeDir(endMatch[1] === 'series' ? 'series' : 'project', endMatch[2]!);
        const sent = await body(req);
        if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('Ending a session takes a JSON object.');
        try {
          return json(res, await agent.endSession(dir.split(sep).at(-1)!, (sent as Record<string, unknown>).confirmed), 201);
        } catch (error) {
          if (!(error instanceof AgentEndRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const decideMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/permissions\/([^/]+)\/decide$/.exec(path);
      if (req.method === 'POST' && decideMatch) {
        // The container hosts no session, so no request waits there: that answer comes before the peer check, as for a stop.
        if (agent.container) {
          const refused = agentRefusal(notWaitingRefusal());
          return json(res, refused.body, refused.status);
        }
        const remote = loopbackPeer(req, 'permission requests are decided');
        if (remote) return json(res, { error: remote }, 403);
        const dir = await scopeDir(decideMatch[1] === 'series' ? 'series' : 'project', decideMatch[2]!);
        const sent = await body(req);
        if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('A decision takes a JSON object.');
        const { decision, note } = sent as Record<string, unknown>;
        try {
          return json(res, await agent.decide(dir.split(sep).at(-1)!, decideMatch[3]!, decision, note), 201);
        } catch (error) {
          if (!(error instanceof PermissionDecisionRefused)) throw error;
          const refused = agentRefusal(error);
          return json(res, refused.body, refused.status);
        }
      }
      const answerMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/questions\/([^/]+)\/answer$/.exec(path);
      if (req.method === 'POST' && answerMatch) {
        const { answerQuestion, readSentAnswer } = await import('./board-agent.js');
        const scope = answerMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, answerMatch[2]!);
        const sent = await readSentAnswer(() => body(req));
        // Awaited, so an error that is not a refusal reaches the handler's catch.
        return await clickOnQuestion(res, async () => {
          const answered = await answerQuestion(dir, scope, answerMatch[3]!, sent, now());
          // POL-AnnounceUnawaitedAnswer: a hosted session on the project learns an answer no ask call took (ST-175) – only a
          // click from the loopback, as every message into a hosted session; another computer's answer waits for the next ask.
          if (loopbackPeer(req) === undefined) agent.announceAnswer(dir, dir.split(sep).at(-1)!, answered.key);
          return answered;
        });
      }
      const dismissMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/questions\/([^/]+)\/dismiss$/.exec(path);
      if (req.method === 'POST' && dismissMatch) {
        const { dismissQuestion, readSentDismissal } = await import('./board-agent.js');
        const scope = dismissMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, dismissMatch[2]!);
        const sent = await readSentDismissal(() => body(req));
        // Awaited, so an error that is not a refusal reaches the handler's catch.
        return await clickOnQuestion(res, async () => {
          const dismissed = await dismissQuestion(dir, scope, dismissMatch[3]!, sent, now());
          // POL-AnnounceUnawaitedAnswer: a hosted session on the project learns a dismissal no ask call took (ST-175), from the loopback only.
          if (dismissed.status === 'dismissed' && loopbackPeer(req) === undefined) agent.announceAnswer(dir, dir.split(sep).at(-1)!, dismissed.key);
          return dismissed;
        });
      }
      const removeReportMatch = /^\/api\/agent\/(projects|series)\/([^/]+)\/reports\/([^/]+)\/remove$/.exec(path);
      if (req.method === 'POST' && removeReportMatch) {
        // CMD-RemoveAgentReport: the report file of that key goes; a key with no report is a 404 the page says in its own language.
        const { removeReport } = await import('./agent-report.js');
        const scope = removeReportMatch[1] === 'series' ? 'series' : 'project';
        const dir = await scopeDir(scope, removeReportMatch[2]!);
        try {
          return json(res, { status: 'removed', ...(await removeReport(dir, scope, removeReportMatch[3]!, now())) });
        } catch (error) {
          if (!(error instanceof NoAgentReport)) throw error;
          return json(res, { error: error.message, reason: error.reason, names: error.names }, 404);
        }
      }
      const reviewMatch = /^\/api\/review\/([^/]+)(?:\/(notes|submit))?$/.exec(path);
      if (reviewMatch) {
        const dir = await workspaceDir(projectDirs, reviewMatch[1]!, 'project');
        if (req.method === 'GET' && !reviewMatch[2]) return json(res, await reviewData(dir));
        if (req.method === 'POST' && reviewMatch[2] === 'notes') {
          const change = (await body(req)) as Record<string, unknown>;
          const action = change.action;
          if (action !== 'add' && action !== 'update' && action !== 'delete') throw new ValidationError('action must be add, update, or delete');
          return json(res, await editNote(dir, change.video, {
            action,
            id: typeof change.id === 'string' ? change.id : undefined,
            seconds: change.seconds as number | undefined,
            end_seconds: change.end_seconds as number | null | undefined,
            text: change.text as string | undefined,
          }, now()));
        }
        if (req.method === 'POST' && reviewMatch[2] === 'submit') {
          const change = (await body(req)) as { video?: unknown };
          return json(res, await submitRound(dir, change.video, now()));
        }
      }
      if (gpu.matches(path) && (await gpu.handle(req, res, path))) return;
      for (const route of libraryKindRoutes) {
        if (!route.matches(path)) continue;
        if (await route.handle(req, res, path, url.searchParams)) return;
      }
      if (path.startsWith('/api/sounds') || path.startsWith('/sound-files/') || path.startsWith('/api/upload/sounds')) {
        const handled = await soundsRoute(req, res, path, url.searchParams);
        if (handled) return;
      }
      if (path.startsWith('/api/new') || path.startsWith('/api/upload/')) {
        const handled = await wizardRoute(req, res, path, url.searchParams);
        if (handled) return;
      }
      if (release.matches(path)) {
        const handled = await release.handle(req, res, path, url.searchParams);
        if (handled) return;
      }
      // Meridian's plan viewer (HS-309), the one served file that may run a script. It is matched against the address
      // as sent: no `..`, encoded slash or other percent escape can name a second file.
      const sent = (req.url ?? '').split('?')[0]!;
      if (req.method === 'GET' && /^\/(series-)?world-plan\//.test(sent)) {
        const planMatch = /^\/(world-plan|series-world-plan)\/([^/]+)\/([^/]+)$/.exec(sent);
        const [, route, slug, name] = planMatch ?? [];
        const viewer = boardPlanViewer(name ?? '');
        const dirs = route === 'series-world-plan' ? seriesDirs : projectDirs;
        const base = viewer ? (await dirs(root)).find((dir) => dir.split(sep).at(-1) === slug) : undefined;
        if (!viewer || !base) return send(res, 404, 'not found', 'text/plain');
        return serveMedia(req, res, base, viewer, PLAN_VIEWER_POLICY);
      }
      const fileMatch = /^\/(files|series-files)\/([^/]+)\/(.+)$/.exec(path);
      if (req.method === 'GET' && fileMatch) {
        const series = fileMatch[1] === 'series-files';
        const rel = fileMatch[3]!;
        if (!boardServesFile(series ? 'series' : 'project', rel)) {
          return send(res, 403, 'forbidden', 'text/plain');
        }
        const base = await workspaceDir(series ? seriesDirs : projectDirs, fileMatch[2]!, series ? 'series' : 'project');
        return await serveFile(req, res, base, rel, url.searchParams);
      }
      if (req.method === 'GET' && path === '/api/channel') {
        const channel = await loadChannel(root).catch(() => undefined);
        return json(res, { name: channel?.name, motto: channel?.motto });
      }
      return send(res, 404, 'not found', 'text/plain');
    } catch (error) {
      const status = error instanceof ValidationError ? 400 : 500;
      return json(res, { error: (error as Error).message }, status);
    }
  };
  /** Build the lists once, so the first page after a start does not wait for every project. */
  const warm = async (): Promise<void> => {
    await productionOverview(root, index);
    await release.warm();
  };
  // The live channel holds streams open: whoever stops the board ends them.
  return Object.assign(handler, { close: () => (live.close(), agent.close()), checkSessions: () => agent.checkSessions(), warm, settled: () => agent.settled() });
}

/** Start the board; resolves once it listens. */
export async function startBoard(options: BoardOptions = {}): Promise<{ server: Server; url: string; stop: () => Promise<void> }> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4848;
  const handler = boardHandler(options);
  const server = createServer((req, res) => void handler(req, res));
  // Open streams would keep `close` waiting for ever: end them first.
  const closeServer = server.close.bind(server);
  server.close = (done) => {
    handler.close();
    return closeServer(done);
  };
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => done());
  });
  void handler.warm().catch(() => undefined);
  const address = server.address();
  const actual = typeof address === 'object' && address ? address.port : port;
  // The board checks its sessions every minute: one without a running turn for 60 minutes is ended.
  const checking = setInterval(() => void handler.checkSessions().catch(() => undefined), SESSION_CHECK_MS);
  checking.unref();
  // Stopping ends the hosted agent sessions first: their Claude Code processes must not outlive the board (ADR 0069).
  const stop = async () => {
    clearInterval(checking);
    await handler.close();
    await new Promise<void>((done) => server.close(() => done()));
  };
  return { server, url: `http://${host}:${actual}/`, stop };
}
