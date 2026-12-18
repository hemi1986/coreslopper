// The shipped `camera-shots` bench set (ST-219): five camera shots from one character sheet, each as an H3 reference
// prompt and as the same Flex prompt, so plain MiniMax H3 and Pika H3 Flex can be compared (ADR 0072 decision 4).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  benchPaths,
  cameraShot,
  checkH3Prompt,
  flexSections,
  h3Frames,
  loadBenchCases,
  renderFlexPrompt,
  renderH3Prompt,
  repoRoot,
  selectBenchCases,
  type BenchCase,
} from '@coreslopper/core';

/** The story's five shots, in the order their case files sort. */
const SHOTS = ['aerial-pullback', 'crash-zoom-in', 'dutch-angle', 'orbit-360', 'whip-pan'];

async function cameraCases(): Promise<BenchCase[]> {
  return selectBenchCases(await loadBenchCases(benchPaths()), { set: 'camera-shots' });
}

/** The camera clause of a shot's recipe as a pattern: every `{SLOT}` of its shot line matches the case's words. */
function shotLine(slug: string): RegExp {
  const recipe = readFileSync(join(repoRoot(), 'workspace/.claude/skills/h3-camera-shots/shots', `${slug}.md`), 'utf8');
  const block = /## Machine-readable\s+```json\s+([\s\S]*?)```/.exec(recipe)![1]!;
  const line = (JSON.parse(block) as { shot_line: string }).shot_line;
  const literals = line.split(/\{[A-Z0-9_]+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(literals.join('.+?'));
}

/** A prompt's sections with their white space collapsed, without the lines only one of the two forms writes. */
function sections(prompt: string): Record<string, string> {
  return Object.fromEntries(
    flexSections(prompt)
      .filter((section) => section.name !== 'non_diegetic_music')
      .map((section) => [
        section.name,
        section.body.replace('No audio reference is used in this generation.', '').replace(/\s+/g, ' ').trim(),
      ]),
  );
}

describe('camera-shots bench set', () => {
  it('holds the five camera shots, each from the same one character sheet', async () => {
    const cases = await cameraCases();
    expect(cases.map((benchCase) => benchCase.id)).toEqual(SHOTS.map((slug) => `camera-${slug}`));
    for (const benchCase of cases) {
      expect(benchCase, benchCase.id).toMatchObject({
        sets: ['camera-shots'],
        operation: 'referenceToVideo',
        role: 'video.reference_to_video',
        fixtures: { sheet: { from: 'camera-shots/character-sheet.png' } },
        inputs: { references: ['sheet'] },
      });
    }
  });

  it('gives each shot an H3 reference prompt with the camera clause of its recipe, at the library length', async () => {
    const cases = await cameraCases();
    expect(cases).toHaveLength(SHOTS.length);
    for (const benchCase of cases) {
      const slug = benchCase.id.replace(/^camera-/, '');
      expect(() =>
        checkH3Prompt(benchCase.h3!, {
          form: 'ref',
          model: 'comfyui/minimax-h3',
          seconds: benchCase.durationSeconds!,
          references: { images: 1, videos: 0, audios: 0 },
        }),
      ).not.toThrow();
      expect(renderH3Prompt(benchCase.h3!), slug).toMatch(shotLine(slug));
      expect(renderH3Prompt(benchCase.h3!)).toContain('[reference generation]');
      expect(h3Frames(benchCase.durationSeconds!), slug).toBe(cameraShot(slug)!.frames);
    }
  });

  it('writes the Flex prompt of each shot with the same words as its H3 prompt', async () => {
    const cases = await cameraCases();
    expect(cases).toHaveLength(SHOTS.length);
    for (const benchCase of cases) {
      expect(sections(renderFlexPrompt(benchCase.flex!)), benchCase.id).toEqual(sections(renderH3Prompt(benchCase.h3!)));
    }
  });
});
