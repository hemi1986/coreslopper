// The tela provider was removed (ST-207, ADR 0071 rejected): a workspace that still names it gets one message that
// says what to choose instead, not a list of valid names or the errors of the fields only tela had.
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import {
  BenchTargetSchema,
  ModelChoiceSchema,
  ProvidersSchema,
  ValidationError,
  VideoProviderKindSchema,
  loadModelsConfig,
  parseYamlText,
  removedProviderMessage,
} from '@coreslopper/core';
import { validateChoice } from '../packages/cli/src/init-command.ts';
import { removedSettingsChecks } from '../packages/cli/src/doctor.ts';

const ROOT = join(import.meta.dirname, '..');
const REMOVED = /the provider "tela" was removed from coreslopper \(ADR 0071, rejected\): choose comfyui for your own GPU, vast for a rented GPU, or a cloud provider instead/;

function details(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof ValidationError) return error.details;
    throw error;
  }
  throw new Error('no error');
}

describe('a workspace that still names tela', () => {
  it('a provider enum says tela was removed and what to choose instead', () => {
    const result = VideoProviderKindSchema.safeParse('tela');
    expect(result.success).toBe(false);
    expect(result.error!.issues[0]!.message).toMatch(REMOVED);
    // Another unknown name keeps the usual message.
    expect(VideoProviderKindSchema.safeParse('telaa').error!.issues[0]!.message).not.toMatch(REMOVED);
    expect(removedProviderMessage('comfyui')).toBeUndefined();
  });

  it('a project names the file and the field', () => {
    const lines = details(() => parseYamlText(stringify({ providers: { image: 'comfyui', video: 'tela' } }), 'projects/demo/project.yaml', z.object({ providers: ProvidersSchema })));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^providers\.video: /);
    expect(lines[0]).toMatch(REMOVED);
    const choice = ModelChoiceSchema.safeParse({ video: { provider: 'tela', model: 'minimax-h3' } });
    expect(choice.error!.issues.map((issue) => issue.message)).toEqual([expect.stringMatching(REMOVED)]);
  });

  it('a catalog with a tela model gives only the removed-provider line, not the errors of its tela fields', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'removed-tela-'));
    try {
      await mkdir(join(dir, 'config'));
      const shipped = parse(await readFile(join(ROOT, 'config', 'models.yaml'), 'utf8')) as { catalog: unknown[] };
      shipped.catalog.push({
        provider: 'tela',
        id: 'minimax-h3',
        label: 'MiniMax H3 (Tela)',
        operations: { text_to_video: { model: 'h3.safetensors', default: true, requires: ['minimax-h3'] }, video_edit: { model: 'h3.safetensors', default: true } },
      });
      await writeFile(join(dir, 'config', 'models.yaml'), stringify(shipped));
      const error = await loadModelsConfig(dir).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).message).toBe(`Invalid ${join(dir, 'config', 'models.yaml')}`);
      expect((error as ValidationError).details).toEqual([expect.stringMatching(new RegExp(`^catalog\\.${shipped.catalog.length - 1}\\.provider: .*${REMOVED.source}`))]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('a bench target and a CLI option say the same', () => {
    const target = BenchTargetSchema.safeParse({ provider: 'tela', tela_url: 'http://127.0.0.1:8765', operations: { textToVideo: {} } });
    expect(target.error!.issues.some((issue) => REMOVED.test(issue.message))).toBe(true);
    expect(() => validateChoice('tela', ['mock', 'comfyui', 'vast'], 'video provider')).toThrow(REMOVED);
    expect(() => validateChoice('nope', ['mock', 'comfyui'], 'video provider')).toThrow('Use one of: mock, comfyui.');
  });

  it('doctor names Tela settings left in .env', () => {
    expect(removedSettingsChecks({ COMFYUI_URL: 'http://127.0.0.1:8188' })).toEqual([]);
    expect(removedSettingsChecks({ TELA_URL: ' ' })).toEqual([]);
    const [check] = removedSettingsChecks({ TELA_VRAM_BUDGET: 'auto', TELA_URL: 'http://127.0.0.1:8765' });
    expect(check).toMatchObject({ ok: false, required: false, group: 'workspace' });
    expect(check!.detail).toMatch(/^TELA_URL, TELA_VRAM_BUDGET in \.env belong to the removed tela provider and do nothing; delete them/);
  });
});
