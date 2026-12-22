/**
 * Meridian, the optional local 3D studio (ADR 0075, feature `meridian`): the pin of the version a workspace installs
 * and the rules that read Meridian's `doctor --json` answer. The calls themselves live in `packages/cli/src/meridian.ts`.
 */

/** Where Meridian is cloned from. */
export const MERIDIAN_REPOSITORY = 'https://github.com/hemi1986/meridian';

/** The version this workflow pins: a tag and the commit it stands for. A download of another commit is not installed. */
export const MERIDIAN_PIN = {
  tag: 'v0.6.0',
  commit: '16a5856e965b8f22a51e6b48836a2897eed016e9',
} as const;

/** The workspace's installation, relative to the workspace root. */
export const MERIDIAN_INSTALL_FOLDER = '.tools/meridian';

/** `.env` names the user's own Meridian checkout with this variable; it is then used as it is. */
export const MERIDIAN_DIR_VARIABLE = 'MERIDIAN_DIR';

/** `.env` names the part of the GPU's name Meridian renders on under WSL; it becomes `MESA_D3D12_DEFAULT_ADAPTER_NAME`. */
export const MERIDIAN_GPU_ADAPTER_VARIABLE = 'MERIDIAN_GPU_ADAPTER';

/** The adapter `meridian install` selects under WSL when `.env` names none and nvidia-smi answers. */
export const MERIDIAN_DEFAULT_GPU_ADAPTER = 'NVIDIA';

/** Whether this process runs under WSL: the distribution's name is set. */
export function isWsl(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.WSL_DISTRO_NAME?.trim());
}

/**
 * The variables a Meridian call needs under WSL (docs/research/meridian-spike/README.md): without
 * `GALLIUM_DRIVER=d3d12` Mesa renders on the CPU, without `MESA_D3D12_DEFAULT_ADAPTER_NAME` on the first adapter, which
 * may be an integrated GPU. A variable the environment sets is kept, so only the missing ones are returned; outside WSL
 * none is.
 */
export function meridianGpuEnvironment(env: NodeJS.ProcessEnv, adapter: string | undefined): Record<string, string> {
  if (!isWsl(env)) return {};
  const added: Record<string, string> = {};
  if (!env.GALLIUM_DRIVER?.trim()) added.GALLIUM_DRIVER = 'd3d12';
  const name = adapter?.trim();
  if (name && !env.MESA_D3D12_DEFAULT_ADAPTER_NAME?.trim()) added.MESA_D3D12_DEFAULT_ADAPTER_NAME = name;
  return added;
}

/** What the install tells when Meridian's device is the CPU. */
export function meridianCpuAdvice(device: string | undefined): string {
  return `Meridian renders on the CPU (${device ?? 'unknown device'}): a world render will take hours. Under WSL set ${MERIDIAN_GPU_ADAPTER_VARIABLE} in .env to a part of your GPU's name.`;
}

/** The lowest OpenGL version Meridian renders with (compute shaders). */
export const MERIDIAN_MIN_OPENGL = { major: 4, minor: 3 } as const;

/** The Python of an installation's own environment: `bin/python`, on Windows `Scripts/python.exe`. */
export function meridianPythonPath(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
}

/** `0.6.0` for `v0.6.0` and `0.6.0`: tags and Meridian's own version differ by the leading v. */
export function meridianVersionNumber(version: string): string {
  return version.trim().replace(/^v/i, '');
}

/** Whether a version Meridian reports is the pinned one. */
export function isPinnedMeridianVersion(version: string | undefined): boolean {
  return version !== undefined && meridianVersionNumber(version) === meridianVersionNumber(MERIDIAN_PIN.tag);
}

/** The OpenGL version of a `GL_VERSION` string such as `4.5 (Core Profile) Mesa 25.2.8`. */
export function parseOpenGlVersion(text: string | undefined): { major: number; minor: number } | undefined {
  const match = text?.match(/(\d+)\.(\d+)/);
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : undefined;
}

/** Whether an OpenGL version string is 4.3 or newer; an unreadable one is not. */
export function hasMeridianOpenGl(text: string | undefined): boolean {
  const version = parseOpenGlVersion(text);
  if (!version) return false;
  return (
    version.major > MERIDIAN_MIN_OPENGL.major ||
    (version.major === MERIDIAN_MIN_OPENGL.major && version.minor >= MERIDIAN_MIN_OPENGL.minor)
  );
}

/** A device named llvmpipe or softpipe is Mesa's software renderer, the CPU: ready, but slow. */
export function isCpuDevice(device: string | undefined): boolean {
  return device !== undefined && /\b(llvmpipe|softpipe)\b/i.test(device);
}

export interface MeridianDoctorFacts {
  /** Meridian's doctor answered ok. */
  ok: boolean;
  version?: string;
  /** `gpu` of the answer: the device GL_RENDERER names. */
  device?: string;
  /** `opengl` of the answer: GL_VERSION. */
  opengl?: string;
  /** Why it did not answer ok. */
  reason?: string;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * What Meridian's `doctor --json` says (docs/research/meridian-studio.md F1, F3): `ok`, `version`, `gpu`, `opengl`;
 * an error has `message`. An answer that is ok but names no OpenGL version, or one older than 4.3, is not ready.
 */
export function meridianDoctorFacts(answer: Record<string, unknown>): MeridianDoctorFacts {
  const version = text(answer.version);
  const device = text(answer.gpu);
  const opengl = text(answer.opengl);
  if (answer.ok !== true) {
    return { ok: false, version, device, opengl, reason: text(answer.message) ?? text(answer.error) ?? "Meridian's doctor did not answer ok" };
  }
  if (!hasMeridianOpenGl(opengl)) {
    const found = opengl ? `Meridian found ${opengl}` : 'Meridian named no OpenGL version';
    return { ok: false, version, device, opengl, reason: `OpenGL 4.3 is not available (${found})` };
  }
  return { ok: true, version, device, opengl };
}
