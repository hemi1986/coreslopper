// storyboard (ST-156): a stage runner reads storyboard.yaml in excerpts – the header, a few shots, the shots of a
// component or a section – each block with the line range a Read with offset and limit returns.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readStoryboardExcerpt, storyboardExcerpt, storyboardLayout } from '../packages/cli/src/storyboard-excerpt.ts';

const STORYBOARD = `version: 1
timing: timing.effective.json
# planned components
components:
  - name: TowerCollapse
    purpose: The tower falls in the chorus.
shots:
  - id: shot-001
    section: intro
    start: { type: section, id: intro, edge: start }
    end: { type: section, id: intro, edge: end }
    source: motion
    description: The title.
    motion:
      component: TitleCard

  - id: shot-002
    section: verse_1
    start: { type: time, seconds: 2 }
    end: { type: time, seconds: 4 }
    source: ai-clip
    description: A street at night.
    prompts:
      keyframe: a street
  - id: shot-003
    section: chorus_1
    start: { type: time, seconds: 4 }
    end: { type: time, seconds: 6 }
    source: motion
    description: The tower falls.
    motion:
      component: TowerCollapse
  - id: shot-004
    section: chorus_1
    start: { type: time, seconds: 6 }
    end: { type: time, seconds: 8 }
    source: mixed
    description: Dust over the street.
    layers:
      - type: ai-clip
        zIndex: 0
      - type: motion
        component: TowerCollapse
        zIndex: 1
  - id: shot-005
    section: chorus_1
    start: { type: time, seconds: 8 }
    end: { type: time, seconds: 10 }
    source: ai-clip
    description: The crowd looks up.
    motion:
      props:
        overlay:
          - component: TowerCollapse
  - id: shot-006
    section: outro
    start: { type: time, seconds: 10 }
    end: { type: time, seconds: 12 }
    source: footage
    description: The end.
`;

const fileLines = STORYBOARD.split('\n');

/** What a Read with offset and limit returns for a printed range. */
const read = (from: number, to: number) => fileLines.slice(from - 1, from - 1 + (to - from + 1)).join('\n');

/** The printed blocks: their range and their lines. */
function blocks(output: string) {
  return output.split(/^(?=# lines )/m).map((chunk) => {
    const [head, ...body] = chunk.replace(/\n$/, '').split('\n');
    const [from, to] = /^# lines (\d+)-(\d+)$/.exec(head!)!.slice(1).map(Number) as [number, number];
    return { from, to, text: body.join('\n') };
  });
}

const ids = (output: string) => blocks(output).map((entry) => /- id: (shot-\d+)/.exec(entry.text)?.[1] ?? 'header');

