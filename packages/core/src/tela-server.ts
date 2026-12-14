import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { ConfigError } from './errors.js';
import type { ModelsConfig } from './schema.js';

/**
 * The Tela server (`AGG-TelaServer`, ADR 0071, feature `tela-provider`): the pure rules of its settings, its minimum
 * version, its start settings and the record of the server a workspace started. The command that starts it
 * (`tela start`) is in the CLI; the adapter of the `tela` provider reads the same settings.
 */

/**
 * The oldest Tela release coreslopper uses (HS-288): the first one after 0.5.20, which lists the Ideogram 4.6
 * checkpoint (0.5.20 did not, fact checked 2026-12-14). A newer minimum is a change of its own.
 */
export const TELA_MINIMUM_VERSION = '0.5.21';

export const TELA_DEFAULT_URL = 'http://127.0.0.1:8765';
export const TELA_DEFAULT_START_TIMEOUT_MINUTES = 20;

/** The first `major.minor.patch` in a text (`sfumato tela 0.5.21 (abi v5)`), or undefined. */
export function parseTelaVersion(text: string): string | undefined {
  return /\b(\d+)\.(\d+)\.(\d+)\b/.exec(text)?.[0];
}

/** Negative, zero or positive as `a` is older than, equal to or newer than `b` (both `major.minor.patch`). */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** A GPU memory budget as Tela takes it: a whole number of GB or MB (`12gb`, `12000mb`). */
const SIZE = /^[1-9]\d*(gb|mb)$/i;

export interface TelaSettings {
  /** `TELA_URL` without a trailing slash. */
  url: string;
  /** `TELA_API_KEY`: sent with every request and given to a managed server. A secret, never printed or recorded. */
  apiKey?: string;
  /** `auto` (three quarters of the GPU's total memory in whole GB, HS-301) or a size such as `12gb`. */
  vramBudget: string;
  /** `TELA_BIN`: a program name looked up on the `PATH`, or a path. */
  bin: string;
  /** `TELA_MODELS`: the Tela model folder. */
  models: string;
  startTimeoutMinutes: number;
}

/** The home folder a leading `~` stands for. */
function expandHome(path: string, home: string | undefined): string {
  if (path !== '~' && !path.startsWith('~/')) return path;
  if (!home) throw new ConfigError(`TELA_MODELS "${path}" starts with ~, but there is no home folder; give a full path.`);
  return join(home, path.slice(1));
}

/**
 * The settings of `.env`. A blank value is unset. An invalid one is a configuration error before anything starts.
 * `home` is the home folder for `TELA_MODELS`'s default and a leading `~`.
 */
export function telaSettings(env: Record<string, string | undefined>, home?: string): TelaSettings {
  const value = (name: string): string | undefined => env[name]?.trim() || undefined;

  const rawUrl = value('TELA_URL') ?? TELA_DEFAULT_URL;
  // A password in a malformed URL must not reach the message either.
  const shown = rawUrl.replace(/\/\/[^/@\s]*@/, '//***@');
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ConfigError(`TELA_URL "${shown}" is not a URL. Use an address such as ${TELA_DEFAULT_URL}.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ConfigError(`TELA_URL "${shown}" must start with http:// or https://.`);
  }
  if (parsed.username || parsed.password) {
    throw new ConfigError('TELA_URL has a user name or password in it. Put the key in TELA_API_KEY instead; it is sent with every request.');
  }
  if (parsed.search || parsed.hash) {
    throw new ConfigError(`TELA_URL "${shown}" must be an address only, without a query or a fragment, such as ${TELA_DEFAULT_URL}.`);
  }

  const vramBudget = (value('TELA_VRAM_BUDGET') ?? 'auto').toLowerCase();
  if (vramBudget !== 'auto' && !SIZE.test(vramBudget)) {
    throw new ConfigError(`TELA_VRAM_BUDGET "${value('TELA_VRAM_BUDGET')}" is neither auto nor a size such as 12gb.`);
  }

  const rawTimeout = value('TELA_START_TIMEOUT_MINUTES');
  let startTimeoutMinutes = TELA_DEFAULT_START_TIMEOUT_MINUTES;
  if (rawTimeout !== undefined) {
    startTimeoutMinutes = /^\d+$/.test(rawTimeout) ? Number(rawTimeout) : Number.NaN;
    if (!(startTimeoutMinutes >= 1 && startTimeoutMinutes <= 120)) {
      throw new ConfigError(`TELA_START_TIMEOUT_MINUTES "${rawTimeout}" must be a whole number from 1 to 120.`);
    }
  }

  const models = expandHome(value('TELA_MODELS') ?? '~/.tela/models', home);
  const apiKey = value('TELA_API_KEY');
  return {
    url: parsed.href.replace(/\/+$/, ''),
    ...(apiKey ? { apiKey } : {}),
    vramBudget,
    bin: value('TELA_BIN') ?? 'tela',
    models: isAbsolute(models) ? models : resolve(models),
    startTimeoutMinutes,
  };
}

