import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, autoVramBudget, compareVersions, isLoopbackHost, loadModelsConfig, parseTelaVersion, telaSettings, telaStartModel } from '../packages/core/src/index.ts';
import { startTela, type TelaStartDeps } from '../packages/cli/src/tela-server.ts';

describe('the settings of the Tela server', () => {
  it('has the defaults of the story', () => {
    expect(telaSettings({}, '/home/me')).toEqual({
      url: 'http://127.0.0.1:8765',
      vramBudget: 'auto',
      bin: 'tela',
      models: '/home/me/.tela/models',
      startTimeoutMinutes: 20,
    });
  });

  it('reads the values of .env and treats a blank one as unset', () => {
    expect(
      telaSettings({ TELA_URL: 'http://localhost:9000/', TELA_API_KEY: 'k', TELA_VRAM_BUDGET: '12GB', TELA_BIN: '/opt/tela', TELA_MODELS: '~/m', TELA_START_TIMEOUT_MINUTES: '5' }, '/home/me'),
    ).toEqual({ url: 'http://localhost:9000', apiKey: 'k', vramBudget: '12gb', bin: '/opt/tela', models: '/home/me/m', startTimeoutMinutes: 5 });
    expect(telaSettings({ TELA_URL: '  ', TELA_START_TIMEOUT_MINUTES: '' }, '/h').startTimeoutMinutes).toBe(20);
  });

  it.each([
    [{ TELA_URL: 'not a url' }, 'TELA_URL'],
    [{ TELA_URL: 'ftp://127.0.0.1:1' }, 'http://'],
    [{ TELA_URL: 'http://user:hunter2@127.0.0.1:8765' }, 'TELA_API_KEY'],
    [{ TELA_URL: 'http://127.0.0.1:8765/?x=1' }, 'query'],
    [{ TELA_URL: 'http://127.0.0.1:8765/#top' }, 'fragment'],
    [{ TELA_VRAM_BUDGET: 'lots' }, 'TELA_VRAM_BUDGET'],
    [{ TELA_VRAM_BUDGET: '0gb' }, 'TELA_VRAM_BUDGET'],
    [{ TELA_START_TIMEOUT_MINUTES: '0' }, 'from 1 to 120'],
    [{ TELA_START_TIMEOUT_MINUTES: '121' }, 'from 1 to 120'],
    [{ TELA_START_TIMEOUT_MINUTES: '1.5' }, 'from 1 to 120'],
  ])('refuses %j as a configuration error', (env, text) => {
    expect(() => telaSettings(env, '/h')).toThrow(ConfigError);
    expect(() => telaSettings(env, '/h')).toThrow(text);
    expect(() => telaSettings(env, '/h')).not.toThrow(/hunter2/);
  });

  it('does not print a password of a URL that does not parse', () => {
    expect(() => telaSettings({ TELA_URL: 'http://user:hunter2@[bad' }, '/h')).toThrow(ConfigError);
    expect(() => telaSettings({ TELA_URL: 'http://user:hunter2@[bad' }, '/h')).not.toThrow(/hunter2/);
  });
});

describe('the rules around a Tela server', () => {
  it('turns auto into three quarters of the GPU memory in whole GB', () => {
    expect(autoVramBudget(16_302)).toBe('12gb');
    expect(autoVramBudget(24_564)).toBe('18gb');
    expect(autoVramBudget(8_192)).toBe('6gb');
    expect(autoVramBudget(10_240)).toBe('7gb');
    expect(autoVramBudget(0)).toBeUndefined();
    expect(autoVramBudget(Number.NaN)).toBeUndefined();
  });

  it('compares versions by number, not by text', () => {
    expect(parseTelaVersion('sfumato tela 0.5.21 (abi v5)')).toBe('0.5.21');
    expect(parseTelaVersion('no version')).toBeUndefined();
    expect(compareVersions('0.5.20', '0.5.21')).toBeLessThan(0);
    expect(compareVersions('0.5.100', '0.5.21')).toBeGreaterThan(0);
    expect(compareVersions('0.6.0', '0.5.21')).toBeGreaterThan(0);
    expect(compareVersions('0.5.21', '0.5.21')).toBe(0);
  });

  it.each([
    ['127.0.0.1', true],
    ['127.1.2.3', true],
    ['localhost', true],
    ['[::1]', true],
    ['192.168.1.5', false],
    ['tela.example.com', false],
    ['127.0.0.1.example.com', false],
  ])('knows whether %s is the loopback address', (host, loopback) => {
    expect(isLoopbackHost(host)).toBe(loopback);
  });

  it('takes the start settings of a tela model from the catalog', async () => {
    const models = await loadModelsConfig();
    expect(telaStartModel(models)).toEqual({
      checkpoint: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
      textEncoder: 'qwen3vl_32b_minimax_h3_int4.safetensors',
      lora: 'pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch',
    });
    expect(telaStartModel(models, 'ideogram-4.6').checkpoint).toBe('ideogram_4.6_int8_convrot.safetensors');
    expect(() => telaStartModel(models, 'nope')).toThrow(/lists no tela model "nope".*minimax-h3/);
  });
});

describe('tela start refuses before it starts anything', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tela-refuse-'));
    await mkdir(join(root, 'config'), { recursive: true });
    for (const file of ['models.yaml', 'tela-models.yaml']) await copyFile(join(import.meta.dirname, '..', 'config', file), join(root, 'config', file));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const refused = (): typeof fetch => (async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  }) as typeof fetch;
  const noSpawn: TelaStartDeps = {
    fetchImpl: refused(),
    spawnServer: () => {
      throw new Error('must not start');
    },
    home: '/h',
  };

  it('names the install hint when there is no tela binary', async () => {
    await expect(startTela({ root, env: {}, deps: { ...noSpawn, findBinary: () => undefined } })).rejects.toThrow(
      'Tela is not installed: no "tela" on the PATH. Install it as docs/providers.md describes, or set TELA_BIN.',
    );
  });

  it('never starts a server on another host', async () => {
    await expect(startTela({ root, env: { TELA_URL: 'http://192.168.1.5:8765' }, deps: { ...noSpawn, findBinary: () => '/bin/tela' } })).rejects.toThrow(
      /starts a server on this computer only/,
    );
  });

  it('stops at an invalid setting before it looks for a server', async () => {
    const deps = { ...noSpawn, fetchImpl: (() => {
      throw new Error('must not ask');
    }) as unknown as typeof fetch };
    await expect(startTela({ root, env: { TELA_START_TIMEOUT_MINUTES: '500' }, deps })).rejects.toThrow(ConfigError);
  });

  it('refuses a port that another program answers on', async () => {
    const other = (async () => new Response('<html>nginx</html>', { status: 200 })) as unknown as typeof fetch;
    await expect(startTela({ root, env: {}, deps: { ...noSpawn, fetchImpl: other, findBinary: () => '/bin/tela' } })).rejects.toMatchObject({ reason: 'port' });
  });

  it('asks for a budget when auto cannot read the GPU', async () => {
    const deps: TelaStartDeps = { ...noSpawn, findBinary: () => '/bin/tela', runVersion: async () => 'tela 0.5.21', readGpuMemory: async () => undefined };
    await expect(startTela({ root, env: {}, deps })).rejects.toMatchObject({ reason: 'gpu-memory' });
  });
});
