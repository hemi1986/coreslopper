import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  H3_CONTROL_MODEL_FILES,
  checkComfyUI,
  comfyDownloadCommand,
  comfyUIBaseUrl,
  inspectWorkflowDir,
  resolveHiggsfieldCredentials,
  resolveTikTokCredentials,
  resolveTopviewApiKey,
  resolveTopviewAvatarCredentials,
  resolveYouTubeCredentials,
  resolveXCredentials,
  resolveLinkedInCredentials,
  resolveInstagramCredentials,
  linkedinTokenDaysLeft,
  instagramTokenDaysLeft,
  type ComfyModelFileHint,
  type FetchLike,
} from '@coreslopper/providers';
import { MERIDIAN_DIR_VARIABLE, meridianCpuAdvice, loadModelsConfig, loadReleaseSchedule, modelCatalog, removedProviderMessage, scheduleZoneWarning } from '@coreslopper/core';
import { detectTools, type ToolCheck } from './tools.js';
import { isWorkspace, loadWorkspaceEnv } from './workspace.js';
import { LEGACY_LAYOUT_HINT, legacySeries } from './migrate-layout.js';
import { vastProjects } from './gpu-watch.js';
import { meridianStatus, meridianVersionDiffers, type MeridianStatusDeps } from './meridian.js';

export interface DoctorCheck {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
  required: boolean;
  group: 'workspace' | 'tool' | 'credentials' | 'local';
}

export interface DoctorResult {
  ok: boolean;
  root: string;
  checks: DoctorCheck[];
}

export interface DoctorOptions {
  json?: boolean;
  /** HTTP client for the local ComfyUI checks, e.g. a test double. */
  fetchImpl?: FetchLike;
}

function fileCheck(
  root: string,
  id: string,
  name: string,
  path: string,
  options: { required?: boolean; detail?: string } = {},
): DoctorCheck {
  const exists = existsSync(join(root, path));
  return {
    id,
    name,
    ok: exists,
    detail: exists ? path : `${path} is missing`,
    required: options.required ?? true,
    group: 'workspace',
  };
}

function toolCheck(tool: ToolCheck): DoctorCheck {
  return {
    id: tool.id,
    name: tool.name,
    ok: tool.ok,
    detail: tool.detail,
    required: tool.required,
    group: 'tool',
  };
}

type ObjectInfoNode = { input?: Record<string, Record<string, unknown>> };

/**
 * ComfyUI's /object_info answer for one node class: its entry, null when the server does not know the class (it
 * answers an empty object), or undefined when the answer cannot be read.
 */
