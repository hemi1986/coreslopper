// A copy of the demo project (mock provider, 12 s) whose storyboard holds AI shots, written by hand so a test can
// compare the file byte for byte: comments, flow maps, a folded prompt and a trailing comment.
//
//   shot-001  motion
//   shot-002  ai-clip, no asset
//   shot-003  mixed: an AI-clip layer without an asset under a motion layer
//   shot-004  ai-clip that plays a still (`assets/stills/horizon.png`)
//   shot-005  ai-clip whose asset is its `_upscaled` clip
//   shot-006  ai-clip, no asset, the last entry of the file
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const shot = (id: string, section: string, anchors: string, body: string) => `  - id: ${id}
    section: ${section}
${anchors}
${body}`;

const refs = `    refs:
      style: [palette.primary, typography.display]
      characters: []`;

export const AI_STORYBOARD = `# The demo with AI shots.
version: 1
timing: timing.effective.json
style: style.yaml
characters: characters.yaml
shots:
${shot(
  'shot-001',
  'intro',
  `    start: { type: section, id: intro, edge: start }
    end: { type: section, id: intro, edge: end }`,
  `    source: motion
    description: The title surfaces through a rain-lit grid.
${refs}
    motion:
      component: TitleCard
      props: {}`,
)}
  # The street, as one long take.
${shot(
  'shot-002',
  'verse_1',
  `    start: { type: section, id: verse_1, edge: start }
    end: { type: section, id: verse_1, edge: end }`,
  `    source: ai-clip
    description: A narrow corridor of neon signage and wet reflections, pushing forward through the rain until the signs blur.
${refs}
    prompts:
      keyframe: a narrow corridor of neon signage, wet reflections   # the look of the verse
      video: >-
        the camera pushes forward
        through the rain`,
)}
${shot(
  'shot-003',
  'chorus_1',
  `    start: { type: section, id: chorus_1, edge: start }
    end: { type: section, id: chorus_1, edge: start, offset: 2.5 }`,
  `    source: mixed
    description: The grid opens into a wide horizon under the lyric.
    text: We are electric
${refs}
    prompts: { keyframe: "a wide horizon, the grid opening", video: "the horizon blooms" }
    layers:
      - type: ai-clip
        zIndex: 0
      - type: motion
        component: LyricCard
        zIndex: 1`,
)}
${shot(
  'shot-004',
  'chorus_1',
  `    start: { type: section, id: chorus_1, edge: start, offset: 2.5 }
    end: { type: section, id: chorus_1, edge: end }`,
  `    source: ai-clip
    description: Rain streaks catch the light; a still is enough here.
    asset: assets/stills/horizon.png
${refs}
    prompts:
      keyframe: rain streaks catching the light
      video: the rain falls`,
)}
${shot(
  'shot-005',
  'outro',
  `    start: { type: section, id: outro, edge: start }
    end: { type: section, id: outro, edge: start, offset: 1.5 }`,
  `    source: ai-clip
    description: The city recedes into a single pink glow.
    asset: 'assets/clips/shot-005_upscaled.mp4' # the restore pass
${refs}
    prompts:
      keyframe: the city as a single pink glow
      video: the camera pulls out`,
)}
${shot(
  'shot-006',
  'outro',
  `    start: { type: section, id: outro, edge: start, offset: 1.5 }
    end: { type: section, id: outro, edge: end }`,
  `    source: ai-clip
    description: A glitch hit resolves to the mark.
${refs}
    prompts:
      keyframe: a glitching mark on black
      video: the glitch resolves
    transition: { type: glitch, duration: 0.22 }`,
)}
`;

export interface AiShotsProject {
  /** The temp folder to remove after the test. */
  directory: string;
  /** The project folder. */
  root: string;
  file: (path: string) => string;
  storyboard: () => string;
  /** Writes a file of the project, with its folders. */
  write: (path: string, content: string) => void;
}

export interface AiShotsOptions {
  /** The status of the assets stage; default `done`. */
  assets?: 'done' | 'running';
  /** Default `AI_STORYBOARD`. */
  storyboard?: string;
  /** Files written as given, e.g. filed clips and the still of shot-004. */
  files?: string[];
}

/** Turns a copy of the demo project at `root` into the project with AI shots. */
export function withAiShots(root: string, options: AiShotsOptions = {}, directory = root): AiShotsProject {
  const file = (path: string) => join(root, path);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(file(path)), { recursive: true });
    writeFileSync(file(path), content);
  };
  mkdirSync(file('assets'), { recursive: true });
  write('storyboard.yaml', options.storyboard ?? AI_STORYBOARD);
  // The motion-only demo skipped its assets stage.
  const state = JSON.parse(readFileSync(file('state.json'), 'utf8')) as { stages: Record<string, { status: string }> };
  state.stages.assets!.status = options.assets ?? 'done';
  write('state.json', `${JSON.stringify(state, null, 2)}\n`);
  for (const path of options.files ?? []) write(path, path);
  return { directory, root, file, write, storyboard: () => readFileSync(file('storyboard.yaml'), 'utf8') };
}

/** The project in a temp folder, without media. */
export function aiShotsProject(options: AiShotsOptions = {}): AiShotsProject {
  const directory = mkdtempSync(join(tmpdir(), 'coreslopper-ai-shots-'));
  const root = join(directory, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|review|\.cache)(\/|$)/.test(source) && !/timing\.effective\.json/.test(source),
  });
  return withAiShots(root, options, directory);
}

/** A passed queue item that filed `out`, as `assets/queue.json` holds it. */
export function passedItem(id: string, shotId: string, out: string, kind: 'image' | 'clip' = 'clip') {
  return { id, kind, item: { shot: shotId }, out, review: { shot: shotId }, after: [], status: 'passed', attempt: 1, order: 0, attempts: [] };
}

/** The keyframe and clip items of the given shots, all passed, written as the project's queue. */
export function writePassedQueue(project: AiShotsProject, shots: string[]): void {
  const items = shots.flatMap((id) => [
    passedItem(`keyframe:${id}`, id, `assets/keyframes/${id}.png`, 'image'),
    passedItem(`clip:${id}`, id, `assets/clips/${id}.mp4`),
  ]);
  project.write('assets/queue.json', JSON.stringify({ version: 1, items }));
}
