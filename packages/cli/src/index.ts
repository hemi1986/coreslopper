#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { Command, Option } from 'commander';
import {
  DEFAULT_MAX_OUTPUT_LINES,
  ValidationError,
  removedProviderMessage,
  effectiveBatchCap,
  formatUsd,
  loadModelDefaults,
  loadModelsConfig,
  loadProject,
  projectPaths,
  providerChoices,
  remainingBudget,
  repoRoot,
  saveState,
  setStageDone,
  setStageFailed,
  setStageRunning,
  setStageSkipped,
  resetStage,
} from '@coreslopper/core';
import { validateProject } from './validate.js';
import { validateChangedFile } from './validate-file.js';
import { writeContactSheet } from './contact-sheet.js';
import { renderProject } from './render.js';
import { renderBlockout } from './blockout.js';
import { withCommandLog } from './command-log.js';
import { renderThumbnail } from './thumbnail.js';
import { cutShort, probeVideo } from './short.js';
import { publishProject, type PlatformChoice } from './publish.js';
import { publishAuth, saveEnvValue } from './publish-auth.js';
import { writeUploadText } from './upload-text.js';
import { runRelease } from './release.js';
import { createProject } from './new-project.js';
import { linkProjectMedia } from './media-dir.js';
import { generateBatch, quoteRole } from './generate.js';
import { printProjectModels } from './models-command.js';
import { runQa } from './qa.js';
import { reviewImage } from './review-image.js';
import { checkShortOpening, openingExitCode } from './short-opening.js';
import { writeShortLearnings } from './short-learnings.js';
import { patchImage } from './patch.js';
import { rippleClip } from './ripple.js';
import { applyShotRound } from './review-apply.js';
import { CLIP_AUDIO_LUFS, clipAudioTake } from './clip-audio.js';
import { formatVerdicts, summarizeVerdicts } from './verdicts.js';
import { formatMediaInfo, makeSheet, mediaInfo } from './image-ops.js';
import { comfyRestart, comfyRestartIfStuck, comfyStatus, formatComfyStatus } from './comfy.js';
import { GpuShutDownElsewhere, gpuDown, gpuDownUnrecorded, gpuUp } from './gpu.js';
import {
  acceptItem,
  addToQueue,
  buildShotItems,
  checkClipAssets,
  rejectWorkflowFlag,
  dropItem,
  expandShotIds,
  formatQueue,
  loadQueue,
  readJsonOrYaml,
  retryItem,
  runQueue,
  runningPid,
  waitForQueue,
  writeFiledClipAssets,
  type QueueItemInput,
  withoutReview,
} from './queue.js';
import { clipAssetLines } from './storyboard-edit.js';
import { importFootage, importSong, importTakes, normalizeAudio, extractFrame, extractAudioSegment } from './media.js';
import { parseMuteSpans } from './lipsync-audio.js';
import { importRun } from './import-run.js';
import { POSE_MODES, poseExtract } from './pose-extract.js';
import { voiceTrack } from './voice-track.js';
import { episodeTrack } from './episode-track.js';
import { postCreditsTrack } from './post-credits-track.js';
import { writeSubtitles } from './subtitles.js';
import { runDoctor } from './doctor.js';
import { INIT_VIDEO_PROVIDERS, VISUAL_PROVIDERS, runInitCommand, validateChoice, type InitCommandOptions } from './init-command.js';
import { printStatus } from './status.js';
import { printSeriesStatus, seriesDirFromArg } from './series.js';
import { createSeries } from './new-series.js';
import { importBenchFixtures, listBench, resolveRunDir, runBench, writeBenchReport } from './bench.js';
import { formatSeconds, parseCsv, projectDirFromArg, run } from './utils.js';
import { findWorkspaceRoot, loadWorkspaceEnv, ownVersion } from './workspace.js';
import type { FormatId } from '../../remotion/src/types.js';

const workspaceRoot = findWorkspaceRoot();
if (workspaceRoot) loadWorkspaceEnv(workspaceRoot);

const packageVersion = ownVersion();

// The providers each option offers; the provider table in core names them (`provider-table.ts`).
/** Every provider but the rental: what `quote --provider` and `queue retry --provider` accept. */
const UNRENTED_PROVIDERS = INIT_VIDEO_PROVIDERS;
const IMAGE_PROVIDERS = providerChoices('image');
const VIDEO_PROVIDERS = providerChoices('video');
const LIPSYNC_PROVIDERS = providerChoices('lipsync');
const AUDIO_PROVIDERS = providerChoices('audio');
const ALL_PROVIDERS = providerChoices();
const VISUAL_HELP = VISUAL_PROVIDERS.join(' | ');
const UNRENTED_HELP = UNRENTED_PROVIDERS.join(' | ');
const LIPSYNC_HELP = LIPSYNC_PROVIDERS.join(' | ');
const ALL_HELP = ALL_PROVIDERS.join(' | ');
const INIT_VIDEO_HELP = INIT_VIDEO_PROVIDERS.join(' | ');
const IMAGE_HELP = IMAGE_PROVIDERS.join(' | ');
const VIDEO_HELP = VIDEO_PROVIDERS.join(' | ');
const AUDIO_HELP = AUDIO_PROVIDERS.join(' | ');

const program = new Command();
program
  .name('coreslopper')
  .description('Music video workflow: validate, render, and manage projects.')
  .version(packageVersion)
  .showHelpAfterError();

program
  .command('validate [project]')
  .description('Validate timing, style, characters, and storyboard coverage.')
  .option('--no-write', 'Do not write timing.effective.json')
  .action((project: string | undefined, options: { write: boolean }) =>
    run(async () => {
      const projectDir = projectDirFromArg(project);
      const { project: loaded, resolved } = await validateProject(projectDir, { write: options.write });
      // What the AI shots play: refused once the assets stage is done, a warning for a filed clip before.
      const warnings = [...resolved.warnings, ...checkClipAssets(loaded)];
      console.log(
        `✔ ${loaded.config.title}: ${resolved.shots.length} shots, ${formatSeconds(resolved.durationSeconds)}, ${resolved.durationInFrames} frames`,
      );
      if (warnings.length) {
        console.log('Warnings:');
        for (const warning of warnings) console.log(`  ! ${warning}`);
      }
      console.log(`Effective timing: ${loaded.paths.effectiveTiming}`);
    }),
  );

program
  .command('models [project]')
  .description(
    'Show what every operation (text-to-image, image edit, image-to-video, lip-sync, voice, …) runs on for the project ' +
      'or one shot: provider, catalog model, workflow or slug, and why (model_choice, provider default, local). ADR 0062.',
  )
  .option('--shot <id>', 'A storyboard shot, with its own model_choice')
  .action((project: string | undefined, options: { shot?: string }) =>
    run(async () => {
      await printProjectModels(projectDirFromArg(project), options.shot);
    }),
  );

program
  .command('status [project]')
  .description('Show project stage state and budget.')
  .action((project: string | undefined) =>
    run(async () => {
      await printStatus(projectDirFromArg(project));
    }),
  );

program
  .command('new-series <slug>')
  .description('Create a series canon in projects/<slug>/ from templates/series.')
  .requiredOption('--budget <usd>', 'Series budget in USD: canon generations plus every episode budget', (value) => Number(value))
  .option('--title <title>')
  .option('--format <id>', 'Master format: 16x9 | 9x16 | 1x1 | 4x5 (default: config/defaults.yaml)')
  .option('--brand <kit>', 'Brand kit', 'example')
  .option('--image-provider <provider>', `${IMAGE_HELP} (default: the workspace's default models, else mock)`)
  .option('--video-provider <provider>', `${VIDEO_HELP} (default: the workspace's default models, else mock)`)
  .option('--audio-provider <provider>', `${AUDIO_HELP} (default: the workspace's default models, else mock)`)
  .option('--lipsync-provider <provider>', `${LIPSYNC_HELP} (default: the video provider; a topview project lip-syncs on fal, a vast project on comfyui)`)
  .option('--distribution <distribution>', 'public | internal (internal: never released publicly, no release package; default: public, nothing written)')
  .action(
    (
      slug: string,
      options: {
        budget: number;
        title?: string;
        format?: string;
        brand: string;
        imageProvider?: string;
        videoProvider?: string;
        audioProvider?: string;
        lipsyncProvider?: string;
      },
    ) =>
      run(async () => {
        const modelChoice = await defaultModels([options.imageProvider, options.videoProvider, options.audioProvider, options.lipsyncProvider]);
        await createSeries({
          ...(modelChoice ? { modelChoice } : {}),
          slug,
          title: options.title,
          budget: options.budget,
          format: options.format
            ? validateChoice(options.format, ['16x9', '9x16', '1x1', '4x5'] as const, 'format')
            : undefined,
          brand: options.brand,
          providers: {
            image: validateChoice(options.imageProvider ?? modelChoice?.image?.provider ?? 'mock', IMAGE_PROVIDERS, 'image provider'),
            video: validateChoice(options.videoProvider ?? modelChoice?.video?.provider ?? 'mock', VIDEO_PROVIDERS, 'video provider'),
            audio: validateChoice(options.audioProvider ?? modelChoice?.audio?.provider ?? 'mock', AUDIO_PROVIDERS, 'audio provider'),
            lipsync: options.lipsyncProvider ? validateChoice(options.lipsyncProvider, LIPSYNC_PROVIDERS, 'lip-sync provider') : modelChoice?.lipsync?.provider,
          },
        });
      }),
  );

program
  .command('series-status <series>')
  .description('Show a series: canon, planned and created episodes, their stages, spend, and length.')
  .action((series: string) =>
    run(async () => {
      await printSeriesStatus(series);
    }),
  );

program
  .command('contact-sheet [project]')
  .description('Write review/contact-sheet.svg from the validated storyboard.')
  .option('--stills', 'Also render the missing and outdated stills of motion, mixed, footage and world shots into review/stills/')
  .option('--verbose', "With --stills: print the renderer's and the bundler's full output instead of writing it to renders/logs/")
  .action((project: string | undefined, options: { stills?: boolean; verbose?: boolean }) =>
    run(async () => {
      const projectDir = projectDirFromArg(project);
      const { project: loaded, resolved } = await validateProject(projectDir);
      await writeContactSheet(
        loaded.paths.contactSheet,
        loaded.config.title,
        resolved.durationSeconds,
        loaded.effectiveTiming!.bpm,
        resolved.shots,
        loaded.style!,
      );
      console.log(`✔ Contact sheet written to ${loaded.paths.contactSheet}`);
      if (options.stills) {
        const { renderStills } = await import('./contact-sheet-stills.js');
        await withCommandLog({ dir: join(loaded.paths.renders, 'logs'), command: 'contact-sheet', verbose: options.verbose }, async (log) => {
          const done = await renderStills(projectDir, {
            progress: (event) => log.print(`  ${event.shot}: ${event.status}${event.error ? ` – ${event.error}` : ''}`),
          });
          log.print(`✔ Stills: ${done.rendered} rendered, ${done.current} current, ${done.failed} failed (review/stills/)`);
        });
      }
    }),
  );

function parseFrameRange(value: string | undefined): [number, number] | undefined {
  if (value === undefined) return undefined;
  const match = /^(\d+)-(\d+)$/.exec(value.trim());
  if (!match || Number(match[1]) > Number(match[2])) {
    throw new ValidationError(`Invalid --frames "${value}". Use <start>-<end>, for example 0-899.`);
  }
  return [Number(match[1]), Number(match[2])];
}

program
  .command('render [project]')
  .description('Render a format with Remotion.')
  .option('--format <format>', '16x9 | 9x16 | 1x1 | 4x5 (default: the master format)')
  .option('--preview', 'Render a half-scale preview')
  .option('--still <frame>', 'Render a single still at this frame', (value) => Number(value))
  .option('--still-scale <scale>', 'Scale for --still (default 1)', (value) => Number(value))
  .option('--out <path>', 'Override the output path')
  .option('--require-audio', 'Fail if the song (audio/song.wav) or episode track (audio/episode.wav) is missing')
  .option('--subtitles <language>', 'Burn in subtitle cues in this language (en); an episode writes renders/<format>.en.mp4')
  .option('--frames <range>', 'Render only frames <start>-<end> (inclusive), for test renders')
  .option('--verbose', "Print the renderer's and the bundler's full output instead of writing it to renders/logs/")
  .action(
    (
      project: string | undefined,
      options: {
        format?: string;
        subtitles?: string;
        preview?: boolean;
        still?: number;
        stillScale?: number;
        out?: string;
        requireAudio?: boolean;
        frames?: string;
        verbose?: boolean;
      },
    ) =>
      run(async () => {
        const projectDir = projectDirFromArg(project);
        const frames = parseFrameRange(options.frames);
        const format = options.format as FormatId | undefined;
        if (format && !['16x9', '9x16', '1x1', '4x5'].includes(format)) {
          throw new ValidationError(`Unknown format "${options.format}". Use 16x9, 9x16, 1x1, or 4x5.`);
        }
        if (options.subtitles && options.subtitles !== 'en') {
          throw new ValidationError(
            `Unknown subtitle language "${options.subtitles}". --subtitles takes en for an episode; a meme burns in its project's subtitle language.`,
          );
        }
        const dir = join(projectPaths(projectDir).renders, 'logs');
        await withCommandLog({ dir, command: 'render', verbose: options.verbose }, async (log) => {
          const output = await renderProject({
            projectDir,
            format,
            preview: options.preview,
            stillFrame: options.still,
            stillScale: options.stillScale,
            out: options.out,
            requireAudio: options.requireAudio,
            frames,
            subtitles: options.subtitles as 'en' | undefined,
          });
          // renderProject's own "written to" line went to the log; the terminal gets one line per output file.
          if (log.quiet) log.print(`✔ Written ${relative(process.cwd(), output) || output}`);
        });
      }),
  );

program
  .command('blockout <project> <shot>')
  .description("Check a shot's blockout and render its preview and depth videos.")
  .action((project: string, shot: string) =>
    run(async () => {
      const projectDir = projectDirFromArg(project);
      const result = await renderBlockout({ projectDir, shot });
      console.log(`✔ Blockout ${shot} written to ${relative(process.cwd(), result.preview) || result.preview} and ${relative(process.cwd(), result.depth) || result.depth}`);
    }),
  );

