#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook.
 *
 * Reads the hook payload from stdin, finds the edited file, and validates
 * project and series canon artifacts (below `projects/`), library characters (`library/characters/<id>/character.yaml`), library sets (`library/sets/<id>/set.yaml`), library sounds (`library/sounds/<id>/sound.yaml`), world directions (`assets/worlds/<shot>.yaml`), Openverse sidecars (`assets/openverse/<name>.source.yaml`), Lottie sidecars (`assets/lottie/<name>.source.yaml`), and `config/channel.yaml` with the same CLI the user runs. Exit code 2 blocks the
 * tool call and shows stderr to the agent.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

const TRACKED = new Set([
  'storyboard.yaml',
  'ink-lyrics.yaml',
  'timing.json',
  'timing.overrides.json',
  'project.yaml',
  'state.json',
  'style.yaml',
  'characters.yaml',
  'script.yaml',
  'series.yaml',
  'sets.yaml',
  'upload.yaml',
  'channel.yaml',
  'model-choice.yaml',
  'release-schedule.yaml',
  'calendar.yaml',
  'references.yaml',
  'character.yaml',
  'set.yaml',
  'sound.yaml',
]);

function readStdin() {
  return new Promise((resolvePromise) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolvePromise(data));
  });
}

function findRepoRoot(start) {
  let current = resolve(start);
  while (true) {
    const packagePath = join(current, 'package.json');
    if (existsSync(packagePath)) {
      try {
        const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
        if (pkg.name === 'coreslopper') return current;
      } catch {
        // Keep walking.
      }
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/** The nearest project folder (project.yaml) or series folder (series.yaml) above a file. */
function findArtifactRoot(file) {
  let current = dirname(resolve(file));
  while (true) {
    if (existsSync(join(current, 'project.yaml'))) return { dir: current, folder: 'projects' };
    if (existsSync(join(current, 'series.yaml'))) return { dir: current, folder: 'projects' };
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

const raw = await readStdin();
let payload;
try {
  payload = JSON.parse(raw);
} catch {
  process.exit(0);
}

const file = payload?.tool_input?.file_path ?? payload?.tool_input?.path;
if (!file) process.exit(0);
// The agent's answer to a review round: review/rounds/<NNN>.replies.json.
const isReplies = /^\d{3,}\.replies\.json$/.test(basename(file)) && basename(dirname(resolve(file))) === 'rounds';
// The provenance sidecar of an Openverse image or a Lottie file: assets/openverse|lottie/<name>.source.yaml.
const isProvenanceSidecar = /\.source\.yaml$/.test(basename(file)) && ['openverse', 'lottie'].includes(basename(dirname(resolve(file)))) && basename(dirname(dirname(resolve(file)))) === 'assets';
// A shot's blockout: assets/blockouts/<shot>.json (ST-224); its render record and videos are outputs.
const isBlockout = /^shot-[0-9]{3}\.json$/.test(basename(file)) && basename(dirname(resolve(file))) === 'blockouts' && basename(dirname(dirname(resolve(file)))) === 'assets';
// A shot's world direction: assets/worlds/<shot>.yaml (ST-259); the record, Meridian's stage file and the clips are outputs.
const isWorldDirection = /\.yaml$/.test(basename(file)) && basename(dirname(resolve(file))) === 'worlds' && basename(dirname(dirname(resolve(file)))) === 'assets';
if (!TRACKED.has(basename(file)) && !isReplies && !isProvenanceSidecar && !isBlockout && !isWorldDirection) process.exit(0);

// config/channel.yaml and config/release-schedule.yaml belong to the workspace, not to a project or series;
// so do library/characters/<id>/character.yaml, library/sets/<id>/set.yaml, and library/sounds/<id>/sound.yaml of the libraries.
const isChannel = ['channel.yaml', 'model-choice.yaml', 'release-schedule.yaml'].includes(basename(file)) && basename(dirname(resolve(file))) === 'config';
const entryDir = dirname(resolve(file));
const inLibrary = (kind) => basename(dirname(entryDir)) === kind && basename(dirname(dirname(entryDir))) === 'library';
const isLibrary =
  (basename(file) === 'character.yaml' && inLibrary('characters')) ||
  (basename(file) === 'set.yaml' && inLibrary('sets')) ||
  (basename(file) === 'sound.yaml' && inLibrary('sounds'));
if (['character.yaml', 'set.yaml', 'sound.yaml'].includes(basename(file)) && !isLibrary) process.exit(0);
const workspaceFile = isChannel || isLibrary;
const artifactRoot = workspaceFile ? undefined : findArtifactRoot(file);
if (!workspaceFile && (!artifactRoot || !artifactRoot.dir.split(sep).includes(artifactRoot.folder))) process.exit(0);

const repoRoot = findRepoRoot(file) ?? process.cwd();
try {
  execFileSync('npm', ['run', '--silent', 'cli', '--', 'validate-file', file], {
    cwd: repoRoot,
    stdio: 'pipe',
    encoding: 'utf8',
  });
} catch (error) {
  const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
  console.error(output || `Validation failed for ${file}`);
  process.exit(2);
}