async function objectInfo(baseUrl: string, classType: string, fetchImpl: FetchLike): Promise<ObjectInfoNode | null | undefined> {
  try {
    const response = await fetchImpl(`${baseUrl}/object_info/${encodeURIComponent(classType)}`, {
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as Record<string, ObjectInfoNode>;
    return Object.hasOwn(body, classType) ? body[classType]! : null;
  } catch {
    return undefined;
  }
}

/** File choices of one loader input from ComfyUI's /object_info; undefined when the answer cannot be read. */
async function loaderFiles(
  baseUrl: string,
  classType: string,
  inputName: string,
  fetchImpl: FetchLike,
): Promise<string[] | undefined> {
  try {
    const node = await objectInfo(baseUrl, classType, fetchImpl);
    const spec = node?.input?.required?.[inputName] ?? node?.input?.optional?.[inputName];
    if (!Array.isArray(spec)) return undefined;
    const [first, options] = spec as [unknown, { options?: unknown } | undefined];
    const list = Array.isArray(first) ? first : options?.options;
    return Array.isArray(list) ? list.filter((value): value is string => typeof value === 'string') : undefined;
  } catch {
    return undefined;
  }
}

interface ControlFileProbe {
  hint: ComfyModelFileHint;
  classType: string;
  input: string;
}

const CONTROL_FILE_PROBES: readonly ControlFileProbe[] = [
  { hint: H3_CONTROL_MODEL_FILES.patch, classType: 'ModelPatchLoader', input: 'name' },
  { hint: H3_CONTROL_MODEL_FILES.sdpose, classType: 'CheckpointLoaderSimple', input: 'ckpt_name' },
  { hint: H3_CONTROL_MODEL_FILES.rtDetr, classType: 'UNETLoader', input: 'unet_name' },
];

/**
 * The three files the Fun ControlNet H3 workflows need on the local ComfyUI server. A missing file is named with
 * its download command; the check is skipped when the server is not reachable or does not answer /object_info.
 */
export async function controlModelChecks(
  baseUrl = comfyUIBaseUrl(),
  fetchImpl: FetchLike = fetch,
): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  for (const { hint, classType, input } of CONTROL_FILE_PROBES) {
    const installed = await loaderFiles(baseUrl, classType, input, fetchImpl);
    if (!installed) continue;
    const present = installed.includes(hint.file);
    checks.push({
      id: `comfyui-model-${hint.file}`,
      name: `ComfyUI model ${hint.file}`,
      ok: present,
      detail: present
        ? `installed in models/${hint.folder} (only needed by a control video item)`
        : `models/${hint.folder}/${hint.file} is missing; download it with: ${comfyDownloadCommand(hint)}`,
      required: false,
      group: 'local',
    });
  }
  return checks;
}

/** The node and the two LoRAs the Max workflow's Ripple mode reads besides the Max files (ST-240, ST-247). */
const RIPPLE_NODE = 'WN_RippleClip';
const RIPPLE_LORAS = ['pika_h3_flex_fl2va_v1_bf16.safetensors', 'minimax_H3_Ripple-v1.safetensors'] as const;

/** Whether the server knows a node class: true, false, or undefined when /object_info cannot be read. */
async function hasNode(baseUrl: string, classType: string, fetchImpl: FetchLike): Promise<boolean | undefined> {
  const node = await objectInfo(baseUrl, classType, fetchImpl);
  return node === undefined ? undefined : node !== null;
}

/**
 * What a Ripple Edit needs on the local ComfyUI server besides the Max files: the ComfyUI-WepeNerd node pack and two
 * LoRAs. Without them a Ripple fails only on its first run; the check is skipped when /object_info cannot be read.
 */
export async function rippleModelChecks(
  baseUrl = comfyUIBaseUrl(),
  fetchImpl: FetchLike = fetch,
): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const node = await hasNode(baseUrl, RIPPLE_NODE, fetchImpl);
  if (node !== undefined) {
    checks.push({
      id: 'comfyui-node-wepenerd',
      name: 'ComfyUI node pack ComfyUI-WepeNerd',
      ok: node,
      detail: node
        ? `${RIPPLE_NODE} is installed (only needed by a Ripple Edit)`
        : `${RIPPLE_NODE} is missing; install ComfyUI-WepeNerd (https://github.com/WepeNerd/ComfyUI-WepeNerd) for a Ripple Edit`,
      required: false,
      group: 'local',
    });
  }
  const loras = await loaderFiles(baseUrl, 'LoraLoaderModelOnly', 'lora_name', fetchImpl);
  for (const file of loras ? RIPPLE_LORAS : []) {
    const present = loras!.includes(file);
    checks.push({
      id: `comfyui-model-${file}`,
      name: `ComfyUI model ${file}`,
      ok: present,
      detail: present
        ? 'installed in models/loras (only needed by a Ripple Edit)'
        : `models/loras/${file} is missing; the Max workflow's downloads.md links it (comfyui/README.md, MiniMax H3 Ultimate Max)`,
      required: false,
      group: 'local',
    });
  }
  return checks;
}

/**
 * Meridian's rows (RM-DoctorReport, ST-251): never required. Not installed, another version than the pinned one and the
 * CPU as the device are warnings; an own checkout of `MERIDIAN_DIR` is named and its version is not compared.
 */
export async function meridianChecks(root: string, deps: MeridianStatusDeps = {}): Promise<DoctorCheck[]> {
  const status = await meridianStatus(root, deps);
  const row = (id: string, name: string, ok: boolean, detail: string): DoctorCheck => ({ id, name, ok, detail, required: false, group: 'tool' });
  if (!status.installed) {
    return [
      row(
        'meridian',
        'Meridian',
        false,
        status.source === 'own' ? `${status.reason} (optional: 3D set worlds)` : 'not installed (optional: 3D set worlds – meridian install)',
      ),
    ];
  }
  const own = status.source === 'own';
  const where = own ? `own checkout ${status.dir} (${MERIDIAN_DIR_VARIABLE}), version ${status.version ?? 'unknown'} not compared` : `version ${status.version ?? 'unknown'}`;
  const checks: DoctorCheck[] = [];
  if (!status.ready) {
    checks.push(row('meridian', 'Meridian', false, `${where}: not ready – ${status.reason}`));
  } else if (meridianVersionDiffers(status)) {
    checks.push(row('meridian', 'Meridian', false, `${where}, pinned ${status.pinnedVersion} – run meridian install`));
  } else {
    checks.push(row('meridian', 'Meridian', true, `${where}, ${status.device ?? 'unknown device'}, OpenGL ${status.openglVersion ?? 'unknown'}`));
  }
  if (status.rendersOnCpu) checks.push(row('meridian-device', 'Meridian device', false, meridianCpuAdvice(status.device)));
  return checks;
}