program
  .command('thumbnail [project]')
  .description('Compose a JPEG thumbnail (1280x720, 1080x1920 for a Short, or the 3000x3000 streaming cover) from a still, the hook text, and the style bible.')
  .requiredOption('--still <path>', 'Source still (png, jpg, webp, svg); relative to the working directory or the project')
  .requiredOption('--text <lines>', 'Hook text; separate lines with "|" (at most 3 lines of 4 words)')
  .requiredOption('--out <file>', 'Output JPEG, e.g. projects/<slug>/renders/thumbnails/thumb-1-hero.jpg')
  .option('--tag <text>', 'Small mono tag in a top corner, e.g. SATIRE')
  .option('--layout <side>', 'Text side: left | right | bottom; the face goes opposite (default left; 9x16 is always vertical)')
  .option('--format <id>', '16x9 (1280x720, main video), 9x16 (1080x1920, Short), 3x4 (1080x1440, TikTok cover of a Short), 4x5 (1080x1350, a 4:5 image), or 1x1 (3000x3000 cover: artist and title only)', '16x9')
  .option('--accent <token>', 'Palette key or role for the slabs after the first line and the tag', 'accent')
  .option('--focus <x,y>', 'Point of the still (fractions 0-1) placed on the face side', '0.5,0.4')
  .option('--zoom <factor>', 'Extra zoom on the still, 1-4', (value) => Number(value), 1)
  .option('--font <key>', 'Typography key of style.yaml for the hook', 'display')
  .option('--scrim <strength>', 'Fade towards the text, 0-1: lower is shorter and fainter (default 1)', (value) => Number(value))
  .option('--text-offset <px>', 'Move the hook up (negative) or down (positive) in pixels (default 0)', (value) => Number(value))
  .option('--look <id>', 'slabs: the hook on tilted slabs (default); plain: straight flat type on the picture, the tag as an ink stamp')
  .action(
    (
      project: string | undefined,
      options: {
        still: string;
        text: string;
        out: string;
        tag?: string;
        layout?: string;
        format: string;
        accent: string;
        focus: string;
        zoom: number;
        font: string;
        scrim?: number;
        textOffset?: number;
        look?: string;
      },
    ) =>
      run(async () => {
        await renderThumbnail({ projectDir: projectDirFromArg(project), ...options });
      }),
  );

program
  .command('short [project]')
  .description('Cut a Short (at most 60 s) from renders/9x16.mp4 into renders/shorts/<name>-9x16.mp4, frame-accurate with audio fades.')
  .requiredOption('--from <time>', 'Start: seconds or an anchor, e.g. section:chorus_1, line:l12:end-0.5, beat:64')
  .requiredOption('--to <time>', 'End: seconds or an anchor, e.g. section:chorus_1:end')
  .requiredOption('--name <stem>', 'File stem, e.g. Z1-intro (writes Z1-intro-9x16.mp4)')
  .option('--loop', 'A loop cut: the end moves so the Short lasts whole bars from its start, and it has no fade-out')
  .action((project: string | undefined, options: { from: string; to: string; name: string; loop?: boolean }) =>
    run(async () => {
      await cutShort({ projectDir: projectDirFromArg(project), ...options });
    }),
  );

program
  .command('short-opening [project]')
  .description(
    "Judge a Short's first two seconds: extract its frames at 0, 0.5, 1 and 2 s, measure their near-black share, let the blind opening judge answer STAY or SWIPE (headless claude) and write the check into the Short record. Prints it as JSON; exit code 2 on SWIPE.",
  )
  .requiredOption('--name <stem>', 'The Short, e.g. Z1-intro (renders/shorts/Z1-intro-9x16.mp4)')
  .action((project: string | undefined, options: { name: string }) =>
    run(async () => {
      const opening = await checkShortOpening({ projectDir: projectDirFromArg(project), name: options.name });
      process.exitCode = openingExitCode(opening);
    }),
  );

program
  .command('short-learnings')
  .description(
    'Write learnings/shorts.md again: every measured Short of every project with its hook line, frame-0 sentence, length and numbers, newest post first. The board writes it on every saved measurement; the same records give the same bytes.',
  )
  .action(() =>
    run(async () => {
      const result = await writeShortLearnings(repoRoot());
      for (const line of result.skipped) console.error(`Skipped ${line}`);
      console.log(`Wrote ${relative(process.cwd(), result.path) || result.path} (${result.shorts} measured Short${result.shorts === 1 ? '' : 's'}).`);
    }),
  );

const shortNumbers = program
  .command('short-numbers')
  .description("The numbers of posted Shorts (entered on the release board's post cards).");

shortNumbers
  .command('pull')
  .description(
    "Fill the empty 7-day fields (views, engaged views, average percentage viewed) of every posted YouTube Short that is at least 10 days old from the YouTube Analytics API. A number you entered stays; the viewed percentage is never pulled. Needs the analytics scope: publish-auth youtube. A user command, never a stage.",
  )
  .option('--project <slug>', 'Only this project')
  .option('--mock', 'Use the mock reader: made-up numbers, no token, no network, nothing written')
  .action((options: { project?: string; mock?: boolean }) =>
    run(async () => {
      const { pullShortMeasurements } = await import('./short-measurement-pull.js');
      const result = await pullShortMeasurements({ root: repoRoot(), project: options.project, mock: options.mock, log: (line) => console.log(line) });
      for (const line of result.skipped) console.log(`Skipped ${line}`);
      const count = `${result.pulled.length} Short${result.pulled.length === 1 ? '' : 's'}`;
      console.log(options.mock ? `Mock: the 7-day numbers of ${count} would be pulled; nothing was written.` : `Pulled the 7-day numbers of ${count}.`);
    }),
  );

program
  .command('upload-text [project]')
  .description('Render review/upload.md from review/upload.yaml.')
  .action((project: string | undefined) =>
    run(async () => {
      const path = await writeUploadText(projectDirFromArg(project), (file) => {
        try {
          return probeVideo(file).duration;
        } catch {
          return undefined;
        }
      });
      console.log(`✔ Upload text: ${path}`);
    }),
  );

program
  .command('release [project]')
  .description(
    'Collect and build renders/release/: every format, thumbnails, Shorts, the song as WAV, cover, Spotify canvas, lyrics, ' +
      'platform texts, README, and manifest. Renders only missing or stale formats; rewrites only its own files.',
  )
  .option('--no-render', 'List missing or stale renders as TODOs instead of rendering them')
  .option('--canvas-from <time>', 'Canvas start: seconds or an anchor, e.g. section:chorus_1 (default: a lyric-free window near the first chorus)')
  .option('--canvas-seconds <n>', 'Canvas length, 3-8 s (default 6)', (value) => Number(value))
  .option('--replan', 'Plan the release calendar again instead of keeping its times')
  .action((project: string | undefined, options: { render: boolean; canvasFrom?: string; canvasSeconds?: number; replan?: boolean }) =>
    run(async () => {
      await runRelease({ projectDir: projectDirFromArg(project), render: options.render, canvasFrom: options.canvasFrom, canvasSeconds: options.canvasSeconds, replan: options.replan });
    }),
  );

program
  .command('calendar [project]')
  .description(
    'Plan review/calendar.yaml: when what goes online where, in the next free slots of config/release-schedule.yaml ' +
      '(release day, Shorts slots, posting times), without colliding with other projects. Keeps times already planned.',
  )
  .option('--replan', 'Plan again from scratch instead of keeping the planned times')
  .option('--done-until <date>', 'Mark every event up to this day (YYYY-MM-DD or today) as done, for a song that is already out')
  .action((project: string | undefined, options: { replan?: boolean; doneUntil?: string }) =>
    run(async () => {
      const { runCalendar } = await import('./release-calendar.js');
      await runCalendar({ projectDir: projectDirFromArg(project), root: repoRoot(), replan: options.replan, doneUntil: options.doneUntil });
    }),
  );

program
  .command('board')
  .alias('release-board')
  .description(
    'Open the board: a local page over the workspace. Production shows every project and series (stages, budget, queue, ' +
      'reviews, renders, and the next command for Claude Code); release shows each release package per platform (files, ' +
      'texts to copy, limits, settings, links), the release calendar of all projects, and what is posted (review/release-status.json).',
  )
  .option('--port <n>', 'Port', (value) => Number(value), 4848)
  .option('--host <address>', 'Address to listen on; 0.0.0.0 only inside a container whose port is published to 127.0.0.1', '127.0.0.1')
  .option('--watch <minutes>', 'Also run the watchdog round (release-run and the production scan) every N minutes, as the container does', (value) => Number(value))
  .action((options: { port: number; host: string; watch?: number }) =>
    run(async () => {
      const { startBoard } = await import('./release-board.js');
      const { url, stop } = await startBoard({ root: repoRoot(), port: options.port, host: options.host });
      console.log(`Board: ${url.replace('://0.0.0.0:', '://127.0.0.1:')}  (Ctrl+C to stop)`);
      // End the open streams and the server, then the process.
      for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        process.once(signal, () => {
          const force = setTimeout(() => process.exit(0), 5000);
          force.unref();
          void stop().finally(() => process.exit(0));
        });
      }
      if (options.watch !== undefined) {
        if (!(options.watch >= 1)) throw new ValidationError('--watch takes minutes, at least 1');
        const { watchLoop } = await import('./production-watch.js');
        watchLoop({ root: repoRoot(), everyMinutes: options.watch });
        console.log(`Watchdog: a round every ${options.watch} minute(s); do not also run release-timer.`);
      }
      await new Promise(() => undefined);
    }),
  );

program
  .command('ask <dir>')
  .description(
    'Put a question on the board (ADR 0069): a surface – a JSON array of A2UI 1.0 messages from the surface catalog – ' +
      'stored as review/questions/<key>.json of the project or series – then waits for the answer and prints one ' +
      'line of JSON: answered (with action, context and data), dismissed (do not ask this key again), open (run the ' +
      'same command again), or left-open once 30 minutes have passed since the question was asked (tell the user it ' +
      'waits on the board and end the step). A refused surface prints one line per fault (JSON pointer: reason) on ' +
      'stderr and exits 1. Call it with a Bash timeout of 600000 ms: one call waits up to 540 seconds.',
  )
  .requiredOption('--key <key>', 'Lowercase letters, digits and hyphens, at most 64 characters; asking the same key again does not ask twice')
  .requiredOption('--title <title>', '1 to 120 characters')
  .requiredOption('--surface <file>', 'The surface file')
  .option('--wait <seconds>', 'Whole seconds to wait for the answer, 0 to 540', '540')
  .action((dir: string, options: { key: string; title: string; surface: string; wait: string }) =>
    run(async () => {
      const { ask } = await import('./ask.js');
      process.exitCode = await ask({ dir, ...options });
    }),
  );

program
  .command('agent-report <dir>')
  .description(
    "Put a report on the project's Agent tab (ADR 0069): a surface – a JSON array of A2UI 1.0 messages from the surface " +
      'catalog, e.g. a QA summary with its stills – stored as review/reports/<key>.json of the project or series, shown ' +
      'in the full width. It asks nothing and does not wait. The same key replaces the report; a project keeps at most ' +
      '20. A refused report prints one line per fault (JSON pointer: reason) on stderr, an action that goes to the ' +
      'agent as "A report cannot ask: remove the action at <JSON pointer>, or use ask.", and exits 1. With --remove ' +
      'and the key it deletes that report instead (the files it showed stay); a key with no report exits 1.',
  )
  .requiredOption('--key <key>', 'Lowercase letters, digits and hyphens, at most 64 characters; showing the same key again replaces the report')
  .option('--title <title>', '1 to 120 characters; required unless --remove')
  .option('--surface <file>', 'The surface file; required unless --remove')
  .option('--remove', 'Remove the report of the key; takes no --title or --surface')
  .action((dir: string, options: { key: string; title?: string; surface?: string; remove?: boolean }) =>
    run(async () => {
      const { agentReport } = await import('./agent-report.js');
      process.exitCode = await agentReport({ dir, ...options });
    }),
  );

program
  .command('watch')
  .description(
    'One watchdog round: the release autopilot (release-run) and the production scan, which records stage, render, queue, and budget ' +
      'events and stalled stages in .cache/watch/ for the board. Run by the timer or the board container; never by a pipeline stage.',
  )
  .option('--every <minutes>', 'Keep running and start a round every N minutes', (value) => Number(value))
  .option('--no-autopilot', 'Only the production scan')
  .action((options: { every?: number; autopilot: boolean }) =>
    run(async () => {
      const { watchLoop, watchRound } = await import('./production-watch.js');
      if (options.every === undefined) {
        const { errors } = await watchRound({ root: repoRoot(), autopilot: options.autopilot, every: Number(process.env.CORESLOPPER_TIMER_EVERY) || undefined });
        if (errors.length) process.exitCode = 1;
        return;
      }
      if (!(options.every >= 1)) throw new ValidationError('--every takes minutes, at least 1');
      watchLoop({ root: repoRoot(), everyMinutes: options.every });
      await new Promise(() => undefined);
    }),
  );

program
  .command('release-run')
  .description(
    'The release autopilot: post what is due of every release you approved on the release board, by API, at its calendar time. ' +
      'Run by the timer (release-timer install); never by a pipeline stage.',
  )
  .option('--project <slug>', 'Only this project')
  .option('--dry-run', 'Print what is due; post and write nothing')
  .option('--plan', 'Print every release event of every publicly released project with a calendar, approved or not, with its state, and stop')
  .action((options: { project?: string; dryRun?: boolean; plan?: boolean }) =>
    run(async () => {
      const { autopilotOverview, runAutopilot } = await import('./release-autopilot.js');
      if (options.plan) return autopilotOverview(repoRoot());
      const stamp = new Date().toISOString();
      const result = await runAutopilot({ root: repoRoot(), project: options.project, dryRun: options.dryRun });
      const acted = result.projects.reduce((sum, project) => sum + project.acted.length, 0);
      const attention = result.projects.reduce((sum, project) => sum + project.attention.length, 0);
      console.log(`${stamp} release-run: ${acted} action(s), ${attention} item(s) need you${result.locked ? ' (another run was active)' : ''}`);
    }),
  );

program
  .command('release-approve <project>')
  .description('Approve a release for the autopilot (the board\'s "Approve release" button); a proposed release day becomes release.release_date. A user command.')
  .option('--revoke', 'Withdraw the approval: nothing more goes out by itself')
  .action((project: string, options: { revoke?: boolean }) =>
    run(async () => {
      const { approveRelease, revokeApproval } = await import('./release-autopilot.js');
      const dir = projectDirFromArg(project);
      if (options.revoke) {
        await revokeApproval(dir);
        console.log('Approval withdrawn: the autopilot leaves this release alone.');
        return;
      }
      const status = await approveRelease(dir, { root: repoRoot(), now: new Date() });
      console.log(`Approved: the release of ${status.approval!.release_date} goes out at its calendar times (release-run).`);
    }),
  );

