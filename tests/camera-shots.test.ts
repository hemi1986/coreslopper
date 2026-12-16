import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CAMERA_SHOTS, cameraShot } from '../packages/core/src/index.ts';

// Upstream the shot library lives in the workspace payload; in a workspace it is at the root.
const SKILLS = existsSync('workspace/.claude/skills/h3-camera-shots') ? 'workspace/.claude/skills' : '.claude/skills';
const LOCK = existsSync('workspace/skills-lock.json') ? 'workspace/skills-lock.json' : 'skills-lock.json';

/**
 * The v1 `computedHash` of skills-lock.json: regular files except under .git/ and node_modules/, sorted with
 * localeCompare, each fed as relative path then content with no framing. The test checks it against the
 * lock's existing grill-me and grilling entries before trusting it for the shot library.
 */
function skillHash(dir: string): string {
  const files: { path: string; bytes: Buffer }[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        walk(path);
      } else if (entry.isFile()) {
        files.push({ path, bytes: readFileSync(join(dir, path)) });
      }
    }
  };
  walk('');
  files.sort((a, b) => a.path.localeCompare(b.path));
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update(file.bytes);
  }
  return hash.digest('hex');
}

interface MachineReadable {
  slug: string;
  name: string;
  length: number;
  subjects?: number;
}

/** Every Machine-readable block of the vendored shot files, keyed by slug. */
function machineReadable(): Map<string, MachineReadable> {
  const dir = join(SKILLS, 'h3-camera-shots/shots');
  const shots = new Map<string, MachineReadable>();
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.md') && name !== 'INDEX.md').sort()) {
    const text = readFileSync(join(dir, file), 'utf8');
    const match = /## Machine-readable\s*```json\s*([\s\S]*?)```/.exec(text);
    if (!match) {
      expect(file, file).toBe('bullet-time.md');
      continue;
    }
    const block = JSON.parse(match[1]!) as MachineReadable;
    shots.set(block.slug, block);
  }
  return shots;
}

describe('the vendored shot library', () => {
  it('ships both skills with their licence beside each SKILL.md and pins them in skills-lock.json', () => {
    const lock = JSON.parse(readFileSync(LOCK, 'utf8')) as {
      version: number;
      skills: Record<string, { source: string; sourceType: string; skillPath: string; computedHash: string }>;
    };
    // The two existing entries are known-good fixtures for the hash algorithm the lock was written with.
    expect(skillHash(join(SKILLS, 'grill-me')), 'grill-me fixture').toBe(
      '9cdbb4b8f7a3aeaef82e6230c9e823500d4a8a1214c726cf342cf9829d34fc7d',
    );
    expect(skillHash(join(SKILLS, 'grilling')), 'grilling fixture').toBe(
      'e40cc1d348f6d935e28f1e24474302d7368f0a400429271a43b35fe154891dc5',
    );
    expect(lock.skills['grill-me']?.computedHash).toBe(
      '9cdbb4b8f7a3aeaef82e6230c9e823500d4a8a1214c726cf342cf9829d34fc7d',
    );
    expect(lock.skills['grilling']?.computedHash).toBe(
      'e40cc1d348f6d935e28f1e24474302d7368f0a400429271a43b35fe154891dc5',
    );
    for (const skill of ['h3-camera-shots', 'h3-shot-iteration']) {
      const dir = join(SKILLS, skill);
      const skillFile = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      expect(skillFile, `${skill} frontmatter`).toMatch(/^---\n[\s\S]*\ncompatibility: /);
      expect(readFileSync(join(dir, 'LICENSE'), 'utf8'), `${skill} licence`).toContain('MIT License');
      expect(lock.skills[skill], skill).toMatchObject({
        source: 'loopforge0/minimaxh3-shots-skills',
        sourceType: 'github',
        skillPath: `.claude/skills/${skill}/SKILL.md`,
        computedHash: skillHash(dir),
      });
    }
    expect(existsSync(join(SKILLS, 'h3-camera-shots/references/scaffold.md'))).toBe(true);
    expect(existsSync(join(SKILLS, 'h3-shot-iteration/references/failure-modes.md'))).toBe(true);
  });
});

describe('the camera shot catalog', () => {
  it('holds every camera shot with its clip length, subjects and crash zoom', () => {
    expect(CAMERA_SHOTS).toHaveLength(30);
    expect(new Set(CAMERA_SHOTS.map((shot) => shot.slug)).size).toBe(CAMERA_SHOTS.length);
    expect(CAMERA_SHOTS.map((shot) => shot.slug)).not.toContain('bullet-time');
    expect(cameraShot('bullet-time')).toBeUndefined();
    for (const shot of CAMERA_SHOTS) {
      expect([124, 192], shot.slug).toContain(shot.frames);
      expect(shot.subjects, shot.slug).toBeGreaterThanOrEqual(1);
    }
    expect(CAMERA_SHOTS.filter((shot) => shot.crashZoom).map((shot) => shot.slug)).toEqual(['crash-zoom-in', 'crash-zoom-out']);
    expect(cameraShot('dolly-zoom')).toMatchObject({ name: 'dolly zoom', frames: 124, subjects: 1, crashZoom: false });
    expect(cameraShot('yoyo-zoom')?.frames).toBe(192);
    expect(cameraShot('whip-pan')?.subjects).toBe(2);
    expect(cameraShot('rack-focus')?.subjects).toBe(3);
  });

  it('matches the Machine-readable block of every vendored shot file', () => {
    const shots = machineReadable();
    expect(CAMERA_SHOTS.map((shot) => shot.slug).sort()).toEqual([...shots.keys()].sort());
    for (const shot of CAMERA_SHOTS) {
      const block = shots.get(shot.slug)!;
      expect(shot.name, shot.slug).toBe(block.name);
      expect(shot.frames, shot.slug).toBe(block.length);
      expect(shot.subjects, shot.slug).toBe(block.subjects ?? 1);
    }
  });

  it('names the library, its licence and the pinned commit in the third-party notices', () => {
    const notices = readFileSync('docs/THIRD_PARTY.md', 'utf8');
    expect(notices).toContain('https://github.com/loopforge0/minimaxh3-shots-skills');
    expect(notices).toContain('91cf6e2b6ee793b054f1754b2a0f316371fa558c');
    expect(notices).toMatch(/minimaxh3-shots-skills[\s\S]{0,400}MIT License/);
  });
});
