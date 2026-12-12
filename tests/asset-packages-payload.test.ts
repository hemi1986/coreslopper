import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ST-157: the workspace payload runs the assets stage as asset packages, one stage runner each.
const read = (path: string) => readFileSync(path, 'utf8');

describe('asset packages in the workspace payload', () => {
  it('lets /video-next loop assets-plan and dispatch one runner per package', () => {
    const command = read('workspace/.claude/commands/video-next.md');
    expect(command).toContain('npm run cli -- assets-plan projects/<slug> --next');
    expect(command).toContain('All asset packages done.');
    expect(command).toContain('`remotion-motion` for `component:<Name>`, `ai-clips` for `batch:<n>`');
    expect(command).toContain('stage-fail');
  });

  it('keeps a runner to its package and names its context rules', () => {
    const runner = read('workspace/.claude/agents/stage-runner.md');
    expect(runner).not.toMatch(/batch by the project's `asset_batch_size`/);
    expect(runner).toContain('npm run cli -- storyboard projects/<slug>');
    expect(runner).toContain('at most one sheet per package');
    expect(runner).toContain('review-image projects/<slug> --component <Name>');
  });

  it('tells no runner to process every batch of the stage', () => {
    for (const path of [
      'workspace/AGENTS.md',
      'workspace/.claude/agents/stage-runner.md',
      'workspace/.claude/commands/video-next.md',
      'workspace/.claude/skills/ai-clips/SKILL.md',
    ]) {
      expect(read(path), path).not.toMatch(/report each batch|Asset production is batched/);
    }
  });
});