program
  .command('release-timer [action]')
  .description('The timer that runs the watchdog round (watch: release-run and the production scan): show (default) | install | remove | status. WSL: Windows Task Scheduler; Linux: systemd user timer; macOS: launchd. Not needed when the board container runs.')
  .option('--every <minutes>', 'Minutes between runs', (value) => Number(value), 5)
  .action((action: string | undefined, options: { every: number }) =>
    run(async () => {
      const { releaseTimer } = await import('./release-timer.js');
      await releaseTimer(validateChoice(action ?? 'show', ['show', 'install', 'remove', 'status'] as const, 'action'), { root: repoRoot(), everyMinutes: options.every });
    }),
  );

program
  .command('publish [project]')
  .description(
    'Upload the release package from review/upload.yaml: YouTube as private (or scheduled) videos, TikTok as inbox drafts. ' +
      'A user command, never a pipeline stage; nothing is made public.',
  )
  .option('--platform <platform>', 'youtube | tiktok | all', 'all')
  .option('--only <item>', 'main | shorts | <short name>')
  .option('--schedule <iso-date>', 'YouTube: publish at this time (ISO 8601 with time zone); the video stays private until then')
  .option('--dry-run', 'Validate upload.yaml, files, limits, and quota, and print the plan; no network calls')
  .option('--force', 'Upload again even when review/publish.json has the same file')
  .option('--mock', 'Use the mock adapters (no network); entries are marked as mock')
  .action(
    (
      project: string | undefined,
      options: { platform: string; only?: string; schedule?: string; dryRun?: boolean; force?: boolean; mock?: boolean },
    ) =>
      run(async () => {
        await publishProject({
          projectDir: projectDirFromArg(project),
          platform: validateChoice(options.platform, ['youtube', 'tiktok', 'all'] as const, 'platform') as PlatformChoice,
          only: options.only,
          schedule: options.schedule,
          dryRun: options.dryRun,
          force: options.force,
          mock: options.mock,
          probe: probeVideo,
          onTikTokRefreshToken: (token) => saveEnvValue('TIKTOK_REFRESH_TOKEN', token),
        });
      }),
  );

program
  .command('publish-auth <platform>')
  .description('One-time consent: youtube | tiktok (publish and the autopilot), x | linkedin | instagram (the autopilot). Stores the tokens in .env.')
  .option('--redirect-uri <uri>', 'Loopback redirect URI (TikTok: the one registered in the developer portal)')
  .action((platform: string, options: { redirectUri?: string }) =>
    run(async () => {
      const choice = validateChoice(platform, ['youtube', 'tiktok', 'x', 'linkedin', 'instagram'] as const, 'platform');
      if (choice === 'youtube' || choice === 'tiktok') await publishAuth(choice, { redirectUri: options.redirectUri });
      else await (await import('./social-auth.js')).socialAuth(choice);
    }),
  );

program
  .command('init [dir]')
  .description('Create a new workspace from the bundled runtime.')
  .option('-y, --yes', 'Use defaults and skip prompts')
  .option('--force', 'Merge into a non-empty directory')
  .option('--no-install', 'Skip npm install and uv sync')
  .option('--no-git', 'Do not initialize a git repository')
  .option('--install-tools', 'Install missing uv, Python, ffmpeg, and Claude Code')
  .option('--no-tool-install', 'Do not offer to install system tools')
  .option('--visual <provider>', VISUAL_HELP, 'mock')
  .option('--image-provider <provider>', VISUAL_HELP)
  .option('--video-provider <provider>', INIT_VIDEO_HELP)
  .option('--budget <usd>', 'First project budget in USD', (value) => Number(value))
  .option('--project <slug>', 'First project slug')
  .option('--title <title>', 'First project title')
  .option('--fal-key <key>', 'fal.ai API key (prefer FAL_KEY in the environment)')
  .option('--higgsfield-key <key>', 'Higgsfield credential (prefer HIGGSFIELD_API_KEY in the environment)')
  .option('--topview-key <key>', 'Topview platform key (prefer TOPVIEW_API_PLATFORM_KEY in the environment)')
  .option('--youtube-client-id <id>', 'YouTube OAuth client ID for publish (prefer YOUTUBE_CLIENT_ID in the environment)')
  .option('--youtube-client-secret <secret>', 'YouTube OAuth client secret (prefer YOUTUBE_CLIENT_SECRET in the environment)')
  .option('--tiktok-client-key <key>', 'TikTok client key for publish (prefer TIKTOK_CLIENT_KEY in the environment)')
  .option('--tiktok-client-secret <secret>', 'TikTok client secret (prefer TIKTOK_CLIENT_SECRET in the environment)')
  .option('--skip-project', 'Create the workspace without a first project')
  .action((dir: string | undefined, options: InitCommandOptions) =>
    run(async () => {
      if (options.visual) options.visual = validateChoice(options.visual, VISUAL_PROVIDERS, 'visual provider');
      if (options.imageProvider) {
        options.imageProvider = validateChoice(options.imageProvider, VISUAL_PROVIDERS, 'image provider');
      }
      if (options.videoProvider) {
        options.videoProvider = validateChoice(options.videoProvider, INIT_VIDEO_PROVIDERS, 'video provider');
      }
      await runInitCommand(dir, options);
    }),
  );

program
  .command('new <slug>')
  .description('Create a new project from templates/project, an episode from templates/episode, or a meme from templates/meme (--idea required; setup done).')
  .option('--kind <kind>', 'music-video | episode | meme', 'music-video')
  .option('--series <slug>', 'Episode: the series in projects/<slug>/')
  .option('--episode <n>', 'Episode: the episode number', (value) => Number(value))
  .option('--title <title>')
  .option('--budget <usd>', 'Project budget in USD (required)', (value) => Number(value))
  .option('--brand <kit>', 'Brand kit', 'example')
  .option('--visual <provider>', `${VISUAL_HELP} (default: the workspace's default models, else mock)`)
  .option('--image-provider <provider>', VISUAL_HELP)
  .option('--video-provider <provider>', VIDEO_HELP)
  .option('--lipsync-provider <provider>', `${LIPSYNC_HELP} (default: the video provider; a topview project lip-syncs on fal, a vast project on comfyui)`)
  .option('--distribution <distribution>', 'public | internal (internal: never released publicly, no release package; default: public, nothing written)')
  .option('--idea <text>', 'Meme (required): the idea, in your words; written to pitch.md')
  .option('--setting <text>', 'Meme: where it happens; written to pitch.md')
  .action(
    (
      slug: string,
      options: {
        idea?: string;
        setting?: string;
        title?: string;
        budget?: number;
        brand: string;
        visual?: string;
        imageProvider?: string;
        videoProvider?: string;
        lipsyncProvider?: string;
        kind: string;
        series?: string;
        episode?: number;
        distribution?: string;
      },
    ) =>
      run(async () => {
        const kind = validateChoice(options.kind, ['music-video', 'episode', 'meme'] as const, 'project kind');
        // An episode copies its series' models; the workspace's defaults are for a production of its own.
        const modelChoice = kind === 'episode' ? undefined : await defaultModels([options.visual, options.imageProvider, options.videoProvider, options.lipsyncProvider]);
        const visual = validateChoice(options.visual ?? 'mock', VISUAL_PROVIDERS, 'visual provider');
        const imageProvider = options.imageProvider
          ? validateChoice(options.imageProvider, VISUAL_PROVIDERS, 'image provider')
          : visual;
        const videoProvider = options.videoProvider
          ? validateChoice(options.videoProvider, VIDEO_PROVIDERS, 'video provider')
          : visual;
        const lipsyncProvider = options.lipsyncProvider
          ? validateChoice(options.lipsyncProvider, LIPSYNC_PROVIDERS, 'lip-sync provider')
          : undefined;
        const distribution = options.distribution
          ? validateChoice(options.distribution, ['public', 'internal'] as const, 'distribution')
          : undefined;
        if (kind !== 'meme' && (options.idea !== undefined || options.setting !== undefined)) {
          throw new ValidationError('--idea and --setting are for --kind meme only');
        }
        if (kind === 'meme' && (options.series !== undefined || options.episode !== undefined)) {
          throw new ValidationError('a meme has no series; leave out --series and --episode');
        }
        if (kind === 'meme') {
          // CMD-CreateMeme: pitch.md from the idea and the setting, setup done.
          const { createMeme } = await import('./board-wizard.js');
          await createMeme(repoRoot(), {
            slug,
            title: options.title,
            budget: options.budget,
            ...(modelChoice ? { modelChoice } : { imageProvider, videoProvider, lipsyncProvider }),
            idea: options.idea,
            setting: options.setting,
            internal: distribution === 'internal',
          });
          return;
        }
        await createProject({
          slug,
          title: options.title,
          budget: options.budget,
          brand: options.brand,
          imageProvider: modelChoice?.image?.provider ?? imageProvider,
          videoProvider: modelChoice?.video?.provider ?? videoProvider,
          lipsyncProvider: modelChoice?.lipsync?.provider ?? lipsyncProvider,
          ...(modelChoice?.audio ? { audioProvider: modelChoice.audio.provider } : {}),
          ...(modelChoice ? { modelChoice } : {}),
          kind,
          series: options.series,
          episode: options.episode,
          distribution,
        });
      }),
  );

/** The workspace's default models (ADR 0078) for a new production, unless the command names a provider itself. */
async function defaultModels(providers: (string | undefined)[]) {
  return providers.some((provider) => provider !== undefined) ? undefined : loadModelDefaults(repoRoot());
}

async function loadAndSave(project: string | undefined) {
  const projectDir = projectDirFromArg(project);
  const loaded = await loadProject(projectDir);
  return { loaded, projectDir };
}

program
  .command('lyrics <project>')
  .description('Write lyrics.txt from a file, once every sung line sits under a section tag; --propose prints tags for untagged lyrics instead (blocks that repeat become [Chorus]).')
  .requiredOption('--file <path>', 'The lyrics as plain text')
  .option('--propose', 'Print the lyrics with proposed section tags and the section list; write nothing')
  .action((project: string, options: { file: string; propose?: boolean }) =>
    run(async () => {
      const { readFile } = await import('node:fs/promises');
      const text = await readFile(options.file, 'utf8');
      if (options.propose) {
        const { lyricsSections, proposeTags } = await import('@coreslopper/core');
        const tagged = proposeTags(text);
        console.log(tagged);
        for (const section of lyricsSections(tagged).sections) console.log(`[${section.tag}] ${section.lines[0] ?? ''}`);
        return;
      }
      const { writeLyrics } = await import('./board-wizard.js');
      await writeLyrics(projectDirFromArg(project), text);
      console.log('✔ lyrics.txt written');
    }),
  );

program
  .command('reference <action> [target]')
  .description('The user\'s references of a project or series canon (references.yaml, files in assets/references/): list | add --file | link --url | remove --id. Kinds: look, character, location, storyboard, concept, footage, voice, other.')
  .option('--series', 'The target is a series canon, not a project')
  .option('--file <path>', 'add: the file to copy in')
  .option('--url <url>', 'link: the address')
  .option('--title <title>', 'link: a title')
  .option('--kind <kind>', 'What it is', 'other')
  .option('--subject <text>', 'Who or what it shows')
  .option('--note <text>', 'What the user wants from it')
  .option('--id <id>', 'remove: the reference id')
  .action((action: string, target: string | undefined, options: { series?: boolean; file?: string; url?: string; title?: string; kind: string; subject?: string; note?: string; id?: string }) =>
    run(async () => {
      const wizard = await import('./board-wizard.js');
      const dir = options.series ? seriesDirFromArg(target ?? '.') : projectDirFromArg(target);
      const which = validateChoice(action, ['list', 'add', 'link', 'remove'] as const, 'action');
      if (which === 'add') {
        if (!options.file) throw new ValidationError('add needs --file <path>');
        const reference = await wizard.addReferenceFromPath(dir, options.file, { kind: options.kind, subject: options.subject, note: options.note });
        console.log(`✔ ${reference.id} ${reference.file}`);
      } else if (which === 'link') {
        const reference = await wizard.addReferenceLink(dir, { url: options.url, title: options.title, kind: options.kind, subject: options.subject, note: options.note });
        console.log(`✔ ${reference.id} ${reference.url}`);
      } else if (which === 'remove') {
        await wizard.removeReference(dir, options.id);
        console.log(`✔ ${options.id} removed`);
      } else {
        for (const reference of (await wizard.loadReferences(dir)).references) {
          console.log(`${reference.id}  ${reference.kind.padEnd(10)} ${reference.file ?? reference.url}${reference.subject ? `  · ${reference.subject}` : ''}${reference.note ? `  · ${reference.note}` : ''}`);
        }
      }
    }),
  );

program
  .command('migrate-layout')
  .description('Move series canons from series/<slug>/ to projects/<slug>/ and rewrite the paths that point there (ADR 0035). Stops before any change when a slug is taken.')
  .option('--dry-run', 'Show the moves and rewrites; write nothing')
  .action((options: { dryRun?: boolean }) =>
    run(async () => {
      const { migrateLayout, printLayoutMigration } = await import('./migrate-layout.js');
      printLayoutMigration(await migrateLayout(repoRoot(), { dryRun: options.dryRun }));
    }),
  );

program
  .command('migrate-spoken-text')
  .description("Rename a script line's text_de to text and subtitles: de to spoken in every project (ADR 0064). update runs it too; a second run changes nothing.")
  .option('--dry-run', 'Show the renames; write nothing')
  .action((options: { dryRun?: boolean }) =>
    run(async () => {
      const { migrateSpokenText, printSpokenTextMigration } = await import('./migrate-spoken-text.js');
      printSpokenTextMigration(await migrateSpokenText(repoRoot(), { dryRun: options.dryRun }));
    }),
  );

const character = program
  .command('character')
  .description('The workspace character library (library/characters/<id>/): list | import | new | add-file | use | remove.');

character
  .command('list')
  .description('Every library character with its files, states, and where it is used.')
  .action(() =>
    run(async () => {
      const { listLibrary } = await import('./character-library.js');
      const { characters, errors } = await listLibrary(repoRoot());
      if (!characters.length && !errors.length) console.log('The library is empty. `character import <project>` or `character new` adds characters.');
      for (const entry of characters) {
        const used = entry.usedIn.map((use) => `${use.scope === 'series' ? 'series/' : ''}${use.slug}`).join(', ');
        console.log(`${entry.id.padEnd(20)} ${entry.name}`);
        console.log(`  ${[entry.sheet ? 'sheet' : 'no sheet', `${entry.refs.length} refs`, entry.voice ? 'voice' : '', entry.states.length ? `states: ${entry.states.map((state) => state.id).join(', ')}` : ''].filter(Boolean).join(' · ')}`);
        console.log(`  from ${entry.origin}${used ? ` · used in ${used}` : ''}`);
      }
      for (const error of errors) console.log(`✖ ${error.id}: ${error.error}`);
    }),
  );

