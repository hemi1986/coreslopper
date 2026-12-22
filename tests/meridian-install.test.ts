import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MERIDIAN_PIN,
  hasMeridianOpenGl,
  isCpuDevice,
  isPinnedMeridianVersion,
  meridianDoctorFacts,
  meridianPythonPath,
} from '../packages/core/src/index.ts';
import {
  callMeridian,
  findMeridian,
  installMeridian,
  meridianInstallLines,
  runMeridianInstall,
  type ProcessResult,
  type RunProcess,
} from '../packages/cli/src/meridian.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'meridian-install-'));
  roots.push(root);
  return root;
}

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

interface FakeOptions {
  /** The commit the download is at. */
  commit?: string;
  /** The version the download holds. */
  version?: string;
  /** What the doctor of a given version answers (stdout JSON and exit code); default ok. */
  doctor?: Record<string, { status: number; answer: Record<string, unknown> }>;
  failStep?: 'clone' | 'venv' | 'pip';
  /** Whether nvidia-smi answers; default yes. */
  nvidiaSmi?: boolean;
}

const OK_DOCTOR = { ok: true, version: '0.6.0', gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6.0 NVIDIA 576.80' };

/** Stand-ins for git, uv and Meridian's Python: they write what the real tools would write and record every call. */
function fakeWorld(options: FakeOptions = {}): { run: RunProcess; calls: string[]; doctorEnvs: NodeJS.ProcessEnv[] } {
  const calls: string[] = [];
  const doctorEnvs: NodeJS.ProcessEnv[] = [];
  const run: RunProcess = async (command, args, runOptions = {}): Promise<ProcessResult> => {
    calls.push([command, ...args].join(' '));
    const done = (stdout = ''): ProcessResult => ({ status: 0, stdout, stderr: '' });
    if (command === 'git' && args[0] === 'clone') {
      if (options.failStep === 'clone') return { status: 128, stdout: '', stderr: 'fatal: unable to access the repository' };
      const target = args.at(-1)!;
      put(join(target, 'studio.py'), '# fake');
      put(join(target, 'requirements.txt'), 'numpy==2.0\n');
      put(join(target, 'VERSION'), options.version ?? '0.6.0');
      return done();
    }
    if (command === 'git' && args.includes('rev-parse')) return done(`${options.commit ?? MERIDIAN_PIN.commit}\n`);
    if (command === 'uv' && args[0] === 'venv') {
      if (options.failStep === 'venv') return { status: 2, stdout: '', stderr: 'no Python 3.12' };
      put(join(args.at(-1)!, 'bin', 'python'), '# fake python');
      return done();
    }
    if (command === 'uv' && args[0] === 'pip') {
      if (options.failStep === 'pip') return { status: 1, stdout: '', stderr: 'No matching distribution' };
      return done();
    }
    if (command === 'nvidia-smi') {
      return options.nvidiaSmi === false ? { status: null, stdout: '', stderr: '', error: 'spawn nvidia-smi ENOENT' } : done('GPU 0: NVIDIA GeForce RTX 5070 Ti\n');
    }
    if (command.endsWith(join('.venv', 'bin', 'python')) && args[0]?.endsWith('studio.py')) {
      doctorEnvs.push({ ...runOptions.env });
      const folder = dirname(args[0]);
      const version = readFileSync(join(folder, 'VERSION'), 'utf8');
      const scripted = options.doctor?.[version] ?? { status: 0, answer: { ...OK_DOCTOR, version } };
      return { status: scripted.status, stdout: JSON.stringify(scripted.answer), stderr: '' };
    }
    return { status: 127, stdout: '', stderr: `unexpected ${command}` };
  };
  return { run, calls, doctorEnvs };
}

/** A workspace that already holds an installation of this version in `.tools/meridian/`. */
function installed(root: string, version: string): void {
  const dir = join(root, '.tools', 'meridian');
  put(join(dir, 'studio.py'), '# fake');
  put(join(dir, 'VERSION'), version);
  put(join(dir, ...meridianPythonPath('linux').split('/')), '# fake python');
}

const withTools = { tools: () => ({ git: true, uv: true }), platform: 'linux' as const, env: {} };

describe('Meridian install', () => {
  it('ST-249: Meridian is installed at the pinned version', async () => {
    const root = workspace();
    const world = fakeWorld();
    const result = await installMeridian(root, { ...withTools, run: world.run, log: () => undefined });

    expect(result.kind).toBe('installed');
    expect(readFileSync(join(root, '.tools', 'meridian', 'VERSION'), 'utf8')).toBe('0.6.0');
    expect(existsSync(join(root, '.tools', 'meridian', '.venv', 'bin', 'python'))).toBe(true);
    expect(readdirSync(join(root, '.tools'))).toEqual(['meridian']);
    const staging = join(root, '.tools', 'meridian.installing');
    expect(world.calls).toEqual([
      `git clone --quiet --depth 1 --branch ${MERIDIAN_PIN.tag} https://github.com/hemi1986/meridian ${staging}`,
      `git -C ${staging} rev-parse HEAD`,
      `uv venv --python 3.12 ${join(staging, '.venv')}`,
      `uv pip install --python ${join(staging, '.venv', 'bin', 'python')} -r ${join(staging, 'requirements.txt')}`,
      `${join(staging, '.venv', 'bin', 'python')} ${join(staging, 'studio.py')} doctor --json`,
    ]);
    expect(meridianInstallLines(result, root)).toEqual([
      '✔ Meridian v0.6.0 installed in .tools/meridian – device NVIDIA GeForce RTX 5070 Ti, OpenGL 4.6.0 NVIDIA 576.80',
    ]);
  });

  it('ST-249: The pinned version that is already installed changes nothing', async () => {
    const root = workspace();
    installed(root, '0.6.0');
    const world = fakeWorld();
    const lines: string[] = [];
    const result = await runMeridianInstall(root, { ...withTools, run: world.run, log: (line) => lines.push(line) });

    expect(result.kind).toBe('current');
    expect(world.calls.some((call) => call.startsWith('git ') || call.startsWith('uv '))).toBe(false);
    expect(lines.join('\n')).toContain('Meridian v0.6.0 is installed');
    expect(readdirSync(join(root, '.tools'))).toEqual(['meridian']);
  });

  it('ST-249: An own checkout is left alone', async () => {
    const root = workspace();
    const own = join(root, 'my-meridian');
    put(join(own, 'studio.py'), '# own');
    writeFileSync(join(root, '.env'), `FAL_KEY=x\nMERIDIAN_DIR=${own}\n`);
    const world = fakeWorld();
    const lines: string[] = [];
    const result = await runMeridianInstall(root, { ...withTools, run: world.run, log: (line) => lines.push(line) });

    expect(result).toEqual({ kind: 'own', folder: own });
    expect(world.calls).toEqual([]);
    expect(existsSync(join(root, '.tools'))).toBe(false);
    expect(lines.join('\n')).toContain('the checkout of MERIDIAN_DIR is used as it is');
    expect(findMeridian(root, { env: {}, platform: 'linux' })).toMatchObject({ dir: own, source: 'own', python: join(own, '.venv', 'bin', 'python') });
  });

  it('ST-249: A failed install keeps the earlier installation', async () => {
    const root = workspace();
    installed(root, '0.2.0');
    const world = fakeWorld({
      doctor: {
        '0.2.0': { status: 0, answer: { ...OK_DOCTOR, version: '0.2.0' } },
        '0.6.0': { status: 2, answer: { ok: false, error: 'RuntimeError', message: 'OpenGL 4.3 is not available' } },
      },
    });

    await expect(runMeridianInstall(root, { ...withTools, run: world.run, log: () => undefined })).rejects.toThrow('OpenGL 4.3 is not available');
    expect(readFileSync(join(root, '.tools', 'meridian', 'VERSION'), 'utf8')).toBe('0.2.0');
    expect(readdirSync(join(root, '.tools'))).toEqual(['meridian']);
  });
});

describe('Meridian on the GPU', () => {
  const wsl = { ...withTools, env: { WSL_DISTRO_NAME: 'Ubuntu' } };

  it('ST-250: Under WSL the install selects the NVIDIA GPU', async () => {
    const root = workspace();
    const world = fakeWorld();
    const result = await installMeridian(root, { ...wsl, run: world.run, log: () => undefined });

    expect(result.kind).toBe('installed');
    expect(readFileSync(join(root, '.env'), 'utf8')).toContain('MERIDIAN_GPU_ADAPTER=NVIDIA\n');
    expect(world.doctorEnvs).toHaveLength(1);
    expect(world.doctorEnvs[0]).toMatchObject({ GALLIUM_DRIVER: 'd3d12', MESA_D3D12_DEFAULT_ADAPTER_NAME: 'NVIDIA' });
    expect(result).toMatchObject({ adapter: 'NVIDIA' });
  });

  it('ST-250: A driver the environment sets is kept', async () => {
    const root = workspace();
    const world = fakeWorld();
    await installMeridian(root, { ...wsl, env: { ...wsl.env, GALLIUM_DRIVER: 'zink' }, run: world.run, log: () => undefined });

    expect(world.doctorEnvs[0]).toMatchObject({ GALLIUM_DRIVER: 'zink', MESA_D3D12_DEFAULT_ADAPTER_NAME: 'NVIDIA' });
  });

  it('ST-250: Outside WSL no driver variable is set', async () => {
    const root = workspace();
    const world = fakeWorld();
    await installMeridian(root, { ...withTools, run: world.run, log: () => undefined });

    expect(world.doctorEnvs).toHaveLength(1);
    expect(world.doctorEnvs[0]).not.toHaveProperty('GALLIUM_DRIVER');
    expect(world.doctorEnvs[0]).not.toHaveProperty('MESA_D3D12_DEFAULT_ADAPTER_NAME');
    expect(world.calls.some((call) => call.startsWith('nvidia-smi'))).toBe(false);
    expect(existsSync(join(root, '.env'))).toBe(false);
  });

  it('ST-250: The CPU as the device is named', async () => {
    const root = workspace();
    const cpu = { status: 0, answer: { ok: true, version: '0.6.0', gpu: 'llvmpipe (LLVM 20.1.2, 256 bits)', opengl: '4.5 (Core Profile) Mesa 25.2.8' } };
    const lines: string[] = [];
    const result = await runMeridianInstall(root, { ...withTools, run: fakeWorld({ doctor: { '0.6.0': cpu } }).run, log: (line) => lines.push(line) });

    expect(result.kind).toBe('installed');
    expect(lines).toContain(
      "Meridian renders on the CPU (llvmpipe (LLVM 20.1.2, 256 bits)): a world render will take hours. Under WSL set MERIDIAN_GPU_ADAPTER in .env to a part of your GPU's name.",
    );
  });

  it('keeps an adapter the workspace names, and a MESA variable the environment sets', async () => {
    const root = workspace();
    writeFileSync(join(root, '.env'), 'FAL_KEY=x\nMERIDIAN_GPU_ADAPTER=RTX 4090\n');
    const world = fakeWorld();
    await installMeridian(root, { ...wsl, run: world.run, log: () => undefined });
    expect(world.doctorEnvs[0]).toMatchObject({ GALLIUM_DRIVER: 'd3d12', MESA_D3D12_DEFAULT_ADAPTER_NAME: 'RTX 4090' });
    expect(world.calls.some((call) => call.startsWith('nvidia-smi'))).toBe(false);
    expect(readFileSync(join(root, '.env'), 'utf8')).toBe('FAL_KEY=x\nMERIDIAN_GPU_ADAPTER=RTX 4090\n');

    const other = workspace();
    const second = fakeWorld();
    await installMeridian(other, { ...wsl, env: { ...wsl.env, MESA_D3D12_DEFAULT_ADAPTER_NAME: 'AMD' }, run: second.run, log: () => undefined });
    expect(second.doctorEnvs[0]).toMatchObject({ MESA_D3D12_DEFAULT_ADAPTER_NAME: 'AMD' });
  });

  it('writes no adapter when nvidia-smi does not answer, and still sets the driver', async () => {
    const root = workspace();
    const world = fakeWorld({ nvidiaSmi: false });
    const result = await installMeridian(root, { ...wsl, run: world.run, log: () => undefined });

    expect(existsSync(join(root, '.env'))).toBe(false);
    expect(world.doctorEnvs[0]).toMatchObject({ GALLIUM_DRIVER: 'd3d12' });
    expect(world.doctorEnvs[0]).not.toHaveProperty('MESA_D3D12_DEFAULT_ADAPTER_NAME');
    expect(result).not.toHaveProperty('adapter', 'NVIDIA');
  });

  it('runs every Meridian call with the GPU variables of the workspace', async () => {
    const root = workspace();
    installed(root, '0.6.0');
    writeFileSync(join(root, '.env'), 'MERIDIAN_GPU_ADAPTER=NVIDIA\n');
    const seen: NodeJS.ProcessEnv[] = [];
    const run: RunProcess = async (_command, _args, options) => {
      seen.push({ ...options?.env });
      return { status: 0, stdout: '{"ok":true}', stderr: '' };
    };
    await callMeridian(findMeridian(root, { env: {}, platform: 'linux' }), ['doctor'], { run, env: { WSL_DISTRO_NAME: 'Ubuntu' } });
    expect(seen[0]).toMatchObject({ WSL_DISTRO_NAME: 'Ubuntu', GALLIUM_DRIVER: 'd3d12', MESA_D3D12_DEFAULT_ADAPTER_NAME: 'NVIDIA' });
  });
});

describe('Meridian install refusals', () => {
  it('names the missing tool and changes nothing', async () => {
    const root = workspace();
    const world = fakeWorld();
    for (const [tools, text] of [
      [{ git: true, uv: false }, 'meridian install needs uv – run init --install-tools'],
      [{ git: false, uv: true }, 'meridian install needs git – install git yourself'],
      [{ git: false, uv: false }, 'meridian install needs git and uv – install git yourself and run init --install-tools for uv'],
    ] as const) {
      expect(await installMeridian(root, { ...withTools, tools: () => tools, run: world.run })).toEqual({ kind: 'refused', reason: text });
    }
    expect(world.calls).toEqual([]);
    expect(existsSync(join(root, '.tools'))).toBe(false);
  });

  it('refuses on macOS', async () => {
    const world = fakeWorld();
    expect(await installMeridian(workspace(), { ...withTools, platform: 'darwin', run: world.run })).toEqual({
      kind: 'refused',
      reason: 'Meridian needs OpenGL 4.3, which macOS does not have',
    });
    expect(world.calls).toEqual([]);
  });

  it('refuses a download at another commit with both ids and keeps the earlier installation', async () => {
    const root = workspace();
    installed(root, '0.2.0');
    const other = 'f'.repeat(40);
    const result = await installMeridian(root, { ...withTools, run: fakeWorld({ commit: other }).run, log: () => undefined });

    expect(result.kind).toBe('refused');
    if (result.kind === 'refused') {
      expect(result.reason).toContain(other);
      expect(result.reason).toContain(MERIDIAN_PIN.commit);
    }
    expect(readFileSync(join(root, '.tools', 'meridian', 'VERSION'), 'utf8')).toBe('0.2.0');
    expect(readdirSync(join(root, '.tools'))).toEqual(['meridian']);
  });

  it.each(['clone', 'venv', 'pip'] as const)('leaves nothing behind when the %s step fails', async (failStep) => {
    const root = workspace();
    const result = await installMeridian(root, { ...withTools, run: fakeWorld({ failStep }).run, log: () => undefined });

    expect(result.kind).toBe('refused');
    expect(readdirSync(join(root, '.tools'))).toEqual([]);
  });

  it('replaces an earlier version by the pinned one that answered ok', async () => {
    const root = workspace();
    installed(root, '0.2.0');
    const result = await installMeridian(root, { ...withTools, run: fakeWorld().run, log: () => undefined });

    expect(result.kind).toBe('installed');
    expect(readFileSync(join(root, '.tools', 'meridian', 'VERSION'), 'utf8')).toBe('0.6.0');
    expect(readdirSync(join(root, '.tools'))).toEqual(['meridian']);
  });

  it('says so when Meridian renders on the CPU', async () => {
    const root = workspace();
    const cpu = { status: 0, answer: { ok: true, version: '0.6.0', gpu: 'llvmpipe (LLVM 20.1.2, 256 bits)', opengl: '4.5 (Core Profile) Mesa 25.2.8' } };
    const result = await installMeridian(root, { ...withTools, run: fakeWorld({ doctor: { '0.6.0': cpu } }).run, log: () => undefined });

    expect(result).toMatchObject({ kind: 'installed', cpu: true });
    expect(meridianInstallLines(result, root)[0]).toContain('the CPU');
  });
});

describe('Meridian calls', () => {
  it('reads the one JSON object and the exit code, without a shell', async () => {
    const root = workspace();
    installed(root, '0.6.0');
    const seen: Array<{ command: string; args: string[]; cwd?: string }> = [];
    const run: RunProcess = async (command, args, options) => {
      seen.push({ command, args, cwd: options?.cwd });
      return { status: 3, stdout: '{"ok":false,"blocked":["x"]}', stderr: 'progress' };
    };
    const answer = await callMeridian(findMeridian(root, { env: {}, platform: 'linux' }), ['check', 'a b.yaml'], { run });

    expect(answer).toMatchObject({ exit: 3, ok: false, data: { ok: false, blocked: ['x'] } });
    expect(seen[0]).toEqual({
      command: join(root, '.tools', 'meridian', '.venv', 'bin', 'python'),
      args: [join(root, '.tools', 'meridian', 'studio.py'), 'check', 'a b.yaml', '--json'],
      cwd: join(root, '.tools', 'meridian'),
    });
  });

  it('reports an answer that is no JSON, and a Meridian that did not start', async () => {
    const target = findMeridian(workspace(), { env: {}, platform: 'linux' });
    const noJson = await callMeridian(target, ['doctor'], { run: async () => ({ status: 1, stdout: 'Traceback', stderr: 'boom\nImportError' }) });
    expect(noJson.ok).toBe(false);
    expect(noJson.message).toContain('no JSON');
    expect(noJson.message).toContain('ImportError');
    const missing = await callMeridian(target, ['doctor'], { run: async () => ({ status: null, stdout: '', stderr: '', error: 'spawn ENOENT' }) });
    expect(missing).toMatchObject({ ok: false, exit: null });
  });

  it('prefers the process environment over .env for MERIDIAN_DIR', () => {
    const root = workspace();
    writeFileSync(join(root, '.env'), 'MERIDIAN_DIR="/from/dotenv"\n');
    expect(findMeridian(root, { env: {}, platform: 'linux' }).dir).toBe('/from/dotenv');
    expect(findMeridian(root, { env: { MERIDIAN_DIR: '/from/env' }, platform: 'linux' }).dir).toBe('/from/env');
    expect(findMeridian(root, { env: {}, platform: 'win32' }).python).toBe(join('/from/dotenv', '.venv', 'Scripts', 'python.exe'));
  });
});

describe('Meridian rules', () => {
  it('knows the pinned version, the CPU devices and OpenGL 4.3', () => {
    expect(isPinnedMeridianVersion('0.6.0')).toBe(true);
    expect(isPinnedMeridianVersion('v0.6.0')).toBe(true);
    expect(isPinnedMeridianVersion('0.2.0')).toBe(false);
    expect(isPinnedMeridianVersion(undefined)).toBe(false);
    expect(isCpuDevice('llvmpipe (LLVM 20.1.2, 256 bits)')).toBe(true);
    expect(isCpuDevice('softpipe')).toBe(true);
    expect(isCpuDevice('D3D12 (NVIDIA GeForce RTX 5070 Ti)')).toBe(false);
    expect(hasMeridianOpenGl('4.3.0 NVIDIA')).toBe(true);
    expect(hasMeridianOpenGl('4.6 (Core Profile) Mesa')).toBe(true);
    expect(hasMeridianOpenGl('4.2 Mesa')).toBe(false);
    expect(hasMeridianOpenGl('3.3')).toBe(false);
    expect(hasMeridianOpenGl(undefined)).toBe(false);
  });

  it('treats an ok doctor with OpenGL below 4.3 as not ready', () => {
    expect(meridianDoctorFacts({ ok: true, version: '0.6.0', gpu: 'x', opengl: '4.2 Mesa' })).toMatchObject({ ok: false });
    expect(meridianDoctorFacts({ ok: true, version: '0.6.0', gpu: 'x' })).toMatchObject({ ok: false });
    expect(meridianDoctorFacts({ ok: true, version: '0.6.0', gpu: 'x', opengl: 'unknown' })).toMatchObject({ ok: false });
    expect(meridianDoctorFacts({ ok: false, message: 'boom' })).toMatchObject({ ok: false, reason: 'boom' });
    expect(meridianDoctorFacts({})).toMatchObject({ ok: false });
  });
});
