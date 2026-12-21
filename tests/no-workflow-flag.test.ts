import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rejectWorkflowFlag } from '../packages/cli/src/queue.ts';

const root = process.cwd();
// The payload sits under workspace/ in the repository and at the root of a workspace.
const payload = existsSync(join(root, 'workspace', '.claude')) ? join(root, 'workspace') : root;

function cli(args: string[]) {
  return spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

describe('queue add and patch take no --workflow (ADR 0062)', () => {
  it('queue add --workflow fails with the hint to the shot model_choice', () => {
    const result = cli(['queue', 'add', 'projects/demo', '--kind', 'clip', '--workflow', 'ltx-i2v-quality', '--dry-run']);
    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toMatch(/queue add no longer takes --workflow/);
    expect(result.stderr + result.stdout).toMatch(/model_choice: \{ video: \{ provider: comfyui, model: ltx-2\.5-quality \} \}/);
  });

  it('patch --workflow fails with the hint, and the help names no --workflow', () => {
    expect(() => rejectWorkflowFlag('patch', 'qwen-edit-quality', 'image')).toThrow(
      /patch no longer takes --workflow.*model_choice: \{ image: \{ provider: comfyui, model: qwen-image-quality \} \}/s,
    );
    expect(() => rejectWorkflowFlag('patch', undefined)).not.toThrow();
    expect(cli(['queue', 'add', '--help']).stdout).not.toContain('--workflow');
  });
});

/** Every Markdown file of the workspace's agents, commands, and own skills; vendored craft references are not ours. */
function agentDocs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'craft' ? [] : agentDocs(path);
    return name.endsWith('.md') ? [path] : [];
  });
}

describe('the workspace agents pick no model', () => {
  it('no skill, agent, or command names --workflow, a clip tier role, or --provider', () => {
    const hits: string[] = [];
    for (const file of agentDocs(join(payload, '.claude'))) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (/--workflow\b|--provider\b|video\.image_to_video\.(fast|quality|premium|budget)|video\.image_to_video\.\*/.test(line)) {
            hits.push(`${relative(root, file)}:${index + 1}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });
});