character
  .command('import <target>')
  .description('Take the characters of a project or series canon into the library: new entries, or new files and states for entries they came from. Runs by itself when style-character is done.')
  .option('--series', 'The target is a series canon')
  .option('--id <character>', 'Only this character')
  .option('--into <library-id>', 'Merge into this library entry (an earlier copy of the same character)')
  .action((target: string, options: { series?: boolean; id?: string; into?: string }) =>
    run(async () => {
      const { importCharacters } = await import('./character-library.js');
      const dir = options.series ? seriesDirFromArg(target) : projectDirFromArg(target);
      const results = await importCharacters(repoRoot(), dir, { character: options.id, into: options.into });
      if (!results.length) console.log('No character with files to take into the library.');
      for (const result of results) printImport(result);
    }),
  );

character
  .command('new')
  .description('Add a character to the library by hand; add its images and voice with add-file.')
  .requiredOption('--name <name>', 'Display name')
  .requiredOption('--description <text>', 'Who the character is and how they look')
  .option('--id <id>', 'Library id (default: from the name)')
  .option('--prompt <text>', 'Prompt sentence for keyframes')
  .option('--face <rule>', 'full | silhouette | screen-only | voice-only', 'full')
  .option('--tags <list>', 'Comma-separated words for finding the character')
  .option('--files <paths>', 'Reference images to copy in, comma-separated; the first is the sheet unless --sheet is given')
  .option('--sheet <path>', 'The character sheet')
  .action((options: { name: string; description: string; id?: string; prompt?: string; face: string; tags?: string; files?: string; sheet?: string }) =>
    run(async () => {
      const library = await import('./character-library.js');
      const root = repoRoot();
      const entry = await library.addLibraryCharacter(root, options);
      const files = parseCsv(options.files);
      const sheet = options.sheet ?? files.shift();
      if (sheet) await library.addLibraryFile(root, entry.id, sheet, 'sheet');
      for (const file of files) await library.addLibraryFile(root, entry.id, file, 'ref');
      console.log(`✔ ${entry.id} in ${relative(process.cwd(), library.entryDir(root, entry.id)) || '.'}`);
    }),
  );

character
  .command('add-file <id>')
  .description('Copy an image or a voice WAV into a library character.')
  .requiredOption('--file <path>', 'The file')
  .option('--role <role>', 'ref | sheet | voice', 'ref')
  .option('--transcript <text>', 'voice: the exact words of the recording')
  .action((id: string, options: { file: string; role: string; transcript?: string }) =>
    run(async () => {
      const { addLibraryFile } = await import('./character-library.js');
      const role = validateChoice(options.role, ['ref', 'sheet', 'voice'] as const, 'role');
      await addLibraryFile(repoRoot(), id, options.file, role, options.transcript);
      console.log(`✔ ${basename(options.file)} → ${id} (${role})`);
    }),
  );

character
  .command('use <target> <id>')
  .description('Copy a library character into a music video or a series canon: files to characters/<id>/, the entry to characters.yaml with library: <id>.')
  .option('--series', 'The target is a series canon')
  .option('--states <ids>', 'Continuity states to take along, comma-separated, or "all" (default: none)')
  .action((target: string, id: string, options: { series?: boolean; states?: string }) =>
    run(async () => {
      const { useCharacter } = await import('./character-library.js');
      const dir = options.series ? seriesDirFromArg(target) : projectDirFromArg(target);
      const result = await useCharacter(repoRoot(), dir, id, { states: options.states === 'all' ? 'all' : parseCsv(options.states) });
      console.log(`✔ ${result.character} ${result.updated ? 'updated in' : 'added to'} ${basename(dir)}: ${result.files.length} files${result.states.length ? `, states ${result.states.join(', ')}` : ''}`);
    }),
  );

character
  .command('remove <id>')
  .description('Delete a library character and its files; projects keep their copies.')
  .action((id: string) =>
    run(async () => {
      const { removeLibraryCharacter } = await import('./character-library.js');
      await removeLibraryCharacter(repoRoot(), id);
      console.log(`✔ ${id} removed from the library`);
    }),
  );

const set = program
  .command('set')
  .description('The workspace set library (library/sets/<id>/): list, import, use, new, add-file, remove.');

set
  .command('list')
  .description('Every library set, sorted by name, with its references, plates, tags, and the productions that used it.')
  .action(() =>
    run(async () => {
      const { listLibrarySets, setListLines } = await import('./set-library.js');
      console.log(setListLines(await listLibrarySets(repoRoot())).join('\n'));
    }),
  );

set
  .command('import <target>')
  .description('Take the sets of a project or series canon into the library: new entries, or new files and plates for entries they came from. Runs by itself when style-character is done.')
  .option('--series', 'The target is a series canon')
  .option('--id <set>', 'Only this set')
  .option('--into <library-id>', 'Merge into this library entry (an earlier copy of the same set); needs --id')
  .action((target: string, options: { series?: boolean; id?: string; into?: string }) =>
    run(async () => {
      const { importSets } = await import('./set-library.js');
      const dir = options.series ? seriesDirFromArg(target) : projectDirFromArg(target);
      const results = await importSets(repoRoot(), dir, { set: options.id, into: options.into });
      if (!results.length) console.log('No set with files to take into the library.');
      for (const result of results) printSetImport(result);
    }),
  );

set
  .command('use <target> <id>')
  .description('Copy a library set into a music video or a series canon: references to sets/<id>/, every plate to sets/<id>/plates/, its set world to sets/<id>/world/ (a set that names one already keeps its own), the entry to sets.yaml with library: <id>.')
  .option('--series', 'The target is a series canon')
  .option('--plan', 'List the files it would copy and write nothing')
  .action((target: string, id: string, options: { series?: boolean; plan?: boolean }) =>
    run(async () => {
      const { useSet } = await import('./set-library.js');
      const dir = options.series ? seriesDirFromArg(target) : projectDirFromArg(target);
      const result = await useSet(repoRoot(), dir, id, { plan: options.plan });
      const files = `${result.files.length} ${result.files.length === 1 ? 'file' : 'files'}`;
      const plates = `${result.plates.length} ${result.plates.length === 1 ? 'plate' : 'plates'}`;
      if (options.plan) {
        const world = result.world ? ' sets.yaml would name its set world.' : '';
        console.log(`Plan for ${result.set} in ${basename(dir)}: ${files} to copy, ${plates} to add.${world} Nothing is written.`);
        for (const file of result.files) console.log(`  ${file}`);
      } else if (result.updated && !result.changed && !result.files.length) console.log(`✔ ${result.set} is already in ${basename(dir)}`);
      else {
        const world = result.world ? '; sets.yaml now names its set world' : '';
        console.log(`✔ ${result.set} ${result.updated ? 'updated in' : 'added to'} ${basename(dir)}: ${files}, ${plates}${world}`);
      }
    }),
  );

set
  .command('new')
  .description('Add a set to the library by hand; the id comes from the name.')
  .requiredOption('--name <name>', 'Display name')
  .requiredOption('--description <text>', 'The place and how it looks')
  .requiredOption('--prompt <text>', 'Prompt anchor for every keyframe in the set')
  .option('--tags <list>', 'Comma-separated words for finding the set')
  .action((options: { name: string; description: string; prompt: string; tags?: string }) =>
    run(async () => {
      const library = await import('./set-library.js');
      const root = repoRoot();
      const entry = await library.addLibrarySet(root, options);
      console.log(`✔ ${entry.id} in ${relative(process.cwd(), library.setEntryDir(root, entry.id)) || '.'}`);
    }),
  );

set
  .command('add-file <id> <file>')
  .description('Copy an image into a library set as a reference or a plate.')
  .option('--role <role>', 'ref | plate', 'ref')
  .option('--angle <text>', 'plate: camera position and framing ("counter, frontal, waist height")')
  .option('--plate <id>', 'plate: its id (default: from the angle)')
  .action((id: string, file: string, options: { role: string; angle?: string; plate?: string }) =>
    run(async () => {
      const { addLibrarySetFile } = await import('./set-library.js');
      const role = validateChoice(options.role, ['ref', 'plate'] as const, 'role');
      const result = await addLibrarySetFile(repoRoot(), id, file, { role, angle: options.angle, plate: options.plate });
      console.log(result.changed ? `✔ ${basename(file)} → ${id} (${role})` : `✔ ${basename(file)} is already in ${id}`);
    }),
  );

set
  .command('remove <id>')
  .description('Delete a library set and its files, or with --file only that reference or plate. Productions keep their copies.')
  .option('--file <name>', 'Only this file inside the set folder: the entry stops naming it and the file is deleted')
  .action((id: string, options: { file?: string }) =>
    run(async () => {
      const library = await import('./set-library.js');
      if (options.file === undefined) {
        await library.removeLibrarySet(repoRoot(), id);
        console.log(`✔ ${id} removed from the library`);
      } else {
        await library.removeLibrarySetFile(repoRoot(), id, options.file);
        console.log(`✔ ${options.file} removed from ${id}`);
      }
    }),
  );

const world = program
  .command('world')
  .description("Set worlds of a project: render the plates of its sets and its world shots from their set worlds with Meridian (no provider, no cost).");

world
  .command('plates [project]')
  .description(
    "Render every plate that has a plate view from its set's set world into sets/<set>/plates/<plate>.png, write the plates' refs into sets.yaml and the record sets/<set>/world-plates.json, and the plan viewer review/worlds/plates.html. A plate that is current (same set world, view, size and quality, image there) is not rendered again. With --plan Meridian only solves the sets and every plate view and renders nothing. Refused, with nothing rendered, when Meridian is not ready, a venue file is missing, or Meridian refuses a set world or a plate view.",
  )
  .option('--series <series>', "Render the plates of this series canon's set bible into the canon, at the size of the series' master format")
  .option('--set <id>', 'Only this set; it must name a set world')
  .option('--plan', 'Let Meridian solve the set worlds and every plate view and write the plan viewer; render nothing')
  .action((project: string | undefined, options: { series?: string; set?: string; plan?: boolean }) =>
    run(async () => {
      if (options.series !== undefined && project !== undefined) {
        throw new ValidationError('world plates takes a project or --series <series>, not both');
      }
      if (options.series === undefined && project === undefined) {
        throw new ValidationError('world plates needs a project or --series <series>');
      }
      const worldPlates = await import('./world-plates.js');
      const settings = { ...(options.set !== undefined ? { set: options.set } : {}), ...(options.plan ? { plan: true } : {}) };
      const result =
        options.series !== undefined
          ? await worldPlates.renderCanonWorldPlates(repoRoot(), seriesDirFromArg(options.series), {}, settings)
          : await worldPlates.renderWorldPlates(repoRoot(), projectDirFromArg(project), {}, settings);
      console.log(worldPlates.worldPlatesLines(result).join('\n'));
    }),
  );

world
  .command('render <project>')
  .description(
    "Render every world shot of the storyboard from its set world and world direction into assets/worlds/<shot>.16x9.mp4 and <shot>.9x16.mp4 (a project with portrait formats only files the 9:16 clip), with the record assets/worlds/render.json and Meridian's stage record assets/worlds/stage.json. Every run Meridian staged writes its plan viewer review/worlds/shots.html. With --plan Meridian only builds the sets and solves every camera: nothing is rendered or recorded. With --draft it renders Meridian's draft profile (640x360) over the earlier clips and records the quality draft; it is refused while a final world render is current. An episode's run starts from the world state of the nearest earlier episode of its series whose stage record names one of its sets, so what an action moved there starts where it ended; a set that differs from that render is refused, and --fresh starts every part at rest. A run on a current world render of the asked quality renders nothing, except that --fresh renders one that continued an episode again, and a run without it one that was rendered with --fresh when there is an earlier episode to continue from. It also renders again when assets/worlds/stage.json is missing or cannot be read, or when another Meridian version rendered it than the one installed. Meridian's progress is printed as it comes (about 2 s a frame and orientation at 1920x1080 on a fast GPU). Refused, with nothing rendered and the earlier clips kept, when Meridian is not ready, the storyboard has no world shot, a world shot has no valid world direction, a venue file is missing, or Meridian refuses an input or a rendered frame.",
  )
  .option('--plan', 'Let Meridian build the sets and solve every camera in both orientations and write the plan viewer; render nothing')
  .option('--draft', "Render with Meridian's draft profile (640x360) to judge the cameras and moves before the final render")
  .option('--fresh', "An episode only: start every part at rest instead of continuing from the earlier episode's world render")
  .action((project: string, options: { plan?: boolean; draft?: boolean; fresh?: boolean }) =>
    run(async () => {
      const worldRender = await import('./world-render.js');
      const settings = {
        ...(options.plan ? { plan: true } : {}),
        ...(options.draft ? { draft: true } : {}),
        ...(options.fresh ? { fresh: true } : {}),
      };
      const result = await worldRender.renderWorldShots(repoRoot(), projectDirFromArg(project), {}, settings);
      console.log(worldRender.worldRenderLines(result).join('\n'));
    }),
  );

world
  .command('shots <project>')
  .description(
    "List every world shot of the storyboard in its order: its set, its first frame in the film, its frames at the master's frame rate, whether its world direction assets/worlds/<shot>.yaml exists, and the state of the production's world render – not rendered, changed, draft or current. With --json each shot also has its anchors: every section start, lyric line start, downbeat and beat inside it, with its time in the film, its frame in the shot and the anchor to write into a world direction. Meridian is not called and nothing is written.",
  )
  .option('--json', 'Print the world shots as JSON, with the anchors inside each shot')
  .action((project: string, options: { json?: boolean }) =>
    run(async () => {
      const worldRender = await import('./world-render.js');
      const shots = await worldRender.listWorldShots(repoRoot(), projectDirFromArg(project));
      console.log(options.json && shots.length > 0 ? JSON.stringify(shots) : worldRender.worldShotLines(shots).join('\n'));
    }),
  );

const meridian = program
  .command('meridian')
  .description('Meridian, the optional local 3D studio that builds set worlds: install, status, run.');

meridian
  .command('install')
  .description('Install the pinned Meridian into .tools/meridian/ (git, uv, Python 3.12, its doctor); MERIDIAN_DIR in .env names an own checkout that is used as it is.')
  .action(() =>
    run(async () => {
      const { runMeridianInstall } = await import('./meridian.js');
      await runMeridianInstall(repoRoot());
    }),
  );