/**
 * The GPU memory budget `auto` stands for (HS-301): three quarters of the GPU's total memory in whole GB. The total
 * is rounded to whole GB first, because a card sold as 16 GB reports 15.9 GiB: 16 GB gives `12gb`, the value that
 * worked in the spike. Undefined for a total that is no memory size.
 */
export function autoVramBudget(totalMb: number): string | undefined {
  if (!Number.isFinite(totalMb) || totalMb <= 0) return undefined;
  const gb = Math.floor((Math.round(totalMb / 1024) * 3) / 4);
  return gb >= 1 ? `${gb}gb` : undefined;
}

/** Whether a host name is the loopback address: `localhost`, `127.x.x.x` or `::1`. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

/** What the server is started with besides the budget: the files of the model that needs it. */
export interface TelaStartModel {
  checkpoint: string;
  textEncoder?: string;
  /** `file[:strength[:mode]]` as Tela's `--lora` takes it. */
  lora?: string;
}

/** The catalog model a bare `tela start` starts the server for, and the operation whose files it takes. */
export const TELA_DEFAULT_START_MODEL = 'minimax-h3';
export const TELA_DEFAULT_START_OPERATION = 'reference_to_video';

/**
 * The start settings of a tela catalog model: its checkpoint, text encoder and LoRA, from the operation
 * `reference_to_video` or else the first operation the model lists. A model the catalog lacks is a configuration
 * error that names the tela models it has.
 */
export function telaStartModel(models: Pick<ModelsConfig, 'catalog'>, id = TELA_DEFAULT_START_MODEL): TelaStartModel {
  const tela = models.catalog.filter((model) => model.provider === 'tela');
  const model = tela.find((candidate) => candidate.id === id);
  if (!model) {
    throw new ConfigError(`config/models.yaml lists no tela model "${id}". Its tela models: ${tela.map((candidate) => candidate.id).join(', ') || 'none'}.`);
  }
  const operations = model.operations as Record<string, { model: string; params: Record<string, unknown> } | undefined>;
  const entry = operations[TELA_DEFAULT_START_OPERATION] ?? Object.values(operations).find(Boolean)!;
  const textEncoder = entry.params.text_encoder;
  const lora = entry.params.lora;
  return {
    checkpoint: entry.model,
    ...(typeof textEncoder === 'string' ? { textEncoder } : {}),
    ...(typeof lora === 'string' ? { lora } : {}),
  };
}

/** `.cache/tela/server.json`: the one server a workspace started (HS-303). The API key is deliberately not in it. */
export const TelaServerRecordSchema = z
  .object({
    version: z.literal(1),
    /** The process id of the managed server. */
    pid: z.number().int().positive(),
    url: z.string().min(1),
    /** The version of the installed Tela; the server's own answer once it is ready. */
    telaVersion: z.string().min(1),
    start: z
      .object({
        checkpoint: z.string().min(1),
        textEncoder: z.string().min(1).optional(),
        lora: z.string().min(1).optional(),
        vramBudget: z.string().regex(SIZE),
      })
      .strict(),
    /** `user` (`tela start`) or `generation` (a generation on the tela provider that found no server). */
    startedFor: z.enum(['user', 'generation']),
    startedAt: z.string().min(1),
  })
  .strict();
export type TelaServerRecord = z.infer<typeof TelaServerRecordSchema>;

/** Where the managed server's record and log live in a workspace. */
export function telaServerPaths(root: string): { dir: string; record: string; log: string; lock: string } {
  const dir = join(resolve(root), '.cache', 'tela');
  return { dir, record: join(dir, 'server.json'), log: join(dir, 'server.log'), lock: join(dir, 'start.lock') };
}
