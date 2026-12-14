// ST-178: the provider table in core is the one place that names every provider with its facts. The schema enums,
// the CLI's provider options, the generation rules and the board read it; a provider name in a hand-written list
// elsewhere in `packages/` fails here.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProvider, providerConfigured } from '@coreslopper/providers';
import { wizardOptions } from '../packages/cli/src/board-wizard.ts';
import {
  AudioProviderKindSchema,
  ConfigError,
  ImageProviderKindSchema,
  LipSyncProviderKindSchema,
  PROVIDER_TABLE,
  ProviderKindSchema,
  VideoProviderKindSchema,
  boardCatalog,
  boardProviders,
  isFreePerGeneration,
  lengthFromAudio,
  loadModelsConfig,
  modelCatalog,
  providerChoices,
  providersOfHosting,
} from '@coreslopper/core';

const root = join(import.meta.dirname, '..');
const NAMES = PROVIDER_TABLE.map((row) => row.name);

describe('the provider table', () => {
  it('names every provider once, with its hosting and what it needs', () => {
    expect(NAMES).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast', 'mock']);
    expect(new Set(NAMES).size).toBe(NAMES.length);
    expect(Object.fromEntries(PROVIDER_TABLE.map((row) => [row.name, row.hosting]))).toEqual({
      fal: 'cloud',
      higgsfield: 'cloud',
      topview: 'cloud',
      comfyui: 'local',
      tela: 'local',
      vast: 'rented',
      mock: 'mock',
    });
    for (const row of PROVIDER_TABLE) {
      if (row.needsKey) expect('env' in row ? row.env : undefined, `${row.name} needs an .env name`).toMatch(/^[A-Z][A-Z0-9_]+$/);
    }
  });

  it('derives the provider enums of the schema from its model groups', () => {
    expect(ProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast', 'mock']);
    expect(ImageProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'mock']);
    expect(VideoProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast', 'mock']);
    expect(LipSyncProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast', 'mock']);
    expect(AudioProviderKindSchema.options).toEqual(['comfyui', 'mock']);
  });

  it('lists the mock first for the CLI and the board', () => {
    expect(providerChoices('image')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela']);
    expect(providerChoices('video')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
    expect(providerChoices('audio')).toEqual(['mock', 'comfyui']);
    expect(providersOfHosting('mock', 'cloud')).toEqual(['mock', 'fal', 'higgsfield', 'topview']);
    expect(providersOfHosting('mock', 'cloud', 'local')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela']);
    expect(boardProviders().map((row) => row.name)).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
  });

  it('knows which providers cost nothing per generation and take the clip length from the audio', () => {
    expect(NAMES.filter(isFreePerGeneration)).toEqual(['comfyui', 'tela', 'vast', 'mock']);
    expect(NAMES.filter(lengthFromAudio)).toEqual(['higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
  });
});

describe('what reads the table', () => {
  it('counts the workflows a workspace ships for ComfyUI only', async () => {
    const ws = await mkdtemp(join(tmpdir(), 'provider-table-'));
    try {
      await cp(join(root, 'config'), join(ws, 'config'), { recursive: true });
      await writeFile(join(ws, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
      await mkdir(join(ws, 'comfyui', 'workflows'), { recursive: true });
      expect(providerConfigured('comfyui', {}, ws)).toBe(true);
      expect(providerConfigured('comfyui', {})).toBe(false);
      // The environment is the one passed in: a `tela` in the developer's own home folder does not count.
      for (const name of ['fal', 'higgsfield', 'topview', 'tela', 'vast', 'mock'] as const) expect(providerConfigured(name, {}, ws)).toBe(false);
      expect((await wizardOptions(ws, {})).providers).toEqual({ fal: false, higgsfield: false, topview: false, comfyui: true, tela: false, vast: false });
    } finally {
      await rm(ws, { recursive: true, force: true });
    }
  });

  it('sends the table to the board with the catalog', async () => {
    const catalog = boardCatalog(modelCatalog(await loadModelsConfig(root)));
    expect(catalog.providers.map((row) => row.name)).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
    expect(catalog.providers.filter((row) => row.freePerGeneration).map((row) => [row.name, row.hosting])).toEqual([
      ['mock', 'mock'],
      ['comfyui', 'local'],
      ['tela', 'local'],
      ['vast', 'rented'],
    ]);
  });

  it('knows a provider is set up from the .env name of its row or its credential resolver', () => {
    expect(providerConfigured('fal', { FAL_KEY: 'k' })).toBe(true);
    expect(providerConfigured('fal', {})).toBe(false);
    expect(providerConfigured('vast', { VAST_API_KEY: ' ' })).toBe(false);
    expect(providerConfigured('higgsfield', { HF_API_KEY: 'k' })).toBe(true);
    expect(providerConfigured('topview', { TOPVIEW_API_KEY: 'k' })).toBe(true);
    expect(providerConfigured('comfyui', { COMFYUI_URL: 'http://localhost:8188' })).toBe(true);
    expect(providerConfigured('comfyui', {})).toBe(false);
    expect(providerConfigured('mock', { MOCK: '1' })).toBe(false);
  });

  it('counts tela as set up by TELA_URL or by an executable tela on the PATH or in the installer folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'provider-table-tela-'));
    try {
      const bin = join(dir, 'bin');
      await mkdir(bin);
      const none = { PATH: '', TELA_INSTALL_DIR: join(dir, 'nowhere') };
      expect(providerConfigured('tela', none)).toBe(false);
      expect(providerConfigured('tela', { ...none, TELA_URL: 'http://127.0.0.1:8765' })).toBe(true);
      expect(providerConfigured('tela', { ...none, TELA_URL: ' ' })).toBe(false);
      // A folder named tela, and a file that cannot be run, are no binary.
      await mkdir(join(bin, 'tela'));
      expect(providerConfigured('tela', { ...none, PATH: bin })).toBe(false);
      await rm(join(bin, 'tela'), { recursive: true });
      await writeFile(join(bin, 'tela'), '', { mode: 0o644 });
      expect(providerConfigured('tela', { ...none, PATH: bin })).toBe(false);
      await chmod(join(bin, 'tela'), 0o755);
      expect(providerConfigured('tela', { ...none, PATH: bin })).toBe(true);
      expect(providerConfigured('tela', { PATH: '', TELA_INSTALL_DIR: dir })).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads tela's installer folder from the HOME of the environment it is given, never the real home", async () => {
    const home = await mkdtemp(join(tmpdir(), 'provider-table-home-'));
    try {
      await mkdir(join(home, '.local', 'bin'), { recursive: true });
      await writeFile(join(home, '.local', 'bin', 'tela'), '', { mode: 0o755 });
      expect(providerConfigured('tela', { PATH: '', HOME: home })).toBe(true);
      expect(providerConfigured('tela', { PATH: '', HOME: join(home, 'elsewhere') })).toBe(false);
      // Without HOME an environment that is not the process's own has no installer folder: the answer does not depend on the host.
      expect(providerConfigured('tela', {})).toBe(false);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('refuses to create a tela provider with a ConfigError, which the queue does not retry or restart ComfyUI for', () => {
    expect(() => createProvider('tela')).toThrow(ConfigError);
    expect(() => createProvider('tela')).toThrow(/tela provider cannot generate yet/);
  });

  it('knows which providers run plain MiniMax H3 models: tela and vast', () => {
    expect(PROVIDER_TABLE.filter((row) => row.plainH3).map((row) => row.name)).toEqual(['tela', 'vast']);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [path] : [];
  });
}

/** One pass over a source file: its string literals, the `[...]` spans with the provider names inside, and its code without comments. */
function scan(source: string) {
  const literals: Array<{ text: string; start: number; end: number; line: number }> = [];
  const brackets: Array<{ line: number; names: Set<string> }> = [];
  const listed: Array<{ line: number; names: Set<string> }> = [];
  let code = '';
  let line = 1;
  for (let i = 0; i < source.length; ) {
    const char = source[i]!;
    const next = source[i + 1];
    if (char === '\n') {
      line++;
      code += char;
      i++;
    } else if (char === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (char === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      const stop = close < 0 ? source.length : close + 2;
      const lines = source.slice(i, stop).split('\n').length - 1;
      line += lines;
      code += '\n'.repeat(lines);
      i = stop;
    } else if (char === "'" || char === '"' || char === '`') {
      const start = i;
      const startLine = line;
      i++;
      while (i < source.length && source[i] !== char) {
        if (source[i] === '\\') i++;
        if (source[i] === '\n') line++;
        i++;
      }
      const text = source.slice(start + 1, i);
      literals.push({ text, start, end: i + 1, line: startLine });
      if ((NAMES as string[]).includes(text)) for (const open of brackets) open.names.add(text);
      code += source.slice(start, i + 1);
      i++;
    } else {
      if (char === '[') brackets.push({ line, names: new Set() });
      if (char === ']') {
        const closed = brackets.pop();
        if (closed) listed.push(closed);
      }
      code += char;
      i++;
    }
  }
  return { literals, listed, code };
}

/**
 * Where a file names two or more providers in one list, as the lines of the first of them:
 * - neighbouring string literals (`'fal', 'mock'`, `'fal' | 'mock'`, a union type), or one string "a | b";
 * - a `[...]` that holds two or more different provider names anywhere inside, e.g. a list of objects
 *   (`[{ value: 'fal', … }, { value: 'higgsfield', … }]`);
 * - a chain of comparisons with two different names (`p === 'a' || p === 'b'`), unless `chains` is off.
 * A false positive of the first shape is a path (`join(root, 'comfyui', 'vast')`): write it as one string.
 */
export function providerLists(source: string, options: { chains?: boolean } = {}): number[] {
  const words = NAMES.join('|');
  const inText = new RegExp(`\\b(${words})\\b\\s*[|,]\\s*\\b(${words})\\b`);
  const { literals, listed, code } = scan(source);
  const lines = new Set<number>();
  literals.forEach((literal, index) => {
    if (inText.test(literal.text)) lines.add(literal.line);
    const after = literals[index + 1];
    if (after && (NAMES as string[]).includes(literal.text) && (NAMES as string[]).includes(after.text) && /^[\s,|]*$/.test(source.slice(literal.end, after.start))) {
      lines.add(literal.line);
    }
  });
  for (const list of listed) if (list.names.size >= 2) lines.add(list.line);
  if (options.chains !== false) {
    const chain = new RegExp(`[!=]==\\s*['"](${words})['"]\\s*(?:\\|\\||&&)[^;'"\\n]*?[!=]==\\s*['"](${words})['"]`, 'g');
    for (const match of code.matchAll(chain)) {
      if (match[1] !== match[2]) lines.add(code.slice(0, match.index).split('\n').length);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

describe('provider lists outside the table', () => {
  it('finds a list of two providers and ignores a single name', () => {
    expect(providerLists("const a = ['fal', 'mock'];")).toEqual([1]);
    expect(providerLists("type T = 'comfyui' | 'vast';")).toEqual([1]);
    expect(providerLists("x.option('--visual <provider>', 'mock | fal | higgsfield');")).toEqual([1]);
    expect(providerLists("const a = [...visuals, 'comfyui', 'vast'];")).toEqual([1]);
    expect(providerLists("if (provider === 'fal') return 'mock';\n// ['fal', 'mock']")).toEqual([]);
    expect(providerLists("const a = ['fal', 'other'];")).toEqual([]);
  });

  it('finds a list of objects that carry provider names, and a comment inside a list', () => {
    expect(providerLists("const a = [\n  { value: 'mock', label: 'Mock' },\n  { value: 'fal', label: 'fal.ai' },\n];")).toEqual([1]);
    expect(providerLists("const a = [\n  'fal', // cloud\n  'mock',\n];")).toEqual([1]);
    expect(providerLists("const a = [{ value: 'fal' }];\nconst b = [{ value: 'mock' }];")).toEqual([]);
  });

  it('finds a chain of comparisons with two different providers', () => {
    expect(providerLists("const local = provider === 'comfyui' || provider === 'mock';")).toEqual([1]);
    expect(providerLists("if (a !== 'comfyui' && a !== 'vast' && a !== 'mock') {}")).toEqual([1]);
    expect(providerLists("const used = image === 'fal' || video === 'fal';")).toEqual([]);
    expect(providerLists("const local = provider === 'comfyui' || provider === 'mock';", { chains: false })).toEqual([]);
  });

  // generate.ts keeps the routing of the adapters (what ComfyUI does with a negative prompt, which provider takes an
  // audio start): HS-100's remainder, out of scope of ST-178. Its lists of names are still checked.
  const ROUTING_FILES = ['generate.ts'];

  it('keeps every list of two or more providers in packages/ inside the table', () => {
    const lists = ['core', 'providers', 'cli', 'remotion']
      .flatMap((pkg) => sourceFiles(join(root, 'packages', pkg, 'src')))
      .filter((file) => !file.endsWith('provider-table.ts'))
      .flatMap((file) =>
        providerLists(readFileSync(file, 'utf8'), { chains: !ROUTING_FILES.includes(basename(file)) }).map((line) => `${relative(root, file)}:${line}`),
      );
    expect(lists).toEqual([]);
  });
});
