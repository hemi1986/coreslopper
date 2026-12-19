// ST-255 (task): the set-world skill is a stage skill of style-character and the skills that write sets point to it.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { EPISODE_STAGES, MUSIC_VIDEO_STAGES, stagesFor } from '../packages/core/src/index.ts';

// Upstream the skills live in the workspace payload; in a workspace they are at the root.
const SKILLS = existsSync('workspace/.claude/skills/set-world') ? 'workspace/.claude/skills' : '.claude/skills';
const read = (skill: string): string => readFileSync(`${SKILLS}/${skill}/SKILL.md`, 'utf8');

describe('the set-world skill', () => {
  it('style-character lists set-world for every project kind that has the stage', () => {
    for (const stages of [MUSIC_VIDEO_STAGES, EPISODE_STAGES, stagesFor('meme')]) {
      const stage = stages.find((candidate) => candidate.id === 'style-character');
      if (stage) expect(stage.skills).toEqual(['style-bible', 'character-bible', 'set-world']);
    }
    expect(MUSIC_VIDEO_STAGES.find((stage) => stage.id === 'style-character')?.skills).toContain('set-world');
  });

  it('has only name, description and license in its frontmatter', () => {
    const match = read('set-world').match(/^---\n([\s\S]*?)\n---\n/);
    const front = parseYaml(match![1]!) as Record<string, string>;
    expect(Object.keys(front).sort()).toEqual(['description', 'license', 'name']);
    expect(front.name).toBe('set-world');
  });

  it('says when it applies, the steps, the refusal limit, the media rule and the wish', () => {
    const skill = read('set-world');
    for (const part of [
      '`## Set worlds`',
      '"ready": true',
      'already holds a venue file',
      '.agents/skills/studio-stage',
      'studio-world',
      'studio-assets',
      'studio-references',
      'studio-lighting',
      'studio-materials',
      'docs/Szenenbau.md',
      'meridian run -- catalog --json',
      'describe <asset>',
      'studio/prefabs/',
      'world plates <target> --set <set> --plan',
      'world plates <target> --set <set>`',
      'art director',
      'After 3 failed attempts',
      'ref-add',
      '--credit',
      '--rights',
      'the web supplies none',
      'Wish for Meridian',
      'the installation is never edited',
    ]) {
      expect(skill, part).toContain(part);
    }
  });

  it('style-bible and new-series point to it where they write sets and plates', () => {
    expect(read('style-bible')).toContain('.claude/skills/set-world/SKILL.md');
    expect(read('new-series')).toContain('.claude/skills/set-world/SKILL.md');
    // The exception sits in the generate step itself, before an agent has generated the plates.
    expect(read('style-bible')).toMatch(/Generate each plate empty[^\n]*except a plate with a `view`/);
    expect(read('new-series')).toMatch(/\*\*Plates\*\*: one empty frame per plate, except a plate with a `view`/);
  });
});