meridian
  .command('status')
  .description('Say whether Meridian is installed, its version and pinned version, the device, the OpenGL version, and whether it is ready; exits 0 in every state.')
  .option('--json', 'Print the fields as JSON (for the setup skills and the stage runner)')
  .action((options: { json?: boolean }) =>
    run(async () => {
      const { runMeridianStatus } = await import('./meridian.js');
      await runMeridianStatus(repoRoot(), { json: options.json });
    }),
  );

meridian
  .command('run')
  .description("Run Meridian's own command line with the workspace's installation and GPU environment: meridian run -- catalog --json. Its output and exit code pass through unchanged; its CoreSlopper adapter commands (slots, board, suggest, publish, handoff) are refused.")
  .argument('[args...]', "Meridian's arguments, after --")
  .allowUnknownOption()
  .action((args: string[]) =>
    run(async () => {
      const { runMeridianCommand } = await import('./meridian.js');
      process.exitCode = await runMeridianCommand(repoRoot(), args);
    }),
  );

const sound = program
  .command('sound')
  .description('The workspace sound library (library/sounds/<id>/): list, add, edit, remove, check.');

sound
  .command('list')
  .description('Every library sound, sorted by id, with what it is used for, its measurements, licence, and the memes that took it.')
  .option('--tag <tag>', 'Only sounds with this tag')
  .option('--json', 'Print every field as JSON (for the new-meme skill)')
  .action((options: { tag?: string; json?: boolean }) =>
    run(async () => {
      const { listLibrarySounds, soundListLines } = await import('./sound-library.js');
      const listing = await listLibrarySounds(repoRoot(), { tag: options.tag });
      console.log(options.json ? JSON.stringify(listing, null, 2) : soundListLines(listing, options.tag).join('\n'));
    }),
  );

sound
  .command('add <file>')
  .description('Store a local audio file as a WAV in the library with what it is used for; length and loudness are measured, the file is never normalised.')
  .requiredOption('--title <title>', 'What the sound is called ("Vine Boom")')
  .requiredOption('--use-when <text>', 'What it is typically used for ("a dramatic reveal")')
  .option('--id <id>', 'Library id (default: from the title)')
  .option('--tags <list>', 'Comma-separated words for finding the sound')
  .option('--cue <seconds>', 'Where the sound lands, in seconds from its (trimmed) start')
  .option('--trim <a-b>', 'The part to use, in seconds: 0.1-1.2')
  .option('--source <url>', 'Where the sound came from')
  .option('--licence <licence>', 'Its licence (default: unknown)')
  .option('--credit <text>', 'The credit text its licence asks for')
  .action((file: string, options: { title: string; useWhen: string; id?: string; tags?: string; cue?: string; trim?: string; source?: string; licence?: string; credit?: string }) =>
    run(async () => {
      const { addLibrarySound, soundDir } = await import('./sound-library.js');
      const root = repoRoot();
      const entry = await addLibrarySound(root, { file, ...options });
      console.log(`✔ ${entry.id} in ${relative(process.cwd(), soundDir(root, entry.id)) || '.'}: ${entry.length} s, ${entry.loudness} LUFS, licence ${entry.licence}`);
    }),
  );

sound
  .command('edit <id>')
  .description("Change a library sound's metadata, never its file; an empty value clears an optional field. Length and loudness are measured, never typed.")
  .option('--title <title>', 'What the sound is called')
  .option('--use-when <text>', 'What it is typically used for')
  .option('--tags <list>', 'Comma-separated words for finding the sound (replaces the tags)')
  .option('--cue <seconds>', 'Where the sound lands, in seconds from its (trimmed) start')
  .option('--trim <a-b>', 'The part to use, in seconds: 0.1-1.2; without --cue the cue keeps its moment in the file')
  .option('--source <url>', 'Where the sound came from')
  .option('--licence <licence>', 'Its licence (empty: unknown)')
  .option('--credit <text>', 'The credit text its licence asks for')
  .addOption(new Option('--length <seconds>').hideHelp())
  .addOption(new Option('--loudness <lufs>').hideHelp())
  .action((id: string, options: Record<string, string | undefined>) =>
    run(async () => {
      const { updateLibrarySound } = await import('./sound-library.js');
      const { sound: entry, changed } = await updateLibrarySound(repoRoot(), id, options);
      console.log(changed ? `✔ ${entry.id} updated: ${entry.title} – ${entry.use_when}${entry.tags.length ? ` [${entry.tags.join(', ')}]` : ''}` : `✔ ${entry.id}: nothing changed`);
    }),
  );

sound
  .command('remove <id>')
  .description('Delete a library sound and its file. A meme that took it keeps its take; the voice track only warns that its library sound is gone.')
  .action((id: string) =>
    run(async () => {
      const { removeLibrarySound } = await import('./sound-library.js');
      const removed = await removeLibrarySound(repoRoot(), id);
      console.log(`✔ ${removed.id} removed from the library`);
      if (removed.used_in.length) {
        const memes = removed.used_in.join(', ');
        console.warn(`! ${memes} ${removed.used_in.length === 1 ? 'keeps its' : 'keep their'} take; the licence and credit of "${removed.id}" are no longer in the library`);
      }
    }),
  );

sound
  .command('check')
  .description('Check the whole library after hand edits: an entry without its file, a file without an entry, the same file under two ids, a cue or trim outside the length. A swapped file is measured again and its sound.yaml rewritten; nothing is added or removed.')
  .action(() =>
    run(async () => {
      const { checkSoundLibrary, soundCheckLines } = await import('./sound-library.js');
      const check = await checkSoundLibrary(repoRoot());
      console.log(soundCheckLines(check).join('\n'));
      if (check.issues.length) process.exitCode = 1;
    }),
  );

const postCredits = program
  .command('post-credits')
  .description("A music video's post-credits scene (ADR 0063): script.yaml, written by the agent and checked by the hook.");

postCredits
  .command('remove <project>')
  .description('Remove the post-credits scene: delete script.yaml, take voice-track and post-credits-track out of the project, and return every stage from storyboard on to pending. Refused once the release has started.')
  .action((projectArg: string) =>
    run(async () => {
      const { removePostCreditsScene } = await import('./post-credits.js');
      const { removed } = await removePostCreditsScene(projectDirFromArg(projectArg));
      console.log(removed ? '✔ post-credits scene removed; every stage from storyboard on is pending' : '- no post-credits scene to remove');
    }),
  );

const openverse = program
  .command('openverse')
  .description('Openly licensed images and sounds from Openverse (CC0, Public Domain Mark, CC BY, CC BY-SA only): search, fetch with credits.');

openverse
  .command('search <query>')
  .description('Search Openverse under the fixed licence filter (cc0, pdm, by, by-sa); one JSON line per result: id, title, creator, licence, landing page, file URL, size or duration, attribution.')
  .requiredOption('--type <type>', 'image or audio')
  .option('--limit <n>', 'How many results (default: the API default, 20)')
  .option('--aspect <aspect>', 'Images only: wide, tall, or square')
  .action((query: string, options: { type: string; limit?: string; aspect?: string }) =>
    run(async () => {
      const { openverseSearch } = await import('./openverse.js');
      for (const line of await openverseSearch(query, options)) console.log(JSON.stringify(line));
    }),
  );

openverse
  .command('fetch <project> <id>')
  .description('Fetch one Openverse result: an image into assets/openverse/<name>.<ext> with <name>.source.yaml, a sound into the sound library with its licence, source, and credit. Refuses a licence outside the filter and a name that exists.')
  .requiredOption('--type <type>', 'image or audio')
  .requiredOption('--as <name>', 'The file name (image) or library id (audio)')
  .option('--use-when <text>', 'Audio: what the sound is typically used for (required for audio)')
  .option('--title <title>', 'Audio: the library title (default: the Openverse title)')
  .action((projectArg: string, id: string, options: { type: string; as: string; useWhen?: string; title?: string }) =>
    run(async () => {
      const { openverseFetch } = await import('./openverse.js');
      const projectDir = projectDirFromArg(projectArg);
      const fetched = await openverseFetch(projectDir, id, options, { root: repoRoot() });
      if (fetched.type === 'image') {
        const size = fetched.source.width && fetched.source.height ? `, ${fetched.source.width}x${fetched.source.height}` : '';
        console.log(`✔ ${relative(process.cwd(), fetched.file)}${size}, ${fetched.source.licence}; provenance in ${relative(process.cwd(), fetched.sidecar)}`);
      } else {
        console.log(`✔ library sound ${fetched.sound.id}: ${fetched.sound.length} s, ${fetched.sound.loudness} LUFS, licence ${fetched.sound.licence}`);
      }
    }),
  );

function printImport(result: { character: string; id: string; created: boolean; added: string[]; missing: string[] }): void {
  printLibraryImport(result.character, result);
}

function printSetImport(result: { set: string; id?: string; created: boolean; skipped?: boolean; added: string[]; missing: string[] }): void {
  if (result.skipped) {
    console.log(`- ${result.set}: skipped, no files`);
  } else {
    printLibraryImport(result.set, { ...result, id: result.id ?? result.set, missing: [] });
  }
  if (result.missing.length) console.warn(`⚠ ${result.set}: missing in the source: ${result.missing.join(', ')}`);
}

/** What an import took in: one line per item, and the source files it could not find. */
function printLibraryImport(label: string, result: { id: string; created: boolean; added: string[]; missing: string[] }): void {
  const what = result.created ? `new entry ${result.id}` : result.added.length ? `${result.id}: ${result.added.join(', ')}` : `${result.id}: nothing new`;
  console.log(`✔ ${label} → ${what}`);
  if (result.missing.length) console.log(`  missing in the source: ${result.missing.join(', ')}`);
}

program
  .command('stage-start <project> <stage>')
  .description('Mark a stage as running and save state.json.')
  .action((project: string, stage: string) =>
    run(async () => {
      const { loaded } = await loadAndSave(project);
      setStageRunning(loaded.state, stage);
      await saveState(loaded.paths.state, loaded.state);
      console.log(`▶ ${stage} running`);
    }),
  );

program
  .command('stage-done <project> <stage>')
  .description('Mark a stage as done and save state.json.')
  .option('--outputs <paths>', 'Comma-separated output paths')
  .option('--hash <hash>', 'Input hash')
  .action((project: string, stage: string, options: { outputs?: string; hash?: string }) =>
    run(async () => {
      const { loaded } = await loadAndSave(project);
      setStageDone(loaded.state, stage, parseCsv(options.outputs), options.hash);
      await saveState(loaded.paths.state, loaded.state);
      console.log(`✔ ${stage} done`);
      // The characters and sets of finished bibles go into the workspace library.
      if (stage === 'style-character' && existsSync(join(loaded.paths.root, 'characters.yaml'))) {
        try {
          const { importCharacters } = await import('./character-library.js');
          for (const result of await importCharacters(repoRoot(), loaded.paths.root)) printImport(result);
        } catch (error) {
          console.warn(`⚠ character library: ${(error as Error).message}`);
        }
      }
      if (stage === 'style-character' && existsSync(join(loaded.paths.root, 'sets.yaml'))) {
        try {
          const { importSets } = await import('./set-library.js');
          for (const result of await importSets(repoRoot(), loaded.paths.root)) printSetImport(result);
        } catch (error) {
          console.warn(`⚠ set library: ${(error as Error).message}`);
        }
      }
    }),
  );

program
  .command('stage-fail <project> <stage>')
  .description('Mark a stage as failed and save state.json.')
  .option('--error <message>', 'Error message', 'Unknown error')
  .action((project: string, stage: string, options: { error: string }) =>
    run(async () => {
      const { loaded } = await loadAndSave(project);
      setStageFailed(loaded.state, stage, options.error);
      await saveState(loaded.paths.state, loaded.state);
      console.log(`✖ ${stage} failed: ${options.error}`);
    }),
  );

program
  .command('stage-skip <project> <stage>')
  .description('Mark a stage as skipped and save state.json.')
  .option('--reason <message>')
  .action((project: string, stage: string, options: { reason?: string }) =>
    run(async () => {
      const { loaded } = await loadAndSave(project);
      setStageSkipped(loaded.state, stage, options.reason);
      await saveState(loaded.paths.state, loaded.state);
      console.log(`↷ ${stage} skipped${options.reason ? `: ${options.reason}` : ''}`);
    }),
  );

program
  .command('stage-reset <project> <stage>')
  .description('Reset a done, failed, or skipped stage to pending so it can run again.')
  .action((project: string, stage: string) =>
    run(async () => {
      const { loaded } = await loadAndSave(project);
      resetStage(loaded.state, stage);
      await saveState(loaded.paths.state, loaded.state);
      console.log(`↺ ${stage} reset to pending`);
    }),
  );

program
  .command('estimate')
  .description('Estimate a generation batch cost against the project budget.')
  .requiredOption('--role <role>', 'A role (image.keyframe, video.lipsync, …) or an operation (text_to_image, image_to_video, …)')
  .requiredOption('--units <n>', 'Number of images, seconds, or requests', (value) => Number(value))
  .option('--project <project>', 'Project directory for budget checks')
  .option('--provider <provider>', `Provider override: ${UNRENTED_HELP}`)
  .action((options: { role: string; units: number; project?: string; provider?: string }) =>
    run(async () => {
      const models = await loadModelsConfig();
      const loaded = options.project ? await loadProject(projectDirFromArg(options.project)) : undefined;
      const provider = options.provider
        ? validateChoice(options.provider, UNRENTED_PROVIDERS, 'provider')
        : undefined;
      const quote = quoteRole(options.role, {
        models,
        ...(loaded ? { config: loaded.config } : {}),
        ...(provider ? { provider } : {}),
      });
      const cost = quote.cost(options.units);
      console.log(
        `${options.role} → ${quote.operation} [${quote.provider}/${quote.resolved.catalogId} ${quote.resolved.model}]: ${options.units} ${quote.pricing.unit}(s) × ${formatUsd(quote.pricing.usd)} = ${formatUsd(cost)}`,
      );
      if (loaded) {
        const remaining = remainingBudget(loaded.state);
        const cap = effectiveBatchCap(loaded.config, loaded.state);
        console.log(
          `Project remaining: ${formatUsd(remaining)} · batch cap: ${formatUsd(cap)}`,
        );
        if (cost > cap) console.log('✖ Estimate exceeds the batch cap.');
        if (cost > remaining) console.log('✖ Estimate exceeds the remaining project budget.');
      }
    }),
  );

