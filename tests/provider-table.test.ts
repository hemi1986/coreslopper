// ST-178: the provider table in core is the one place that names every provider with its facts. The schema enums,
// the CLI's provider options, the generation rules and the board read it; a provider name in a hand-written list
// elsewhere in `packages/` fails here.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { providerConfigured } from '@coreslopper/providers';
import {
  AudioProviderKindSchema,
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
  providerNames,
  providersOfKind,
} from '@coreslopper/core';

const root = join(import.meta.dirname, '..');
const NAMES = PROVIDER_TABLE.map((row) => row.name);

describe('the provider table', () => {
  it('names every provider once, with its kind and what it needs', () => {
    expect(NAMES).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'vast', 'mock']);
    expect(new Set(NAMES).size).toBe(NAMES.length);
    expect(Object.fromEntries(PROVIDER_TABLE.map((row) => [row.name, row.kind]))).toEqual({
      fal: 'cloud',
      higgsfield: 'cloud',
      topview: 'cloud',
      comfyui: 'local',
      vast: 'rented',
      mock: 'mock',
    });
    for (const row of PROVIDER_TABLE) {
      if (row.needsKey) expect('env' in row ? row.env : undefined, `${row.name} needs an .env name`).toMatch(/^[A-Z][A-Z0-9_]+$/);
    }
  });

  it('derives the provider enums of the schema from its model groups', () => {
    expect(ProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'vast', 'mock']);
    expect(ImageProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'mock']);
    expect(VideoProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'vast', 'mock']);
    expect(LipSyncProviderKindSchema.options).toEqual(['fal', 'higgsfield', 'topview', 'comfyui', 'vast', 'mock']);
    expect(AudioProviderKindSchema.options).toEqual(['comfyui', 'mock']);
    expect(providerNames('audio')).toEqual(AudioProviderKindSchema.options);
  });

  it('lists the mock first for the CLI and the board', () => {
    expect(providerChoices('image')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui']);
    expect(providerChoices('video')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'vast']);
    expect(providerChoices('audio')).toEqual(['mock', 'comfyui']);
    expect(providersOfKind('mock', 'cloud')).toEqual(['mock', 'fal', 'higgsfield', 'topview']);
    expect(providersOfKind('mock', 'cloud', 'local')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui']);
    expect(boardProviders().map((row) => row.name)).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'vast']);
  });

  it('knows which providers cost nothing per generation and take the clip length from the audio', () => {
    expect(NAMES.filter(isFreePerGeneration)).toEqual(['comfyui', 'vast', 'mock']);
    expect(NAMES.filter(lengthFromAudio)).toEqual(['higgsfield', 'topview', 'comfyui', 'vast']);
  });
});

describe('what reads the table', () => {
  it('sends the table to the board with the catalog', async () => {
    const catalog = boardCatalog(modelCatalog(await loadModelsConfig(root)));
    expect(catalog.providers).toEqual(boardProviders());
    expect(catalog.providers.filter((row) => row.freePerGeneration).map((row) => [row.name, row.kind])).toEqual([
      ['mock', 'mock'],
      ['comfyui', 'local'],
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
    expect(providerConfigured('mock', { MOCK: '1' })).toBe(false);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [path] : [];
  });
}

/** The string literals of a source file, comments skipped, each with its line. */
function stringLiterals(source: string): Array<{ text: string; start: number; end: number; line: number }> {
  const found: Array<{ text: string; start: number; end: number; line: number }> = [];
  let line = 1;
  for (let i = 0; i < source.length; ) {
    const char = source[i]!;
    const next = source[i + 1];
    if (char === '\n') {
      line++;
      i++;
    } else if (char === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (char === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      const stop = close < 0 ? source.length : close + 2;
      line += source.slice(i, stop).split('\n').length - 1;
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
      found.push({ text: source.slice(start + 1, i), start, end: i + 1, line: startLine });
      i++;
    } else {
      i++;
    }
  }
  return found;
}

/** Where a file names two or more providers in one list: neighbouring string literals, or one string "a | b". */
export function providerLists(source: string): number[] {
  const words = NAMES.join('|');
  const inText = new RegExp(`\\b(${words})\\b\\s*[|,]\\s*\\b(${words})\\b`);
  const literals = stringLiterals(source);
  const lines = new Set<number>();
  literals.forEach((literal, index) => {
    if (inText.test(literal.text)) lines.add(literal.line);
    const after = literals[index + 1];
    if (after && (NAMES as string[]).includes(literal.text) && (NAMES as string[]).includes(after.text) && /^[\s,|]*$/.test(source.slice(literal.end, after.start))) {
      lines.add(literal.line);
    }
  });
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

  it('keeps every list of two or more providers in packages/ inside the table', () => {
    const lists = ['core', 'providers', 'cli', 'remotion']
      .flatMap((pkg) => sourceFiles(join(root, 'packages', pkg, 'src')))
      .filter((file) => !file.endsWith('provider-table.ts'))
      .flatMap((file) => providerLists(readFileSync(file, 'utf8')).map((line) => `${relative(root, file)}:${line}`));
    expect(lists).toEqual([]);
  });
});
