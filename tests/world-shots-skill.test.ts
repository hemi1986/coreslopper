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