program
  .command('generate [project]')
  .description('Run a paid or mock generation batch with cache, manifest, and budget checks. The art director checks each clip item first (Clip Check); a clip it fails is not generated, and the command exits 1.')
  .requiredOption('--batch <path>', 'Batch JSON/YAML file')
  .option('--series <series>', 'Run the batch for a series canon (budget and manifest of projects/<series>/) instead of a project')
  .option('--dry-run', 'Estimate and print the batch without generating')
  .option('--provider <provider>', `Provider override for this batch: ${ALL_HELP} (lip-sync keeps its own provider)`)
  .option('--lipsync-provider <provider>', `Lip-sync provider override for the lipSync items of this batch: ${ALL_HELP}`)
  .option('--skip-check <reason>', "Generate this batch's clips as they are without the Clip Check; the user's decision, recorded with the reason")
  .action((project: string | undefined, options: { batch: string; series?: string; dryRun?: boolean; provider?: string; lipsyncProvider?: string; skipCheck?: string }) =>
    run(async () => {
      await generateBatch({
        ...(options.skipCheck ? { skipCheck: options.skipCheck } : {}),
        projectDir: projectDirFromArg(project),
        seriesDir: options.series ? seriesDirFromArg(options.series) : undefined,
        batchPath: options.batch,
        dryRun: options.dryRun,
        provider: options.provider
          ? validateChoice(options.provider, ALL_PROVIDERS, 'provider')
          : undefined,
        lipsyncProvider: options.lipsyncProvider
          ? validateChoice(options.lipsyncProvider, ALL_PROVIDERS, 'lipsync-provider')
          : undefined,
      });
    }),
  );

program
  .command('qa [project]')
  .description('Run schema, asset, manifest, render, and optional determinism checks; write review/report.md.')
  .option('--determinism <frame>', 'Render this frame twice and compare hashes', (value) => Number(value))
  .action((project: string | undefined, options: { determinism?: number }) =>
    run(async () => {
      await runQa({
        projectDir: projectDirFromArg(project),
        determinismFrame: options.determinism,
      });
    }),
  );

program
  .command('normalize-audio [project]')
  .description('Normalize audio to -14 LUFS / -1 dBTP with ffmpeg.')
  .requiredOption('--input <path>', 'Source audio file')
  .option('--output <path>', 'Destination (default: audio/song.wav)')
  .action((project: string | undefined, options: { input: string; output?: string }) =>
    run(async () => {
      await normalizeAudio(projectDirFromArg(project), options.input, options.output);
    }),
  );

program
  .command('import-song [project]')
  .description('Register the song at audio/song.wav and the stem at audio/stems/vocals.wav in song.json; converts other formats to WAV.')
  .option('--song <path>', 'Song file (default: audio/song.wav or audio/song.*)')
  .option('--vocals <path>', 'Vocal stem (default: audio/stems/vocals.wav or audio/stems/vocals.*)')
  .action((project: string | undefined, options: { song?: string; vocals?: string }) =>
    run(async () => {
      await importSong(projectDirFromArg(project), options);
    }),
  );

program
  .command('voice-track [project]')
  .description('Episode: generate a take for every audible script line without a current one, then the scene ambience.')
  .option('--dry-run', 'Estimate the takes without generating')
  .action((project: string | undefined, options: { dryRun?: boolean }) =>
    run(async () => {
      await voiceTrack(projectDirFromArg(project), { dryRun: options.dryRun });
    }),
  );

program
  .command('import-takes [project]')
  .description('Episode: register recordings at audio/lines/<line-id>.wav (other formats are converted) in takes.json.')
  .option('--lines <ids>', 'Comma-separated line IDs (default: every file in audio/lines/)')
  .action((project: string | undefined, options: { lines?: string }) =>
    run(async () => {
      await importTakes(projectDirFromArg(project), { lines: parseCsv(options.lines) });
    }),
  );

program
  .command('clip-audio [project]')
  .description(
    'Episode: replace the take of an sfx line with the sound of the clips that play during it (cut at the clip positions, ' +
      'levelled, registered like import-takes); run episode-track afterwards.',
  )
  .requiredOption('--line <id>', 'The sfx line, e.g. l07')
  .option('--shots <ids>', 'Shots whose clip sound is used (default: every clip shot that overlaps the line)')
  .option('--lufs <n>', `Target loudness of the take (default ${CLIP_AUDIO_LUFS})`)
  .action((project: string | undefined, options: { line: string; shots?: string; lufs?: string }) =>
    run(async () => {
      const result = await clipAudioTake(projectDirFromArg(project), {
        line: options.line,
        shots: parseCsv(options.shots),
        lufs: options.lufs === undefined ? undefined : Number(options.lufs),
      });
      for (const piece of result.pieces) {
        console.log(`  ${piece.shot}: ${piece.length.toFixed(2)} s at +${piece.offset.toFixed(2)} s from clip ${piece.from.toFixed(2)} s`);
      }
      for (const note of result.skipped) console.log(`  skipped ${note}`);
      console.log(`${result.line}: ${result.file} (${result.duration.toFixed(2)} s) from ${result.pieces.length} clip(s)`);
    }),
  );

program
  .command('episode-track [project]')
  .description('Episode: place the takes, write timing.json, and mix audio/episode.wav and the speaker stems.')
  .action((project: string | undefined) =>
    run(async () => {
      await episodeTrack(projectDirFromArg(project));
    }),
  );

program
  .command('post-credits-track [project]')
  .description(
    "Music video: build the post-credits scene's track from its takes – audio/post-credits.wav after the song, at the song's loudness, and the speaker stems.",
  )
  .action((project: string | undefined) =>
    run(async () => {
      await postCreditsTrack(projectDirFromArg(project));
    }),
  );

program
  .command('subtitles [project]')
  .description('Episode: write the English subtitles to renders/<slug>.en.srt from the script and effective timing.')
  .action((project: string | undefined) =>
    run(async () => {
      await writeSubtitles(projectDirFromArg(project));
    }),
  );

program
  .command('media-link [project]')
  .description('Store assets/ and renders/ in CORESLOPPER_MEDIA_DIR (e.g. /mnt/d/{slug}) and symlink them into the project.')
  .option('--move', 'Move existing media into the media directory')
  .option('--media-dir <path>', 'Override CORESLOPPER_MEDIA_DIR for this project')
  .action((project: string | undefined, options: { move?: boolean; mediaDir?: string }) =>
    run(async () => {
      const results = await linkProjectMedia(projectDirFromArg(project), {
        move: options.move,
        mediaDir: options.mediaDir,
      });
      for (const link of results) console.log(`✔ ${link.dir} → ${link.target} (${link.action})`);
    }),
  );

program
  .command('footage [project]')
  .description('Import and normalize a footage clip to 1080p/30fps, silent, yuv420p.')
  .requiredOption('--input <path>', 'Source clip')
  .requiredOption('--name <name>', 'Output name (lowercase, dashes)')
  .action((project: string | undefined, options: { input: string; name: string }) =>
    run(async () => {
      await importFootage(projectDirFromArg(project), options.input, options.name);
    }),
  );

program
  .command('audio-segment [project]')
  .description('Cut a lead-only vocal segment (seconds) for a lip-sync shot into assets/audio-segments/<name>.mp3; backing words are muted.')
  .requiredOption('--start <seconds>', 'Segment start in song seconds')
  .requiredOption('--end <seconds>', 'Segment end in song seconds')
  .requiredOption('--name <name>', 'Output name (lowercase, dashes), e.g. shot-012')
  .option('--source <path>', 'Audio source relative to the project (default: audio/stems/lead.wav if present, else audio/stems/vocals.wav, or the speaker stem of --character for an episode)')
  .option('--character <id>', 'Episode: cut from the speaker stem audio/stems/<id>.wav')
  .option('--mute <spans>', 'Also silence these spans, in song seconds: <start>-<end>[,<start>-<end>...] (e.g. unwritten echoes)')
  .option('--keep-backing', 'Do not mute the backing words (parenthesized lyrics) from the timing')
  .option('--format <format>', 'mp3 | wav (Higgsfield Speak takes WAV only)', 'mp3')
  .action(
    (
      project: string | undefined,
      options: { start: string; end: string; name: string; source?: string; character?: string; mute?: string; keepBacking?: boolean; format: string },
    ) =>
      run(async () => {
        await extractAudioSegment(projectDirFromArg(project), Number(options.start), Number(options.end), options.name, {
          source: options.source,
          character: options.character,
          mute: parseMuteSpans(options.mute),
          keepBacking: options.keepBacking,
          format: validateChoice(options.format, ['mp3', 'wav'] as const, 'format'),
        });
      }),
  );

program
  .command('frame [project]')
  .description('Extract the first, middle, or last frame of a clip or render, or the frame at a time, for review or frame chaining.')
  .requiredOption('--input <path>', 'Source clip or render')
  .option('--position <position>', 'first | middle | last', 'last')
  .option('--at <seconds>', 'Frame at this time in seconds instead of --position')
  .option('--out <path>', 'Override the output path')
  .action((project: string | undefined, options: { input: string; position: string; at?: string; out?: string }) =>
    run(async () => {
      if (!['first', 'middle', 'last'].includes(options.position)) {
        throw new ValidationError('Position must be first, middle, or last.');
      }
      const at = options.at === undefined ? undefined : Number(options.at);
      if (at !== undefined && !Number.isFinite(at)) throw new ValidationError('--at takes seconds, e.g. 12.5.');
      await extractFrame(
        projectDirFromArg(project),
        options.input,
        at ?? (options.position as 'first' | 'middle' | 'last'),
        options.out,
      );
    }),
  );

program
  .command('import-run <file> [project]')
  .description('Write terminal/<name>.yaml of the project from the shell calls and commits of a kataster.run file (version 2): a terminal recording for a Terminal shot.')
  .option('--name <name>', "Recording name: letters, digits, - and _ (default: the file's base name)")
  .option('--max-lines <n>', 'Lines an output keeps before its middle is cut', String(DEFAULT_MAX_OUTPUT_LINES))
  .option('--from <n>', 'First event number (seq) to keep')
  .option('--to <n>', 'Last event number (seq) to keep')
  .option('--force', 'Replace an existing recording')
  .action(
    (file: string, project: string | undefined, options: { name?: string; maxLines: string; from?: string; to?: string; force?: boolean }) =>
      run(async () => {
        const integer = (value: string | undefined, flag: string, least: number) => {
          if (value === undefined) return undefined;
          if (!/^\d+$/.test(value) || Number(value) < least) throw new ValidationError(`${flag} takes ${least === 0 ? 'a non-negative' : 'a positive'} integer; got ${JSON.stringify(value)}.`);
          return Number(value);
        };
        const result = await importRun(projectDirFromArg(project), file, {
          name: options.name,
          maxLines: integer(options.maxLines, '--max-lines', 1),
          from: integer(options.from, '--from', 0),
          to: integer(options.to, '--to', 0),
          force: options.force,
        });
        console.log(`✔ ${result.file}: ${result.entries} entries, ${result.cut} ${result.cut === 1 ? 'output' : 'outputs'} cut`);
      }),
  );

program
  .command('pose-extract [project]')
  .description('Pose track of one person in a reference clip: COCO-17 keypoints per frame into assets/poses/<name>.json, with a quality report. A motion source only; no frame or sound of the clip is kept.')
  .requiredOption('--input <clip>', 'Reference clip')
  .requiredOption('--name <id>', 'Track id (lowercase, dashes): assets/poses/<id>.json')
  .option('--from <time>', 'Window start in clip seconds or m:ss')
  .option('--to <time>', 'Window end in clip seconds or m:ss')
  .option('--person <rule>', 'Which person: largest, center, or n (the n-th from the left, from 1)', 'largest')
  .option('--preview', 'Also write assets/poses/<id>.preview.mp4: the skeleton over the clip beside the skeleton alone, for review only')
  .option('--mode <mode>', 'Model size: lightweight | balanced | performance', 'balanced')
  .option('--device <device>', 'onnxruntime device: cpu, or cuda with onnxruntime-gpu installed', 'cpu')
  .option('--out <path>', 'Write the track here instead (the preview goes beside it)')
  .action(
    (
      project: string | undefined,
      options: { input: string; name: string; from?: string; to?: string; person: string; preview?: boolean; mode: string; device: string; out?: string },
    ) =>
      run(async () => {
        await poseExtract(projectDirFromArg(project), {
          input: options.input,
          name: options.name,
          from: options.from,
          to: options.to,
          person: options.person,
          preview: options.preview,
          mode: validateChoice(options.mode, POSE_MODES, 'mode'),
          device: options.device,
          out: options.out,
        });
      }),
  );

program
  .command('review-image [project]')
  .description('Art-director verdict on one generated image or clip (headless claude) of a project or series canon, or on a motion component or a world shot from one sheet of rendered frames; appends to verdicts.jsonl and prints the verdict as JSON.')
  .option('--image <paths>', 'Image to judge; comma-separated for several')
  .option('--component <name>', 'Motion component to judge: the first, middle, and last frame of each shot that draws it (at most 4 shots), in 16:9, 9:16, and 1:1, on one labelled sheet')
  .option('--clip <mp4>', 'Clip to judge: its first, middle, and last frame are extracted and reviewed, and the first frame is measured against the start keyframe')
  .option('--start-frame <png>', 'With --clip: the keyframe the clip starts from (default assets/keyframes/<shot>.png)')
  .option('--shot <id>', 'Storyboard shot the keyframe or clip belongs to')
  .option('--blockout <shot>', 'Blockout preview to judge: its first, middle, and last frame against the shot; subject blockout:<shot>')
  .option('--ref <kind:id>', 'Continuity reference instead of a shot, e.g. state:hf7/walkman-shared, plate:house-ruin/yard-wide, prop:scarf')
  .option('--world <shot>', 'World shot to judge: the first, middle, and last frame of each of its rendered clips on one labelled sheet; subject world:<shot>')
  .option('--attempt <n>', 'Attempt number of this image', '1')
  .option('--focus <text>', 'Extra checks, e.g. the issues the previous attempt failed on')
  .action(
    (
      project: string | undefined,
      options: { image?: string; clip?: string; startFrame?: string; shot?: string; ref?: string; blockout?: string; component?: string; world?: string; attempt: string; focus?: string },
    ) =>
      run(async () => {
        if (options.world !== undefined) {
          if (options.image || options.clip || options.startFrame || options.shot || options.blockout || options.ref || options.component !== undefined) {
            throw new ValidationError('Pass --world alone, without --image, --clip, --start-frame, --shot, --blockout, --ref, or --component.');
          }
          const { reviewWorldShot } = await import('./world-review.js');
          const verdict = await reviewWorldShot(projectDirFromArg(project), {
            shot: options.world,
            attempt: Number(options.attempt),
            focus: options.focus,
          });
          console.log(JSON.stringify(verdict));
          if (verdict.verdict === 'fail') process.exitCode = 2;
          return;
        }
        if (options.component !== undefined) {
          if (options.image || options.clip || options.startFrame || options.shot || options.blockout || options.ref) {
            throw new ValidationError('Pass --component alone, without --image, --clip, --start-frame, --shot, --blockout, or --ref.');
          }
          const { reviewComponent } = await import('./component-review.js');
          const verdict = await reviewComponent(projectDirFromArg(project), {
            component: options.component,
            attempt: Number(options.attempt),
            focus: options.focus,
          });
          console.log(JSON.stringify(verdict));
          if (verdict.verdict === 'fail') process.exitCode = 2;
          return;
        }
        const verdict = await reviewImage(projectDirFromArg(project), {
          images: parseCsv(options.image),
          clip: options.clip,
          startFrame: options.startFrame,
          shot: options.shot,
          blockout: options.blockout,
          ref: options.ref,
          attempt: Number(options.attempt),
          focus: options.focus,
        });
        console.log(JSON.stringify(verdict));
        if (verdict.verdict === 'fail') process.exitCode = 2;
      }),
  );