describe('storyboard excerpts', () => {
  it('--shots shot-003..shot-005 prints exactly those three shot blocks with their line ranges in the file', () => {
    const output = storyboardExcerpt(STORYBOARD, { shots: 'shot-003..shot-005' });
    expect(ids(output)).toEqual(['shot-003', 'shot-004', 'shot-005']);
    expect(blocks(output).map(({ from, to }) => [from, to])).toEqual([
      [25, 32],
      [33, 44],
      [45, 54],
    ]);
  });

  it('a list of ids prints those shots in storyboard order, each once', () => {
    expect(ids(storyboardExcerpt(STORYBOARD, { shots: 'shot-006,shot-001,shot-006' }))).toEqual(['shot-001', 'shot-006']);
  });

  it('--component TowerCollapse prints the shots that name it as component, layer or overlay', () => {
    expect(ids(storyboardExcerpt(STORYBOARD, { component: 'TowerCollapse' }))).toEqual(['shot-003', 'shot-004', 'shot-005']);
  });

  it('--section prints the shots of the section', () => {
    expect(ids(storyboardExcerpt(STORYBOARD, { section: 'chorus_1' }))).toEqual(['shot-003', 'shot-004', 'shot-005']);
  });

  it('--header prints everything before shots:, the components list included', () => {
    const [header] = blocks(storyboardExcerpt(STORYBOARD, { header: true }));
    expect(header).toEqual({ from: 1, to: 6, text: fileLines.slice(0, 6).join('\n') });
    expect(header!.text).toContain('name: TowerCollapse');
  });

  it('--header also prints keys that stand after the shots list', () => {
    const text = `version: 1\nshots:\n  - id: shot-001\n    section: intro\ncomponents:\n  - name: Late\n    purpose: Last.\n`;
    expect(blocks(storyboardExcerpt(text, { header: true }))).toEqual([
      { from: 1, to: 1, text: 'version: 1' },
      { from: 5, to: 7, text: 'components:\n  - name: Late\n    purpose: Last.' },
    ]);
  });

  it('selections combine: the header first, then the shots in storyboard order', () => {
    expect(ids(storyboardExcerpt(STORYBOARD, { header: true, shots: 'shot-006', section: 'intro' }))).toEqual(['header', 'shot-001', 'shot-006']);
  });

  it('without a selection the index lists every shot with its line range', () => {
    const index = storyboardExcerpt(STORYBOARD).split('\n');
    expect(index).toHaveLength(6);
    expect(index.map((line) => line.split(/\s+/))).toEqual([
      ['shot-001', '8-15', 'intro', 'motion', 'TitleCard'],
      ['shot-002', '17-24', 'verse_1', 'ai-clip', '-'],
      ['shot-003', '25-32', 'chorus_1', 'motion', 'TowerCollapse'],
      ['shot-004', '33-44', 'chorus_1', 'mixed', 'TowerCollapse'],
      ['shot-005', '45-54', 'chorus_1', 'ai-clip', 'TowerCollapse'],
      ['shot-006', '55-60', 'outro', 'footage', '-'],
    ]);
  });

  it('a line range printed is the range a Read with offset and limit returns for that block', () => {
    const output = storyboardExcerpt(STORYBOARD, { header: true, shots: 'shot-001..shot-006' });
    const printed = blocks(output);
    expect(printed).toHaveLength(7);
    for (const entry of printed) expect(entry.text).toBe(read(entry.from, entry.to));
    for (const shot of storyboardLayout(STORYBOARD).shots) expect(read(shot.from, shot.to)).toMatch(new RegExp(`^  - id: ${shot.id}\\n[\\s\\S]*\\S$`));
  });

  it('an unknown shot, section or component is an error naming it', () => {
    expect(() => storyboardExcerpt(STORYBOARD, { shots: 'shot-003..shot-099' })).toThrow('no shot shot-099');
    expect(() => storyboardExcerpt(STORYBOARD, { shots: 'shot-001,shot-042' })).toThrow('no shot shot-042');
    expect(() => storyboardExcerpt(STORYBOARD, { section: 'bridge' })).toThrow('no section bridge');
    expect(() => storyboardExcerpt(STORYBOARD, { component: 'Nope', shots: 'shot-001' })).toThrow('no component Nope');
    expect(() => storyboardExcerpt(STORYBOARD, { shots: 'shot-005..shot-003' })).toThrow('runs backwards');
  });

  describe('a project', () => {
    let dir: string | undefined;
    afterEach(async () => {
      if (dir) await rm(dir, { recursive: true, force: true });
      dir = undefined;
    });

    it('reads storyboard.yaml from the project folder and names a missing one', async () => {
      dir = await mkdtemp(join(tmpdir(), 'storyboard-excerpt-'));
      await expect(readStoryboardExcerpt(dir, { shots: 'shot-001' })).rejects.toThrow('No storyboard.yaml');
      await writeFile(join(dir, 'storyboard.yaml'), STORYBOARD);
      expect(ids(await readStoryboardExcerpt(dir, { shots: 'shot-002' }))).toEqual(['shot-002']);
    });
  });
});