/** Optional local backend: server reachability and the workflow exports. */
export async function comfyUIChecks(
  root: string,
  fetchImpl: FetchLike = fetch,
  baseUrl = comfyUIBaseUrl(),
): Promise<DoctorCheck[]> {
  const server = await checkComfyUI(baseUrl, fetchImpl);
  const dir = process.env.COMFYUI_WORKFLOWS_DIR ? resolve(process.env.COMFYUI_WORKFLOWS_DIR) : join(root, 'comfyui', 'workflows');
  const reports = await inspectWorkflowDir(dir);
  const checks: DoctorCheck[] = [
    {
      id: 'comfyui',
      name: 'ComfyUI (local)',
      ok: server.ok,
      detail: server.ok ? `${server.message} at ${server.url}` : `not reachable at ${server.url} (only needed when a provider is comfyui)`,
      required: false,
      group: 'local',
    },
    ...(server.ok ? await controlModelChecks(baseUrl, fetchImpl) : []),
    ...(server.ok ? await rippleModelChecks(baseUrl, fetchImpl) : []),
  ];
  if (reports.length === 0) {
    checks.push({
      id: 'comfyui-workflows',
      name: 'ComfyUI workflows',
      ok: false,
      detail: `none in ${dir} (see comfyui/README.md)`,
      required: false,
      group: 'local',
    });
  }
  // The catalog and the workflow folder name the same workflows (ADR 0062).
  const catalog = modelCatalog(await loadModelsConfig(root).catch(() => ({ catalog: [] })));
  const named = new Set(
    catalog.models.filter((model) => model.provider === 'comfyui').flatMap((model) => Object.values(model.operations).map((entry) => entry!.model)),
  );
  const present = new Set(reports.map((report) => report.name.replace(/\.json$/, '')));
  const missing = [...named].filter((name) => !present.has(name)).sort();
  const unlisted = [...present].filter((name) => !named.has(name)).sort();
  if (reports.length > 0 && missing.length > 0) {
    checks.push({
      id: 'comfyui-catalog-missing',
      name: 'ComfyUI workflows of the catalog',
      ok: false,
      detail: `config/models.yaml names workflows that are not in ${dir}: ${missing.join(', ')} (run update, or export them there)`,
      required: false,
      group: 'local',
    });
  }
  if (unlisted.length > 0) {
    checks.push({
      id: 'comfyui-catalog-unlisted',
      name: 'ComfyUI workflows outside the catalog',
      ok: false,
      detail: `${unlisted.join(', ')}: no model in config/models.yaml runs them; add a catalog entry to use one (comfyui/README.md)`,
      required: false,
      group: 'local',
    });
  }
  for (const report of reports) {
    checks.push({
      id: `comfyui-workflow-${report.name}`,
      name: `ComfyUI workflow ${report.name}`,
      ok: report.ok,
      detail: report.error ?? [report.operations?.join('/'), ...report.warnings].join('; '),
      required: false,
      group: 'local',
    });
  }
  return checks;
}

/**
 * Optional publish credentials: the OAuth client and the refresh token from
 * `publish-auth`. Read from the environment only; doctor makes no call.
 */
export function publishChecks(env: NodeJS.ProcessEnv = process.env): DoctorCheck[] {
  const youtube = resolveYouTubeCredentials(env);
  const tiktok = resolveTikTokCredentials(env);
  const detail = (client: boolean, token: boolean, platform: string) =>
    !client
      ? 'not set (only needed for publish; see docs/publishing.md)'
      : token
        ? 'client and refresh token set (from environment or .env)'
        : `client set; run "npm run cli -- publish-auth ${platform}" for the refresh token`;
  const youtubeClient = Boolean(youtube.clientId && youtube.clientSecret);
  const tiktokClient = Boolean(tiktok.clientKey && tiktok.clientSecret);
  return [
    {
      id: 'youtube-publish',
      name: 'YouTube publishing',
      ok: youtubeClient && Boolean(youtube.refreshToken),
      detail: detail(youtubeClient, Boolean(youtube.refreshToken), 'youtube'),
      required: false,
      group: 'credentials',
    },
    {
      id: 'tiktok-publish',
      name: 'TikTok publishing',
      ok: tiktokClient && Boolean(tiktok.refreshToken),
      detail: detail(tiktokClient, Boolean(tiktok.refreshToken), 'tiktok'),
      required: false,
      group: 'credentials',
    },
    ...autopilotChecks(env),
  ];
}