program
  .command('verdicts [project]')
  .description('Last art-director verdict per shot, reference, motion component, and world shot of a project or series canon (from verdicts.jsonl).')
  .option('--failed', 'Only the subjects whose last verdict is a fail')
  .option('--json', 'Print machine-readable JSON')
  .action((project: string | undefined, options: { failed?: boolean; json?: boolean }) =>
    run(async () => {
      const rows = await summarizeVerdicts(projectDirFromArg(project), { failed: options.failed });
      console.log(options.json ? JSON.stringify(rows) : formatVerdicts(rows));
    }),
  );

program
  .command('assets-plan [project]')
  .description("The assets stage's asset packages, derived from the project's files (storyboard, motion registry, verdicts.jsonl, assets/queue.json): one per planned component, then the AI shots in batches of asset_batch_size, then one for all world shots. A batch is done when its queue items have passed and its shots name the files they play. Writes nothing.")
  .option('--next', 'Print only the id of the next open package (nothing when all are done)')
  .option('--json', 'Print the packages as JSON')
  .action((project: string | undefined, options: { next?: boolean; json?: boolean }) =>
    run(async () => {
      if (options.next && options.json) throw new ValidationError('Pass --next or --json, not both.');
      const { assetsPlan, formatAssetsPlan, nextPackage } = await import('./assets-plan.js');
      const packages = await assetsPlan(projectDirFromArg(project));
      if (options.next) {
        const next = nextPackage(packages);
        if (next) console.log(next.id);
        return;
      }
      console.log(options.json ? JSON.stringify(packages) : formatAssetsPlan(packages));
    }),
  );

program
  .command('storyboard [project]')
  .description("Print excerpts of storyboard.yaml as they stand in the file, each block preceded by '# lines <from>-<to>' (a Read with that offset and limit). Without a selection: one line per shot (id, lines, section, source, components). Writes nothing.")
  .option('--header', 'Everything outside the shots list: the lines before shots: (components included) and any after it')
  .option('--shots <shots>', 'Shots <a>..<b> (inclusive) or <id>,<id>')
  .option('--component <name>', 'The shots that draw the component: motion component, motion layer, or overlay')
  .option('--section <id>', 'The shots of a section')
  .action((project: string | undefined, options: { header?: boolean; shots?: string; component?: string; section?: string }) =>
    run(async () => {
      const { readStoryboardExcerpt } = await import('./storyboard-excerpt.js');
      console.log(await readStoryboardExcerpt(projectDirFromArg(project), options));
    }),
  );

program
  .command('review-apply [project]')
  .description("Fix pass on a contact-sheet review round: write each note's change into its shot in storyboard.yaml verbatim, and print the regions to repair, the shots to generate again, and the renders that show them (JSON).")
  .requiredOption('--round <n>', 'Round number, as in review/rounds/<NNN>.json')
  .action((project: string | undefined, options: { round: string }) =>
    run(async () => {
      const round = Number(options.round);
      if (!Number.isInteger(round) || round < 1) throw new ValidationError(`--round must be a round number, not ${JSON.stringify(options.round)}.`);
      console.log(JSON.stringify(await applyShotRound(projectDirFromArg(project), round), null, 2));
    }),
  );

program
  .command('patch [project]')
  .description('Edit one region of an image and paste it back: crop the box, run it as an image.edit generation (cache, manifest, budget), blend the result in with a soft edge, and file it as the next attempt.')
  .requiredOption('--image <png>', 'Image to repair')
  .requiredOption('--box <x,y,w,h>', 'Region to edit: fractions of the image (0-1) or pixels')
  .requiredOption('--prompt <text>', 'Edit prompt; the crop is image 1, --refs follow as image 2, 3, …')
  .option('--refs <paths>', 'Extra reference images for the edit, comma-separated')
  .option('--shot <id>', 'Shot the image belongs to (names the attempt)')
  .option('--ref <kind:id>', 'Continuity reference the image is, instead of a shot')
  .option('--attempt <n>', 'Attempt number of the patched image; default one after the last reviewed attempt')
  .option('--out <png>', 'Where the patched image goes; default <image dir>/attempts/<name>-a<attempt>.png')
  .option('--replace', 'Also put the patched image in place of --image; the old one is kept as the previous attempt')
  .option('--feather <px>', 'Soft edge in pixels', '24')
  .option('--size <px>', 'Long side the crop is scaled to for the edit', '1024')
  .option('--seed <n>', 'Seed of the edit')
  .addOption(new Option('--workflow <name>').hideHelp())
  .option('--provider <name>', `Override the provider for this edit: ${IMAGE_HELP}`)
  .option('--series <series>', 'Patch an image of this series canon against the series budget')
  .action(
    (
      project: string | undefined,
      options: {
        image: string; box: string; prompt: string; refs?: string; shot?: string; ref?: string; attempt?: string; out?: string;
        replace?: boolean; feather: string; size: string; seed?: string; workflow?: string; provider?: string; series?: string;
      },
    ) =>
      run(async () => {
        rejectWorkflowFlag('patch', options.workflow, 'image');
        const provider = options.provider
          ? validateChoice(options.provider, IMAGE_PROVIDERS, 'provider')
          : undefined;
        const result = await patchImage(projectDirFromArg(project), {
          image: options.image,
          box: options.box,
          prompt: options.prompt,
          references: parseCsv(options.refs),
          subject: options.shot ?? options.ref,
          ...(options.attempt ? { attempt: Number(options.attempt) } : {}),
          out: options.out,
          replace: options.replace,
          feather: Number(options.feather),
          size: Number(options.size),
          ...(options.seed ? { seed: Number(options.seed) } : {}),
          provider,
          ...(options.series ? { seriesDir: seriesDirFromArg(options.series) } : {}),
        });
        console.log(JSON.stringify(result));
      }),
  );

program
  .command('ripple [project]')
  .description('Change one detail of a clip from one edited frame: edit the frame at --at as an image.edit generation, let the MiniMax H3 Max Ripple carry it through the clip, and file the result as the next attempt (recorded in assets/review/ripples.jsonl).')
  .requiredOption('--clip <mp4>', 'Clip to change')
  .requiredOption('--at <seconds>', 'Second of the frame to edit')
  .requiredOption('--prompt <text>', 'The change: edit prompt for the frame; the frame is image 1, --refs follow as image 2, 3, …')
  .option('--refs <paths>', 'Extra reference images for the edit, comma-separated')
  .option('--shot <id>', 'Shot the clip belongs to (names the attempt)')
  .option('--attempt <n>', 'Attempt number of the result; default one after the last reviewed attempt')
  .option('--out <mp4>', 'Where the result goes; default <clip dir>/attempts/<name>-a<attempt>.mp4')
  .option('--replace', 'Also put the result in place of --clip; the old one is kept as the previous attempt')
  .option('--seed <n>', 'Seed of the edit and the Ripple')
  .option('--provider <name>', `Override the provider of the frame's edit: ${IMAGE_HELP}`)
  .action(
    (
      project: string | undefined,
      options: {
        clip: string; at: string; prompt: string; refs?: string; shot?: string; attempt?: string; out?: string;
        replace?: boolean; seed?: string; provider?: string;
      },
    ) =>
      run(async () => {
        const at = Number(options.at);
        if (options.at.trim() === '' || !Number.isFinite(at) || at < 0) {
          throw new ValidationError(`--at must be a second of 0 or more, got "${options.at}".`);
        }
        const seed = options.seed === undefined ? undefined : Number(options.seed);
        if (seed !== undefined && !Number.isInteger(seed)) throw new ValidationError(`--seed must be a whole number, got "${options.seed}".`);
        const provider = options.provider ? validateChoice(options.provider, IMAGE_PROVIDERS, 'provider') : undefined;
        const result = await rippleClip(projectDirFromArg(project), {
          clip: options.clip,
          at,
          prompt: options.prompt,
          references: parseCsv(options.refs),
          subject: options.shot,
          ...(options.attempt ? { attempt: Number(options.attempt) } : {}),
          out: options.out,
          replace: options.replace,
          ...(seed !== undefined ? { seed } : {}),
          provider,
        });
        console.log(JSON.stringify(result));
      }),
  );

program
  .command('sheet [project]')
  .description('Put images side by side on one sheet to look at them together; --box zooms every image into the same region.')
  .requiredOption('--images <paths>', 'Images, comma-separated (at most 12), left to right')
  .option('--name <stem>', 'File name of the sheet under assets/review/sheets/', 'sheet')
  .option('--out <png>', 'Write the sheet here instead')
  .option('--box <x,y,w,h>', 'Crop every image to this region first: fractions (0-1) or pixels')
  .option('--height <px>', 'Height of one tile', '640')
  .option('--columns <n>', 'Tiles per row; default one row, at most 4')
  .action(
    (
      project: string | undefined,
      options: { images: string; name: string; out?: string; box?: string; height: string; columns?: string },
    ) =>
      run(async () => {
        const dir = projectDirFromArg(project);
        const output = options.out
          ? resolve(options.out)
          : join(existsSync(join(dir, 'series.yaml')) ? dir : (await loadProject(dir)).paths.assets, 'review', 'sheets', `${options.name}.png`);
        const images = parseCsv(options.images);
        await makeSheet(images.map((image) => resolve(image)), output, {
          height: Number(options.height),
          ...(options.columns ? { columns: Number(options.columns) } : {}),
          box: options.box,
        });
        console.log(`Sheet written to ${relative(process.cwd(), output)} (${images.map((image, index) => `${index + 1}: ${basename(image)}`).join(', ')})`);
      }),
  );

program
  .command('probe <files...>')
  .description('Size, length, frame rate, and codecs of images, clips, and audio files.')
  .option('--json', 'Print machine-readable JSON')
  .action((files: string[], options: { json?: boolean }) =>
    run(async () => {
      const infos = files.map((file) => mediaInfo(file));
      console.log(options.json ? JSON.stringify(infos) : infos.map(formatMediaInfo).join('\n'));
    }),
  );

const comfy = program.command('comfy').description('The local ComfyUI server: status and restart.');

comfy
  .command('status')
  .description('Server, queue length, VRAM, and the outcome of the last prompts.')
  .option('--json', 'Print machine-readable JSON')
  .action((options: { json?: boolean }) =>
    run(async () => {
      const status = await comfyStatus();
      console.log(options.json ? JSON.stringify(status) : formatComfyStatus(status));
      if (!status.ok) process.exitCode = 1;
    }),
  );

comfy
  .command('restart')
  .description('Restart ComfyUI with the command in COMFYUI_RESTART_COMMAND (.env).')
  .option('--if-stuck', 'Watch the server first (a check every 30 s for 3 minutes) and restart only when every check finds it stuck')
  .action((options: { ifStuck?: boolean }) =>
    run(async () => {
      if (options.ifStuck) {
        const result = await comfyRestartIfStuck();
        if (!result.restarted) return;
      } else {
        await comfyRestart();
      }
      console.log(formatComfyStatus(await comfyStatus()));
    }),
  );

// The tela provider was removed (ST-207): its commands say so instead of "unknown command".
program
  .command('tela', { hidden: true })
  .argument('[args...]')
  .allowUnknownOption()
  .action(() => run(async () => {
    throw new ValidationError(`The tela commands are gone: ${removedProviderMessage('tela')}.`);
  }));

const gpu = program.command('gpu').description('The rented vast GPU (MiniMax H3 on vast.ai) for the vast provider.');

gpu
  .command('up')
  .description('Rent one GPU on vast.ai for the MiniMax H3 Max graph and wait until it is ready (settings: VAST_* in .env).')
  .option('--weights <list>', 'H3 Max weights to download besides int8, comma-separated: pruned-bf16, bf16 (default VAST_H3_WEIGHTS)')
  .option('--json', 'Print the ready rental as machine-readable JSON')
  .action((options: { json?: boolean; weights?: string }) =>
    run(async () => {
      try {
        const rental = await gpuUp({
          root: workspaceRoot ?? repoRoot(),
          log: options.json ? () => undefined : console.log,
          ...(options.weights ? { weights: options.weights.split(',') } : {}),
        });
        if (options.json) console.log(JSON.stringify(rental));
      } catch (error) {
        // Shut down by gpu down while it booted: the message is printed, and that is no failure.
        if (!(error instanceof GpuShutDownElsewhere)) throw error;
        if (options.json) console.log(JSON.stringify({ instanceId: error.instanceId, shutDownElsewhere: true, message: error.message }));
      }
    }),
  );

gpu
  .command('down')
  .description('Shut the rented vast GPU down: destroy the rental labelled for this workspace and record its running time and cost.')
  .option('--json', 'Print the shut-down rentals as machine-readable JSON')
  .action((options: { json?: boolean }) =>
    run(async () => {
      const result = await gpuDown({ root: workspaceRoot ?? repoRoot(), log: options.json ? () => undefined : console.log });
      if (options.json) console.log(JSON.stringify(result));
      // The GPU is down, but its cost was not recorded: the message is already out, the exit says it failed.
      if (gpuDownUnrecorded(result)) process.exitCode = 1;
    }),
  );

gpu
  .command('status')
  .description('Show the rented vast GPU read from vast.ai by its label: state, price, running time, cost so far, and idle time left.')
  .option('--json', 'Print the status as machine-readable JSON')
  .action((options: { json?: boolean }) =>
    run(async () => {
      const { formatGpuStatus, gpuStatus } = await import('./gpu-status.js');
      const status = await gpuStatus({ root: workspaceRoot ?? repoRoot() });
      console.log(options.json ? JSON.stringify(status) : formatGpuStatus(status));
      if (status.missingKey || status.error) process.exitCode = 1;
    }),
  );

const queue = program
  .command('queue')
  .description('The generation queue of a project (assets/queue.json): generate in order, review every result in the background, requeue failed images.');

