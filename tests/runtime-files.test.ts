import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadLibraryCharacter, useCharacter } from '../packages/cli/src/character-library.ts';
import { createVideoProject } from '../packages/cli/src/board-wizard.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { planRuntime, runtimePath } from '../scripts/runtime-files.mjs';

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z', '--cached'], { encoding: 'utf8' }).split('\0').filter(Boolean);
}

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;

/** The relative imports of a source file that resolve to a path the runtime does not ship. */
function repoOnlyImports(source: string, text: string): string[] {
  return [...text.matchAll(IMPORT)]
    .map(([, specifier]) => posix.normalize(posix.join(posix.dirname(source), specifier!)))
    .filter((target) => typeof runtimePath(target) !== 'string');
}

describe('runtimePath', () => {
  it('ships the workspace payload at the workspace root', () => {
    expect(runtimePath('workspace/.claude/skills/new-video/SKILL.md')).toBe('.claude/skills/new-video/SKILL.md');
    expect(runtimePath('workspace/AGENTS.md')).toBe('AGENTS.md');
    expect(runtimePath('workspace/CLAUDE.md')).toBe('CLAUDE.md');
  });

  it('keeps the engineering layer out of the runtime', () => {
    for (const path of [
      '.claude/skills/adopt/SKILL.md',
      '.claude/settings.json',
      '.opencode/opencode.jsonc',
      'AGENTS.md',
      'CLAUDE.md',
      'CONTEXT.md',
      'docs/stories/ST-001-example.md',
      'docs/architecture/boundaries.yaml',
      'packages/cli/AGENTS.md',
      'packages/cli/CLAUDE.md',
      'scripts/build-runtime.mjs',
    ]) {
      expect(runtimePath(path), path).toBeNull();
    }
  });

  it('ships product files at their own path', () => {
    expect(runtimePath('packages/cli/src/index.ts')).toBe('packages/cli/src/index.ts');
    expect(runtimePath('docs/architecture.md')).toBe('docs/architecture.md');
    expect(runtimePath('docs/adr/0001-example.md')).toBe('docs/adr/0001-example.md');
  });

  it('ships the vendored A2UI schemas and the surface catalog the surface validator reads', () => {
    for (const file of ['agent_to_renderer.json', 'common_types.json', 'catalog_definition.json', 'basic_catalog.json', 'LICENSE', 'SOURCE.md']) {
      const path = `packages/core/src/surface/a2ui/${file}`;
      expect(runtimePath(path), path).toBe(path);
    }
    expect(runtimePath('packages/core/src/surface/surface-catalog.json')).toBe('packages/core/src/surface/surface-catalog.json');
  });

  // Characterization from the adoption of the workspace slice (2026-11-22): it pins what ships today, not what
  // should ship – the upstream CI runs a build the workspace does not have.
  it('ships the upstream CI and the issue templates into a workspace, but not the release workflow', () => {
    expect(runtimePath('.github/workflows/ci.yml')).toBe('.github/workflows/ci.yml');
    expect(runtimePath('.github/PULL_REQUEST_TEMPLATE.md')).toBe('.github/PULL_REQUEST_TEMPLATE.md');
    expect(runtimePath('.github/workflows/release.yml')).toBeNull();
  });

  it('leaves a path no list covers unclassified', () => {
    expect(runtimePath('docs/new-page.md')).toBeUndefined();
    expect(runtimePath('new-top-level-file.md')).toBeUndefined();
  });
});

describe('planRuntime', () => {
  it('refuses unclassified files and two sources for one path', () => {
    expect(() => planRuntime(['docs/new-page.md'])).toThrow(/Unclassified[\s\S]*docs\/new-page\.md/);
    expect(() => planRuntime(['workspace/README.md', 'README.md'])).toThrow(/Two files would ship at one runtime path/);
  });

  // local/ belongs to a workspace (ADR 0065): no tracked file may lie there, whatever its name.
  it('refuses a tracked file below local/ and names it', () => {
    for (const path of ['local/motion/manifest.ts', 'local/AGENTS.md', 'local/.env', 'workspace/local/motion/index.ts']) {
      expect(() => planRuntime(['README.md', path]), path).toThrow(`Tracked files below local/`);
      expect(() => planRuntime(['README.md', path]), path).toThrow(path);
    }
    expect([...planRuntime(['templates/local-motion/manifest.ts']).keys()]).toEqual(['templates/local-motion/manifest.ts']);
  });

  // learnings/ is generated in a workspace (ST-140): no runtime ships a file there.
  it('refuses a tracked file below learnings/ and names it', () => {
    for (const path of ['learnings/shorts.md', 'workspace/learnings/shorts.md']) {
      expect(() => planRuntime(['README.md', path]), path).toThrow('Tracked files below learnings/');
      expect(() => planRuntime(['README.md', path]), path).toThrow(path);
    }
    expect(runtimePath('learnings/shorts.md')).toBeUndefined();
  });
});