/** The release autopilot's social platforms: optional; a missing one stays manual on the board. */
export function autopilotChecks(env: NodeJS.ProcessEnv = process.env, now = new Date()): DoctorCheck[] {
  const x = resolveXCredentials(env);
  const linkedin = resolveLinkedInCredentials(env);
  const instagram = resolveInstagramCredentials(env);
  const optional = '(only needed for the release autopilot; see docs/publishing.md)';
  const linkedinDays = linkedinTokenDaysLeft(linkedin, now);
  const instagramDays = instagramTokenDaysLeft(instagram, now);
  const days = (left: number | undefined, platform: string) =>
    left === undefined ? '' : left < 0 ? `; the token expired, run "npm run cli -- publish-auth ${platform}"` : left < 10 ? `; the token expires in ${Math.floor(left)} days, run "npm run cli -- publish-auth ${platform}"` : '';
  return [
    {
      id: 'x-autopilot',
      name: 'X posting',
      ok: Boolean(x.clientId && x.clientSecret && x.refreshToken),
      detail: !x.clientId ? `not set ${optional}` : x.refreshToken ? 'client and refresh token set; posts are billed per call (pay-per-use)' : 'client set; run "npm run cli -- publish-auth x"',
      required: false,
      group: 'credentials',
    },
    {
      id: 'linkedin-autopilot',
      name: 'LinkedIn posting',
      ok: Boolean(linkedin.accessToken) && (linkedinDays === undefined || linkedinDays >= 10),
      detail: !linkedin.clientId && !linkedin.accessToken ? `not set ${optional}` : linkedin.accessToken ? `token set${days(linkedinDays, 'linkedin')}` : 'client set; run "npm run cli -- publish-auth linkedin"',
      required: false,
      group: 'credentials',
    },
    {
      id: 'instagram-autopilot',
      name: 'Instagram posting',
      ok: Boolean(instagram.accessToken && env.FAL_KEY) && (instagramDays === undefined || instagramDays >= 0),
      detail: !instagram.accessToken
        ? `not set ${optional}`
        : !env.FAL_KEY
          ? 'token set; FAL_KEY is also needed (Instagram fetches each file from a public URL in your fal.ai storage)'
          : `token set; refreshed by the autopilot${days(instagramDays, 'instagram')}`,
      required: false,
      group: 'credentials',
    },
  ];
}

/**
 * The vast.ai key (ADR 0059): checked only in a workspace where a project or series runs clips or lip-sync on
 * `vast`; any other workspace gets no row.
 */
export async function vastChecks(root: string, env: NodeJS.ProcessEnv = process.env): Promise<DoctorCheck[]> {
  const projects = await vastProjects(root);
  if (projects.length === 0) return [];
  const names = projects.map((dir) => relative(root, dir)).join(', ');
  const key = Boolean(env.VAST_API_KEY?.trim());
  return [
    {
      id: 'vast-key',
      name: 'VAST_API_KEY',
      ok: key,
      detail: key
        ? `set (from environment or .env); used by ${names}`
        : `not set: ${names} ${projects.length === 1 ? 'runs' : 'run'} on vast; add VAST_API_KEY to .env (see docs/providers.md)`,
      required: false,
      group: 'credentials',
    },
  ];
}

/** Series canons belong in projects/ (ADR 0035); a workspace from before still has them in series/. */
function layoutCheck(root: string): DoctorCheck {
  const legacy = legacySeries(root);
  return {
    id: 'layout',
    name: 'Workspace layout',
    ok: legacy.length === 0,
    detail: legacy.length ? `series/${legacy.join(', series/')}: ${LEGACY_LAYOUT_HINT}` : 'every project and series in projects/',
    required: false,
    group: 'workspace',
  };
}

/** The release schedule's time zone: a warning when releases would be planned in UTC only by default (G-167). */
async function scheduleZoneCheck(root: string): Promise<DoctorCheck> {
  let schedule;
  try {
    schedule = await loadReleaseSchedule(root);
  } catch (error) {
    return {
      id: 'release-zone',
      name: 'Release time zone',
      ok: false,
      detail: `config/release-schedule.yaml: ${error instanceof Error ? error.message : String(error)}`,
      required: false,
      group: 'workspace',
    };
  }
  const warning = scheduleZoneWarning(schedule);
  return {
    id: 'release-zone',
    name: 'Release time zone',
    ok: !warning,
    detail: warning ?? (schedule.timezone ? `${schedule.timezone} (config/release-schedule.yaml)` : `${Intl.DateTimeFormat().resolvedOptions().timeZone} (this computer)`),
    required: false,
    group: 'workspace',
  };
}