queue
  .command('add [project]')
  .description('Add items: keyframes or clips built from storyboard.yaml (--kind), or items from a batch file with id and out (--batch).')
  .option('--kind <kind>', 'Build items from the storyboard: keyframe or clip')
  .option('--shots <ids>', 'With --kind: shot ids or ranges, comma-separated (001,004-007); default every shot with the prompt')
  .option('--role <role>', 'With --kind: model role instead of the default')
  .addOption(new Option('--workflow <name>').hideHelp())
  .option('--overrides <file>', 'With --kind: JSON/YAML object of item changes keyed by shot id, e.g. {"shot-008": {"fl2va": {…}}}')
  .option('--batch <file>', 'JSON/YAML array of batch items, each with "id" and "out" (optional "review", "after", "chainFrom")')
  .option('--replace', 'Reset items that are already queued instead of skipping them')
  .option('--no-review', 'File the results without an art-director review (the user judges the render); the Clip Check before a clip stays')
  .option('--dry-run', 'Print the items without adding them')
  .action(
    (
      project: string | undefined,
      options: { kind?: string; shots?: string; role?: string; workflow?: string; overrides?: string; batch?: string; replace?: boolean; review?: boolean; dryRun?: boolean },
    ) =>
      run(async () => {
        rejectWorkflowFlag('queue add', options.workflow, options.kind === 'keyframe' ? 'image' : 'video');
        if (Boolean(options.kind) === Boolean(options.batch)) throw new ValidationError('Pass either --kind keyframe|clip or --batch <file>.');
        const loaded = await loadProject(projectDirFromArg(project));
        let items: QueueItemInput[];
        if (options.batch) {
          const data = await readJsonOrYaml(options.batch);
          if (!Array.isArray(data)) throw new ValidationError(`${options.batch} must be an array of items.`);
          items = data as QueueItemInput[];
        } else {
          const kind = validateChoice(options.kind!, ['keyframe', 'clip'] as const, 'kind');
          const overrides = options.overrides ? ((await readJsonOrYaml(options.overrides)) as Record<string, Record<string, unknown>>) : undefined;
          const built = await buildShotItems(loaded, { kind, shots: parseCsv(options.shots), role: options.role, overrides });
          for (const skipped of built.skipped) console.log(`  skipped ${skipped.shot}: ${skipped.reason}`);
          items = built.items;
        }
        if (options.review === false) items = withoutReview(items);
        if (options.dryRun) {
          console.log(JSON.stringify(items, null, 2));
          return;
        }
        if (items.length === 0) throw new ValidationError('Nothing to add.');
        const result = addToQueue(loaded, items, { replace: options.replace });
        console.log(
          `Added ${result.added.length}${result.replaced.length ? `, replaced ${result.replaced.length}` : ''}` +
            `${result.skipped.length ? `, already queued ${result.skipped.length} (${result.skipped.join(', ')})` : ''}.`,
        );
      }),
  );

queue
  .command('run [project]')
  .description("Work the queue until nothing can move; the art director checks each clip item before it is generated (Clip Check), and one it fails waits as needs-fix; a shot's filed clip is written into storyboard.yaml as its asset. Exit code 2 when items need a fix, or when a filed clip's asset path could not be written. Start it in the background and follow it with `queue wait`.")
  .option('--max-attempts <n>', 'Attempts per item before it waits as needs-fix', '3')
  .option('--reviews <n>', 'Reviews that run at once', '2')
  .option('--tries <n>', 'Tries per generation when the backend fails', '2')
  .option('--timeout <s>', 'Seconds after which a generation counts as hung (default: 1500 for an image; for a clip, by its length and size)')
  .option('--shots <ids>', 'Only the items of these shots, comma-separated ids or ranges (001,004-007); the run stops when they are through')
  .option('--package <id>', 'Only the items of this asset package (`assets-plan`), e.g. batch:2')
  .action(
    (
      project: string | undefined,
      options: { maxAttempts: string; reviews: string; tries: string; timeout?: string; shots?: string; package?: string },
    ) =>
    run(async () => {
      if (options.shots && options.package) throw new ValidationError('Pass either --shots or --package.');
      const projectDir = projectDirFromArg(project);
      let shots = options.shots ? expandShotIds(parseCsv(options.shots)!) : undefined;
      if (options.package) {
        const { assetsPlan } = await import('./assets-plan.js');
        const packages = await assetsPlan(projectDir);
        const chosen = packages.find((entry) => entry.id === options.package);
        if (!chosen) {
          throw new ValidationError(`No asset package ${options.package}; assets-plan lists ${packages.map((entry) => entry.id).join(', ') || 'none'}.`);
        }
        shots = chosen.shots;
      }
      const result = await runQueue(projectDir, {
        maxAttempts: Number(options.maxAttempts),
        reviews: Number(options.reviews),
        tries: Number(options.tries),
        ...(options.timeout !== undefined ? { timeoutSeconds: Number(options.timeout) } : {}),
        ...(shots ? { shots } : {}),
      });
      console.log(
        `Queue done: ${result.passed.length} passed, ${result.needsFix.length} need a fix, ${result.errors.length} error(s), ${result.blocked.length} waiting.`,
      );
      for (const id of [...result.needsFix, ...result.errors]) console.log(`  ${id}`);
      if (result.unwritten.length > 0) {
        console.log('Filed, but not named in storyboard.yaml (the render draws a placeholder there); fix the cause, then run `queue assets`:');
        for (const line of result.unwritten) console.log(`  ${line}`);
      }
      // A generation that hung past its timeout may still hold a timer; do not wait for it.
      process.exit(result.needsFix.length + result.errors.length + result.unwritten.length > 0 ? 2 : 0);
    }),
  );

queue
  .command('status [project]')
  .description('Every item with its status, attempt, last score, and what it waits for.')
  .option('--json', 'Print machine-readable JSON')
  .action((project: string | undefined, options: { json?: boolean }) =>
    run(async () => {
      const loaded = await loadProject(projectDirFromArg(project));
      const state = loadQueue(loaded.paths.assets);
      if (options.json) return void console.log(JSON.stringify(state));
      console.log(formatQueue(state));
      console.log(runningPid(loaded.paths.assets) ? 'A queue run is active.' : 'No queue run is active.');
    }),
  );

queue
  .command('wait [project]')
  .description('Block until an item needs a fix or failed, the run ended, or the timeout passed; prints what changed.')
  .option('--timeout <s>', 'Seconds to wait at most', '540')
  .action((project: string | undefined, options: { timeout: string }) =>
    run(async () => {
      const loaded = await loadProject(projectDirFromArg(project));
      const result = await waitForQueue(loaded.paths.assets, { timeoutSeconds: Number(options.timeout) });
      for (const change of result.changes) console.log(change);
      console.log(
        result.reason === 'needs-fix'
          ? 'An item needs you: see `queue status`.'
          : result.reason === 'finished'
            ? 'No queue run is active.'
            : 'Still running.',
      );
    }),
  );

queue
  .command('retry <project> <id>')
  .description('Put an item back: the next attempt with a new seed (and --prompt/--item/--provider), or only a new review when the last attempt has none.')
  .option('--prompt <text>', 'New prompt for the next attempt')
  .option('--item <file>', 'JSON/YAML object of item fields to merge in, e.g. a rewritten fl2va or other references')
  .option('--provider <name>', `Provider for this one attempt (the cloud fallback): ${UNRENTED_HELP}`)
  .option('--seed <n>', 'Seed of the next attempt')
  .option('--skip-check <reason>', "Generate the clip as it is without the Clip Check; the user's decision, recorded with the reason")
  .action((project: string, id: string, options: { prompt?: string; item?: string; provider?: string; seed?: string; skipCheck?: string }) =>
    run(async () => {
      const loaded = await loadProject(projectDirFromArg(project));
      const provider = options.provider
        ? validateChoice(options.provider, UNRENTED_PROVIDERS, 'provider')
        : undefined;
      const entry = retryItem(loaded.paths.assets, id, {
        prompt: options.prompt,
        ...(options.item ? { item: (await readJsonOrYaml(options.item)) as Record<string, unknown> } : {}),
        provider,
        ...(options.seed ? { seed: Number(options.seed) } : {}),
        ...(options.skipCheck ? { skipCheck: options.skipCheck } : {}),
      });
      console.log(`${entry.id}: ${entry.status}, attempt ${entry.attempt}.${runningPid(loaded.paths.assets) ? '' : ' Start `queue run`.'}`);
    }),
  );

queue
  .command('accept <project> <id>')
  .description("Approve an item by hand: file the given attempt (default: the best one) at its out path, write a shot's clip into storyboard.yaml as its asset, and unlock what derives from it.")
  .option('--attempt <n>', 'Attempt to keep')
  .option('--note <text>', 'Why, e.g. "user approved by eye"')
  .action((project: string, id: string, options: { attempt?: string; note?: string }) =>
    run(async () => {
      const loaded = await loadProject(projectDirFromArg(project));
      const lines: string[] = [];
      const entry = await acceptItem(loaded, id, options.attempt ? Number(options.attempt) : undefined, options.note, (line) => lines.push(line));
      console.log(`${entry.id}: ${entry.note} -> ${entry.out}`);
      for (const line of lines) console.log(`  ${line}`);
    }),
  );

queue
  .command('assets [project]')
  .description(
    "Write the asset path of every clip the queue has filed into storyboard.yaml, where the shot names no file yet: on an ai-clip shot as its asset, on a mixed shot as the asset of its AI-clip layer. `queue run` and `queue accept` do it for the clips they file; this repairs a project whose clips were filed without their paths. Generates nothing; a second run changes nothing.",
  )
  .action((project: string | undefined) =>
    run(async () => {
      const results = await writeFiledClipAssets(projectDirFromArg(project));
      for (const line of clipAssetLines(results)) console.log(line);
      const count = (status: (typeof results)[number]['status']) => results.filter((result) => result.status === status).length;
      console.log(
        `Wrote ${count('written')} asset path(s); ${count('unchanged')} already named, ${count('kept')} shot(s) keep the file they name, ${count('failed')} not written.`,
      );
      if (count('failed') > 0) process.exitCode = 1;
    }),
  );

queue
  .command('drop <project> <id>')
  .description('Remove an item from the queue; its files stay.')
  .action((project: string, id: string) =>
    run(async () => {
      const loaded = await loadProject(projectDirFromArg(project));
      console.log(`Dropped ${dropItem(loaded.paths.assets, id).id}.`);
    }),
  );

program
  .command('doctor')
  .description('Check the workspace, its files and layout, tools, provider keys, and publishing credentials.')
  .option('--json', 'Print machine-readable JSON')
  .action((options: { json?: boolean }) =>
    run(async () => {
      const root = workspaceRoot ?? process.cwd();
      const result = await runDoctor(root, { json: options.json });
      if (!result.ok) process.exitCode = 1;
    }),
  );

const bench = program
  .command('bench')
  .description('Model bench: render fixed cases from past projects on several targets and compare them (bench/).');

bench
  .command('list')
  .description('List bench cases, their fixtures, and the targets.')
  .action(() => run(() => listBench()));

bench
  .command('import')
  .description(
    'Copy the case fixtures (keyframes, references, vocal segments, known good results) into bench/fixtures/, and generate the generated ones.',
  )
  .option('--from <workspace>', 'Workspace (or its projects/ directory) that holds the source projects; default this repository')
  .option('--cases <ids>', 'Comma-separated case ids; default all')
  .option('--set <set>', 'Only the cases of this bench set')
  .option('--force', 'Copy or generate again even when a fixture exists')
  .option('--provider <provider>', `Provider of the generated fixtures: ${UNRENTED_HELP}; default comfyui`)
  .option('--dry-run', 'Print the fixtures to generate and their cost; generate nothing')
  .action((options: { from?: string; cases?: string; set?: string; force?: boolean; provider?: string; dryRun?: boolean }) =>
    run(async () => {
      const summary = await importBenchFixtures({
        from: options.from,
        cases: parseCsv(options.cases),
        set: options.set,
        force: options.force,
        ...(options.provider ? { provider: validateChoice(options.provider, UNRENTED_PROVIDERS, 'provider') } : {}),
        dryRun: options.dryRun,
      });
      if (summary.missing.length > 0) process.exitCode = 1;
    }),
  );

bench
  .command('run')
  .description('Render the selected cases on the targets, with cost estimate, bench budget, and cache; writes bench/runs/<id>/.')
  .requiredOption('--targets <names>', 'Comma-separated target names from bench/targets.yaml')
  .option('--set <set>', 'Bench set, e.g. core or smoke')
  .option('--cases <ids>', 'Comma-separated case ids')
  .option('--seeds <n>', 'Seeds per case (case seed, +101, +202, ...)', '1')
  .option('--repeat', 'Render the first seed twice without cache and compare the bytes')
  .option('--fresh', 'Ignore cached generations (measures time again)')
  .option('--transcribe', 'Transcribe speech outputs with faster-whisper and compute the word error rate')
  .option('--id <id>', 'Run name; an existing run is extended')
  .option('--dry-run', 'Estimate and list the generations without running them')
  .action(
    (options: {
      targets: string;
      set?: string;
      cases?: string;
      seeds: string;
      repeat?: boolean;
      fresh?: boolean;
      transcribe?: boolean;
      id?: string;
      dryRun?: boolean;
    }) =>
      run(async () => {
        const seeds = Number(options.seeds);
        if (!Number.isInteger(seeds) || seeds < 1) throw new ValidationError('--seeds must be a positive integer.');
        const finished = await runBench({
          targets: parseCsv(options.targets),
          set: options.set,
          cases: parseCsv(options.cases),
          seeds,
          repeat: options.repeat,
          fresh: options.fresh,
          transcribe: options.transcribe,
          id: options.id,
          dryRun: options.dryRun,
        });
        // A run in which nothing generated is a failed run, not a finished one.
        if (!options.dryRun && finished.results.length > 0 && finished.results.every((result) => result.status === 'error')) process.exitCode = 1;
      }),
  );

bench
  .command('report [run]')
  .description('Rebuild bench/runs/<run>/index.html from run.json, scores.json, and ratings.json; default the latest run.')
  .action((runArg: string | undefined) =>
    run(async () => {
      console.log(`Report: ${await writeBenchReport(resolveRunDir(runArg))}`);
    }),
  );

program
  .command('validate-file <file>')
  .description('Validate a changed project file (used by the Claude Code hook).')
  .action((file: string) =>
    run(async () => {
      const kind = await validateChangedFile(file);
      if (kind) console.log(`✔ ${kind} valid: ${file}`);
    }),
  );

await program.parseAsync(process.argv);
