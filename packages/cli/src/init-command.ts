import { resolve } from 'node:path';
import { ValidationError, removedProviderMessage } from '@coreslopper/core';
import { checkComfyUI, resolveHiggsfieldCredentials, resolveTopviewApiKey } from '@coreslopper/providers';
import {
  defaultProjectSlug,
  initWorkspace,
  type FirstProjectOptions,
  type InitResult,
  type VideoProvider,
  type VisualProvider,
} from './init.js';
export { INIT_VIDEO_PROVIDERS, VISUAL_PROVIDERS } from './init.js';
import { onboard } from './onboarding.js';
import { checkPublishClients, pendingPublishAuth, publishClientEnv, type PublishClientOptions } from './publish-setup.js';
import { validateFalKey, validateHiggsfieldKey, validateTopviewKey } from './tools.js';

export interface InitCommandOptions extends PublishClientOptions {
  yes?: boolean;
  force?: boolean;
  install?: boolean;
  git?: boolean;
  installTools?: boolean;
  toolInstall?: boolean;
  visual?: VisualProvider;
  imageProvider?: VisualProvider;
  videoProvider?: VideoProvider;
  budget?: number;
  project?: string;
  title?: string;
  falKey?: string;
  higgsfieldKey?: string;
  topviewKey?: string;
  skipProject?: boolean;
  runtime?: string;
}

export function validateChoice<T extends string>(value: string, choices: readonly T[], label: string): T {
  if (!choices.includes(value as T)) {
    const removed = removedProviderMessage(value);
    throw new ValidationError(`Invalid ${label}: ${removed ?? `${value}. Use one of: ${choices.join(', ')}.`}`);
  }
  return value as T;
}

export function printInitSummary(result: InitResult): void {
  console.log(`✔ Workspace created: ${result.targetDir}`);
  console.log(`  runtime: ${result.runtimeVersion}`);
  if (result.projectSlug) console.log(`  project: ${result.projectSlug}`);
  console.log(`  dependencies: ${result.installed ? 'installed' : 'not installed'}`);
  console.log(`  audio analysis: ${result.uvSynced ? 'ready' : 'not synced'}`);
  console.log(`  git: ${result.gitInitialized ? 'initialized' : 'not initialized'}`);
  for (const warning of result.warnings) console.warn(`  ! ${warning}`);
  console.log('');
  console.log('Next:');
  console.log(`  cd ${result.targetDir}`);
  if (!result.installed) console.log('  npm install');
  if (!result.uvSynced) console.log('  npm run python:sync');
  console.log('  npm run cli -- doctor');
  console.log('  npm run demo:preview');
  if (result.projectSlug) console.log(`  claude   # then /new-video ${result.projectSlug}, or /new-series`);
  else console.log('  claude   # then /new-video or /new-series');
  console.log('  npm run cli -- board   # production, review, and release');
}

export async function runInitCommand(targetArg: string | undefined, options: InitCommandOptions): Promise<void> {
  const nonInteractive = Boolean(options.yes) || !process.stdin.isTTY;

  if (!nonInteractive) {
    await onboard({
      dir: targetArg,
      force: options.force,
      install: options.install,
      git: options.git,
      installTools: options.toolInstall === false ? false : options.installTools,
      visual: options.visual,
      imageProvider: options.imageProvider,
      videoProvider: options.videoProvider,
      budget: options.budget,
      projectSlug: options.project,
      title: options.title,
      falKey: options.falKey,
      higgsfieldKey: options.higgsfieldKey,
      topviewKey: options.topviewKey,
      youtubeClientId: options.youtubeClientId,
      youtubeClientSecret: options.youtubeClientSecret,
      tiktokClientKey: options.tiktokClientKey,
      tiktokClientSecret: options.tiktokClientSecret,
      noProject: options.skipProject,
    });
    return;
  }

  const target = resolve(targetArg ?? '.');
  const visual = options.visual ?? 'mock';
  const image = options.imageProvider ?? visual;
  const video = options.videoProvider ?? visual;
  const falKey = options.falKey ?? process.env.FAL_KEY;
  const higgsfieldKey = options.higgsfieldKey ?? resolveHiggsfieldCredentials();
  const topviewKey = options.topviewKey ?? resolveTopviewApiKey();
  for (const provider of new Set([image, video])) {
    if (provider === 'comfyui') {
      const server = await checkComfyUI();
      if (!server.ok) {
        console.warn(`! ComfyUI is not reachable at ${server.url} (${server.message}). Start it or set COMFYUI_URL in .env.`);
      }
    }
    if (provider === 'fal') {
      if (!falKey) {
        console.warn('! No FAL_KEY was provided. Add it to .env before generating paid assets.');
      } else {
        const check = await validateFalKey(falKey);
        if (check.status !== 'valid') console.warn(`! Could not verify the fal.ai key (${check.message}).`);
      }
    }
    if (provider === 'higgsfield') {
      if (!higgsfieldKey) {
        console.warn(
          '! No Higgsfield credential was provided. Add HIGGSFIELD_API_KEY to .env before generating paid assets.',
        );
      } else {
        const check = await validateHiggsfieldKey(higgsfieldKey);
        if (check.status !== 'valid') {
          console.warn(`! Could not verify the Higgsfield credential (${check.message}).`);
        }
      }
    }
    if (provider === 'topview') {
      if (!topviewKey) {
        console.warn('! No Topview key was provided. Add TOPVIEW_API_PLATFORM_KEY to .env before generating paid assets.');
      } else {
        const check = await validateTopviewKey(topviewKey);
        if (check.status !== 'valid') console.warn(`! Could not verify the Topview key (${check.message}).`);
      }
    }
  }

  const publishEnv = publishClientEnv(options);
  for (const problem of await checkPublishClients(publishEnv)) console.warn(`! ${problem}`);

  const projectSlug = options.project ?? defaultProjectSlug(target);
  const project: FirstProjectOptions | null = options.skipProject
    ? null
    : {
        slug: projectSlug,
        title: options.title,
        budget: options.budget ?? 50,
        image,
        video,
      };

  const result = await initWorkspace({
    targetDir: target,
    runtimeDir: options.runtime,
    force: options.force,
    install: options.install,
    git: options.git,
    tools: options.toolInstall === false ? false : options.installTools,
    project,
    falKey,
    higgsfieldKey,
    topviewKey,
    publishEnv,
  });
  printInitSummary(result);
  for (const command of pendingPublishAuth(publishEnv)) console.log(`  ${command}   # once, opens the browser`);
  if (!result.installed && options.install !== false) process.exitCode = 1;
}
