import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boardServesFile } from '@coreslopper/core';
import { validateSurface } from '@coreslopper/core/surface';

// ST-165: the skills ask on the board where the user has to look or listen, and the autonomous stages do not.
const SKILL = 'workspace/.claude/skills/board-questions/';
const read = (path: string) => readFileSync(path, 'utf8');
const EXAMPLES = ['still-choice.json', 'voice-choice.json', 'choice-with-text.json'];

describe('board-questions skill', () => {
  it.each(EXAMPLES)('%s passes validateSurface as a question', (name) => {
    // Every file the example shows exists for the check, so only the catalog and the board's own rules apply.
    const faults = validateSurface(read(`${SKILL}examples/${name}`), 'question', { owner: 'project', exists: (path) => boardServesFile('project', path) });
    expect(faults).toEqual([]);
  });

  it('names exactly the three examples, and each of them in the skill', () => {
    expect(readdirSync(`${SKILL}examples`).sort()).toEqual([...EXAMPLES].sort());
    const skill = read(`${SKILL}SKILL.md`);
    for (const name of EXAMPLES) expect(skill).toContain(`examples/${name}`);
    expect(skill).toContain('catalog.md');
  });

  it('keeps its frontmatter to name, description and license', () => {
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(read(`${SKILL}SKILL.md`))![1]!;
    expect(frontmatter.split('\n').map((line) => line.split(':')[0])).toEqual(['name', 'description', 'license']);
  });

  it('tells the agent to wait with a Bash timeout of 600000 and to act on every result', () => {
    const skill = read(`${SKILL}SKILL.md`);
    expect(skill).toContain('`timeout` set to `600000`');
    for (const status of ['answered', 'open', 'left-open', 'dismissed']) expect(skill).toContain(`\`${status}\` →`);
  });
});

describe('the skills that ask on the board', () => {
  it.each([
    ['assembly-render', 'still-<shot>', "the art director's best stays"],
    ['new-series', 'voice-<character id>', 'ask in the conversation instead'],
    ['character-bible', 'voice-<character id>', 'ask in the conversation instead'],
    ['new-meme', 'sound-<moment>', 'ask in the conversation instead'],
  ])('%s names its question, its key form and what holds when the user dismisses', (skill, key, dismissed) => {
    const text = read(`workspace/.claude/skills/${skill}/SKILL.md`);
    expect(text).toContain('.claude/skills/board-questions/SKILL.md');
    expect(text).toContain('**Question:**');
    expect(text).toContain(`**Key:** \`${key}\``);
    expect(text).toMatch(new RegExp(`\\*\\*Dismissed:\\*\\* ${dismissed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'));
  });

  it('keeps the autonomous stage runner and ai-clips from asking', () => {
    for (const path of ['workspace/.claude/agents/stage-runner.md', 'workspace/.claude/skills/ai-clips/SKILL.md']) {
      expect(read(path), path).not.toMatch(/cli -- ask\b/);
    }
    expect(read('workspace/.claude/agents/stage-runner.md')).toContain('you put no question on the board');
  });

  it('sends a grilling question about files to the board in the workspace rules, and lists ask', () => {
    const agents = read('workspace/AGENTS.md');
    expect(agents).toContain('goes to the board (`board-questions`, `ask`)');
    expect(agents).toContain('`npm run cli -- ask <project>');
  });
});