describe('repoOnlyImports', () => {
  it('finds static, dynamic, and side-effect imports of files that do not ship', () => {
    const text = [
      "import { runtimePath } from '../scripts/runtime-files.mjs';",
      "const { build } = await import('../scripts/build-runtime.mjs');",
      "import '../scripts/dev-workspace.mjs';",
      "import { core } from '../packages/core/src/index.ts';",
      "import { readFileSync } from 'node:fs';",
    ].join('\n');
    expect(repoOnlyImports('tests/example.test.ts', text)).toEqual([
      'scripts/runtime-files.mjs',
      'scripts/build-runtime.mjs',
      'scripts/dev-workspace.mjs',
    ]);
  });
});

describe('the runtime of this repository', () => {
  const plan = planRuntime(trackedFiles());
  const shipped = new Set(plan.keys());

  it('carries the media workflow and none of the engineering layer', () => {
    for (const path of [
      'AGENTS.md',
      'CLAUDE.md',
      '.claude/settings.json',
      '.claude/skills/grilling/SKILL.md',
      '.claude/skills/new-video/SKILL.md',
      '.claude/agents/stage-runner.md',
      '.claude/commands/video-next.md',
    ]) {
      expect(shipped.has(path), path).toBe(true);
    }
    expect(plan.get('AGENTS.md')).toBe('workspace/AGENTS.md');
    for (const path of shipped) {
      expect(plan.get(path)?.startsWith('.claude/'), path).toBe(false);
    }
  });

  it('ships the Meridian guide and links it from the docs index in the README', () => {
    expect(plan.get('docs/meridian.md')).toBe('docs/meridian.md');
    expect(readFileSync('README.md', 'utf8')).toMatch(/^\|.*\]\(docs\/meridian\.md\).*\|$/m);
  });

  it('ships the workspace ignore rules and keeps each of them in the repository', () => {
    expect(plan.get('.gitignore')).toBe('workspace/.gitignore');
    const rules = (file: string) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));
    const repository = new Set(rules('.gitignore'));
    for (const rule of rules('workspace/.gitignore')) {
      expect(repository.has(rule), `.gitignore lacks ${rule}`).toBe(true);
    }
    // A library set's entry stays tracked; its media do not.
    expect(rules('workspace/.gitignore')).toEqual(expect.arrayContaining(['library/sets/*/*', '!library/sets/*/set.yaml', 'library/sets/.removing-*/']));
  });

  it('ignores local/ in this repository, and not in a workspace, which commits its kit', () => {
    const rules = (file: string) => readFileSync(file, 'utf8').split('\n').map((line) => line.trim());
    expect(rules('.gitignore')).toContain('/local/');
    expect(rules('workspace/.gitignore').filter((line) => /^!?\/?local\b/.test(line))).toEqual([]);
  });

  it('ships the MiniMax H3 Max graph that the local server and vast run, and no plain H3 graphs (ADR 0077)', () => {
    expect([...shipped]).toContain('comfyui/workflows/h3-max.json');
    expect([...shipped].filter((path) => path.startsWith('comfyui/vast/'))).toEqual([]);
  });

  // A shipped test runs in every workspace, where the repository-only files are missing (0.16.0 broke on this).
  it('ships no test that imports a file the runtime leaves out', () => {
    const tests = [...shipped].filter((path) => path.startsWith('tests/') && /\.[cm]?[jt]sx?$/.test(path));
    expect(tests.length).toBeGreaterThan(0);
    const offenders = tests.flatMap((path) => {
      const source = plan.get(path) as string;
      return repoOnlyImports(source, readFileSync(source, 'utf8')).map((target) => `${source} → ${target}`);
    });
    expect(offenders).toEqual([]);
  });

  it('ships every file a shipped hook runs', () => {
    const settings = JSON.parse(readFileSync('workspace/.claude/settings.json', 'utf8')) as {
      hooks?: Record<string, { hooks?: { command?: string }[] }[]>;
    };
    const commands = Object.values(settings.hooks ?? {})
      .flat()
      .flatMap((entry) => entry.hooks ?? [])
      .map((hook) => hook.command ?? '');
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      for (const [file] of command.matchAll(/\.claude\/[\w./-]+/g)) {
        expect(shipped.has(file), `${command} → ${file}`).toBe(true);
      }
    }
  });

  it('ships the motion craft as references beside remotion-motion, not as skills, engines, or media', () => {
    const craft = [...shipped].filter((path) => path.startsWith('.claude/skills/remotion-motion/craft/'));
    expect(craft).toEqual(expect.arrayContaining([
      '.claude/skills/remotion-motion/craft/anidoodle/NOTICE',
      '.claude/skills/remotion-motion/craft/anidoodle/references/styles/INDEX.md',
      '.claude/skills/remotion-motion/craft/motion-design/SKILL.md',
      '.claude/skills/remotion-motion/craft/papercraft/SKILL.md',
      '.claude/skills/remotion-motion/craft/mg-styles/05-cel-boil/prompt.md',
      '.claude/skills/remotion-motion/craft/remotion/remotion-markup/3d.md',
    ]));
    const skills = [...shipped].map((path) => /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1]).filter(Boolean);
    for (const vendored of ['anidoodle', 'papercraft', 'motion-design', 'mg-styles', 'remotion-markup', 'remotion-best-practices', 'remotion-create']) {
      expect(skills, vendored).not.toContain(vendored);
    }
    expect(craft.filter((path) => path.includes('/anidoodle/engine/'))).toEqual([]);
    expect(craft.filter((path) => /\.(mp4|webm|mov|wav|mp3|ogg|flac|m4a|aac|png|jpe?g|webp)$/i.test(path))).toEqual([]);
  });

  it('ships the shot library skills from the workspace payload without their upstream prompts, scripts or docs', () => {
    for (const path of [
      '.claude/skills/h3-camera-shots/SKILL.md',
      '.claude/skills/h3-camera-shots/LICENSE',
      '.claude/skills/h3-camera-shots/shots/INDEX.md',
      '.claude/skills/h3-camera-shots/shots/dolly-zoom.md',
      '.claude/skills/h3-camera-shots/shots/bullet-time.md',
      '.claude/skills/h3-camera-shots/references/scaffold.md',
      '.claude/skills/h3-shot-iteration/SKILL.md',
      '.claude/skills/h3-shot-iteration/LICENSE',
      '.claude/skills/h3-shot-iteration/references/failure-modes.md',
    ]) {
      expect(plan.get(path), path).toBe(`workspace/${path}`);
    }
    expect(
      [...shipped].filter((path) => /^\.claude\/skills\/h3-(camera-shots|shot-iteration)\/(prompts|scripts|docs)\//.test(path)),
    ).toEqual([]);
  });

  it('ships the mannequin library with its licence texts and leaves root-motion GLBs out', () => {
    const assets = [
      'packages/remotion/public/mannequin/UAL1_Standard.glb',
      'packages/remotion/public/mannequin/UAL1_License.txt',
      'packages/remotion/public/mannequin/UAL2_Standard.glb',
      'packages/remotion/public/mannequin/UAL2_License.txt',
      'packages/remotion/public/mannequin/Female Mannequin/Unreal-Godot/Mannequin_F.glb',
    ];
    for (const path of assets) {
      expect(runtimePath(path), path).toBe(path);
      expect(shipped.has(path), path).toBe(true);
    }
    expect(
      [...shipped].filter((path) => path.startsWith('packages/remotion/public/mannequin/') && path.endsWith('_RM.glb')),
    ).toEqual([]);
  });

  it('ships the library character Claudia with every file her entry names', async () => {
    const entry = await loadLibraryCharacter(process.cwd(), 'claudia');
    const files = ['character.yaml', entry.sheet, ...entry.refs].map((name) => `library/characters/claudia/${name}`);
    expect([...shipped].filter((path) => path.startsWith('library/')).sort()).toEqual(files.sort());
    await validateChangedFile('library/characters/claudia/character.yaml');
  });

  it('gives Claudia to a new video with her sheets', async () => {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claudia-'));
    try {
      for (const folder of ['config', 'templates', 'brand', 'library/characters/claudia']) cpSync(folder, join(root, folder), { recursive: true });
      const video = await createVideoProject(root, { slug: 'song', title: 'Song', artist: 'Test Artist', budget: 40, imageProvider: 'mock', videoProvider: 'mock', language: 'en', rights: 'own song', license: 'all rights reserved' });
      const result = await useCharacter(root, video, 'claudia');
      expect(result.files.sort()).toEqual(['characters/claudia/claudia-face-sheet.jpg', 'characters/claudia/claudia-reference-sheet.jpg']);
      await validateChangedFile(join(video, 'characters.yaml'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('ships every skill a shipped skill, command, or agent names', () => {
    const skills = new Set(
      [...shipped].map((path) => /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1]).filter(Boolean),
    );
    for (const path of shipped) {
      if (!/^\.claude\/(skills|commands|agents)\/.*\.md$/.test(path)) continue;
      const text = readFileSync(plan.get(path) as string, 'utf8');
      for (const [, name] of text.matchAll(/\.claude\/skills\/([\w-]+)\//g)) {
        // MiniMax's h3-prompt-writing is not vendored for licence reasons (h3.md); the shot library only points at it.
        if (name === 'h3-prompt-writing') continue;
        expect(skills.has(name), `${path} → ${name}`).toBe(true);
      }
    }
  });
});