/**
 * Settings of the removed tela provider (ST-207) still in the environment: they do nothing, so doctor names them for
 * deletion. No check when there are none.
 */
export function removedSettingsChecks(env: NodeJS.ProcessEnv = process.env): DoctorCheck[] {
  const names = Object.keys(env).filter((name) => name.startsWith('TELA_') && env[name]?.trim());
  if (names.length === 0) return [];
  return [
    {
      id: 'removed-settings',
      name: 'Removed provider settings',
      ok: false,
      detail: `${names.sort().join(', ')} in .env belong to the removed tela provider and do nothing; delete them (${removedProviderMessage('tela')})`,
      required: false,
      group: 'workspace',
    },
  ];
}

export async function runDoctor(root: string, options: DoctorOptions = {}): Promise<DoctorResult> {
  loadWorkspaceEnv(root);
  const higgsfield = resolveHiggsfieldCredentials();
  const topview = resolveTopviewApiKey();
  const topviewAvatar = resolveTopviewAvatarCredentials();

  const checks: DoctorCheck[] = [
    {
      id: 'workspace',
      name: 'coreslopper workspace',
      ok: isWorkspace(root),
      detail: isWorkspace(root) ? root : 'not a workspace (run "npx coreslopper init")',
      required: true,
      group: 'workspace',
    },
    layoutCheck(root),
    ...removedSettingsChecks(),
    await scheduleZoneCheck(root),
    fileCheck(root, 'templates', 'Project template', 'templates/project/README.md'),
    fileCheck(root, 'config', 'Defaults', 'config/defaults.yaml'),
    fileCheck(root, 'models', 'Model roles and pricing', 'config/models.yaml'),
    fileCheck(root, 'remotion', 'Remotion entry', 'packages/remotion/src/index.ts'),
    fileCheck(root, 'skills', 'Claude Code skills', '.claude/skills/video-brief/SKILL.md'),
    fileCheck(root, 'audio-analysis', 'Audio analysis scripts', 'scripts/audio-analysis/analyze.py'),
    fileCheck(root, 'fonts', 'Example fonts', 'brand/example/fonts/SpaceGrotesk.ttf'),
    {
      id: 'fal-key',
      name: 'FAL_KEY',
      ok: Boolean(process.env.FAL_KEY),
      detail: process.env.FAL_KEY ? 'set (from environment or .env)' : 'not set (mock works without it)',
      required: false,
      group: 'credentials',
    },
    {
      id: 'higgsfield-key',
      name: 'HIGGSFIELD_API_KEY',
      ok: Boolean(higgsfield),
      detail: higgsfield ? 'set (from environment or .env)' : 'not set (mock works without it)',
      required: false,
      group: 'credentials',
    },
    {
      id: 'topview-key',
      name: 'TOPVIEW_API_PLATFORM_KEY',
      ok: Boolean(topview),
      detail: topview ? 'set (from environment or .env)' : 'not set (mock works without it)',
      required: false,
      group: 'credentials',
    },
    {
      id: 'topview-avatar',
      name: 'TOPVIEW_UID + TOPVIEW_OPENAPI_KEY',
      ok: Boolean(topviewAvatar),
      detail: topviewAvatar ? 'set (Topview Avatar 4 lip-sync)' : 'not set (only needed for providers.lipsync: topview)',
      required: false,
      group: 'credentials',
    },
    ...(await vastChecks(root)),
    ...publishChecks(),
    ...detectTools(root).map(toolCheck),
    ...(await meridianChecks(root)),
    ...(await comfyUIChecks(root, options.fetchImpl)),
  ];

  const ok = checks.every((check) => check.ok || !check.required);

  if (options.json) {
    console.log(JSON.stringify({ ok, root, checks }, null, 2));
  } else {
    console.log(`Workspace: ${root}`);
    for (const check of checks) {
      const mark = check.ok ? '✔' : check.required ? '✖' : '○';
      console.log(`${mark} ${check.name}: ${check.detail}`);
    }
    if (!ok) {
      console.log('\nSome required checks failed. Fix them and run "coreslopper doctor" again.');
    }
  }

  return { ok, root, checks };
}
