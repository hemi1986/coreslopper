// ST-268 (task): the assets stage lists the world-shots skill, and the workspace's docs name world shots.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EPISODE_STAGES, MUSIC_VIDEO_STAGES, stagesFor } from '../packages/core/src/index.ts';

// Upstream the workspace's agent docs live in the payload; in a workspace they are at the root.
const AGENTS = existsSync('workspace/AGENTS.md') ? 'workspace/AGENTS.md' : 'AGENTS.md';

describe('the assets stage and world shots', () => {
  it('lists world-shots for the assets stage of every project kind', () => {
    for (const stages of [MUSIC_VIDEO_STAGES, EPISODE_STAGES, stagesFor('meme')]) {
      expect(stages.find((stage) => stage.id === 'assets')?.skills).toEqual(['remotion-motion', 'ai-clips', 'footage', 'world-shots']);
    }
  });
});

describe('the docs name world shots', () => {
  it.each([AGENTS, 'docs/pipeline.md'])('%s names the source, the commands and the files', (path) => {
    const text = readFileSync(path, 'utf8');
    for (const part of [
      'source `world`',
      'meridian install',
      'meridian status',
      'meridian run',
      'world plates',
      'world shots',
      'world render',
      'review-image',
      '--world',
      'sets/<set>/world/',
      'assets/worlds/',
    ]) {
      expect(text, part).toContain(part);
    }
  });
});

// Upstream the skills live in the payload; in a workspace they are under .claude/ at the root.
const CLAUDE = existsSync('workspace/.claude') ? 'workspace/.claude' : '.claude';
const read = (path: string): string => readFileSync(`${CLAUDE}/${path}`, 'utf8');

describe('the skills plan and render world shots', () => {
  it('storyboard plans a world shot only in a set listed for world shots, with a description to write from', () => {
    const text = read('skills/storyboard/SKILL.md');
    for (const part of [
      '## World shots',
      '`source: world`',
      'lists with the use `world shots` or `both`',
      'an AI clip on a rendered plate (`refs.plate`',
      'what moves, on which beat or line, and how the camera moves',
      'exactly one set in `refs.sets`',
      'no shot chains from a world shot',
    ]) {
      expect(text, part).toContain(part);
    }
  });

  it('world-shots gives the loop from the anchors to the final verdict', () => {
    const text = read('skills/world-shots/SKILL.md');
    expect(text).toMatch(/^---\nname: world-shots\ndescription: .+\nlicense: MIT\n---\n/);
    const steps = [
      'world shots <project> --json',
      'studio-camera',
      'meridian run -- plan',
      'inspect',
      'assets/worlds/<shot>.yaml',
      'world render <project> --plan',
      'world render <project> --draft',
      'review-image <project> --world <shot>',
      'world render <project>`',
      'A verdict on a draft does not count for the final world render.',
    ];
    let at = 0;
    for (const step of steps) {
      const found = text.indexOf(step, at);
      expect(found, step).toBeGreaterThanOrEqual(0);
      at = found;
    }
  });

  it('world-shots says what a refusal means, when to stop, and what the GPU costs', () => {
    const text = read('skills/world-shots/SKILL.md');
    for (const part of [
      '**Unsolved camera**',
      '**Hidden target**',
      '**Flat frames**',
      'After three failed verdicts for one shot, stop work on it and write a report',
      'about 2 s a frame and orientation at 1920x1080 on a recent mid-range GPU',
      '`world render` never runs beside a local generation batch',
    ]) {
      expect(text, part).toContain(part);
    }
  });

  it('ai-clips takes a rendered plate like any other plate, and the package world goes to world-shots', () => {
    expect(read('skills/ai-clips/SKILL.md')).toContain('A rendered plate – filed by `world plates` from a set world – is a plate like any other');
    expect(read('commands/video-next.md')).toContain('`world-shots` for `world`');
    expect(read('agents/stage-runner.md')).toContain('`world` (skill `world-shots`)');
  });
});
