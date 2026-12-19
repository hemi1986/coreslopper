// ST-251: `meridian status` and doctor's Meridian rows, both from meridianStatus, tested with a stand-in for Meridian.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MERIDIAN_PIN, meridianPythonPath } from '../packages/core/src/index.ts';
import { meridianChecks } from '../packages/cli/src/doctor.ts';
import {
  MERIDIAN_STATUS_TIMEOUT_MS,
  meridianStatus,
  meridianStatusLines,
  runMeridianStatus,
  type ProcessResult,
  type RunProcess,
} from '../packages/cli/src/meridian.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'meridian-status-'));
  roots.push(root);
  return root;
}

function put(path: string, text = '# fake'): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** An installation (studio.py and its Python) in `dir`. */
function install(dir: string): void {
  put(join(dir, 'studio.py'));
  put(join(dir, ...meridianPythonPath('linux').split('/')));
}

const GOOD = { ok: true, version: '0.3.0', gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6.0 NVIDIA 576.80' };

/** Meridian's doctor as a stand-in: answers with `result` and records every call. */
function stand(result: ProcessResult | Record<string, unknown>): { run: RunProcess; calls: { args: string[]; timeoutMs?: number }[] } {
  const calls: { args: string[]; timeoutMs?: number }[] = [];
  const answer: ProcessResult = 'stderr' in result ? (result as ProcessResult) : { status: 0, stdout: JSON.stringify(result), stderr: '' };
  return {
    calls,
    run: async (_command, args, options) => {
      calls.push({ args, timeoutMs: options?.timeoutMs });
      return answer;
    },
  };
}

const linux = { platform: 'linux' as const, env: {} };

describe('Meridian status', () => {
  it('ST-251: not installed names the command and starts no process', async () => {
    const root = workspace();
    const meridian = stand(GOOD);
    const status = await meridianStatus(root, { ...linux, run: meridian.run });
    expect(status).toMatchObject({ installed: false, ready: false, source: 'workspace', rendersOnCpu: false, pinnedVersion: '0.3.0' });
    expect(meridian.calls).toEqual([]);
    expect(meridianStatusLines(status).join('\n')).toContain('meridian install');
    const checks = await meridianChecks(root, { ...linux, run: meridian.run });
    expect(checks).toEqual([
      expect.objectContaining({ id: 'meridian', ok: false, required: false, group: 'tool', detail: 'not installed (optional: 3D set worlds – meridian install)' }),
    ]);
  });

  it('ST-251: a ready installation names version, source, device and OpenGL, and passes the 60 s limit', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand(GOOD);
    const lines: string[] = [];
    const status = await runMeridianStatus(root, { ...linux, run: meridian.run, log: (line) => lines.push(line) });
    expect(status).toMatchObject({ installed: true, version: '0.3.0', device: GOOD.gpu, openglVersion: GOOD.opengl, rendersOnCpu: false, ready: true });
    expect(meridian.calls[0]!.args.slice(-2)).toEqual(['doctor', '--json']);
    expect(meridian.calls[0]!.timeoutMs).toBe(MERIDIAN_STATUS_TIMEOUT_MS);
    expect(MERIDIAN_STATUS_TIMEOUT_MS).toBe(60_000);
    const text = lines.join('\n');
    expect(text).toContain('Meridian 0.3.0 (pinned 0.3.0)');
    expect(text).toContain('.tools/meridian');
    expect(text).toContain(GOOD.gpu);
    expect(text).toContain('Ready');
    const checks = await meridianChecks(root, { ...linux, run: meridian.run });
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ ok: true, required: false, group: 'tool' });
  });

  it('ST-251: --json gives the fields and the installation folder', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const lines: string[] = [];
    await runMeridianStatus(root, { ...linux, run: stand(GOOD).run, json: true, log: (line) => lines.push(line) });
    expect(JSON.parse(lines.join('\n'))).toEqual({
      pinnedVersion: '0.3.0',
      source: 'workspace',
      dir: join(root, '.tools', 'meridian'),
      installed: true,
      version: '0.3.0',
      device: GOOD.gpu,
      openglVersion: GOOD.opengl,
      rendersOnCpu: false,
      ready: true,
    });
  });

  it('ST-251: another version than the pinned one is named, with meridian install', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand({ ...GOOD, version: '0.2.0' });
    const status = await meridianStatus(root, { ...linux, run: meridian.run });
    expect(status).toMatchObject({ version: '0.2.0', ready: true });
    expect(meridianStatusLines(status).join('\n')).toContain('run meridian install');
    const [row] = await meridianChecks(root, { ...linux, run: meridian.run });
    expect(row).toMatchObject({ ok: false, required: false, group: 'tool' });
    expect(row!.detail).toContain('0.2.0');
    expect(row!.detail).toContain(`pinned ${MERIDIAN_PIN.tag.replace(/^v/, '')} – run meridian install`);
  });

  it('ST-251: an own checkout is named and its version is not compared', async () => {
    const root = workspace();
    const own = join(root, 'my-meridian');
    install(own);
    const env = { MERIDIAN_DIR: own };
    const meridian = stand({ ...GOOD, version: '0.9.9' });
    const status = await meridianStatus(root, { platform: 'linux', env, run: meridian.run });
    expect(status).toMatchObject({ source: 'own', dir: own, version: '0.9.9', ready: true });
    expect(meridianStatusLines(status).join('\n')).not.toContain('run meridian install');
    const checks = await meridianChecks(root, { platform: 'linux', env, run: meridian.run });
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ ok: true, required: false });
    expect(checks[0]!.detail).toContain(own);
    expect(checks[0]!.detail).toContain('not compared');
  });

  it('ST-251: the CPU as the device is ready, says it renders on the CPU, and warns in doctor', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand({ ...GOOD, gpu: 'llvmpipe (LLVM 19.1.1, 256 bits)', opengl: '4.5 (Core Profile) Mesa 25.2.8' });
    const status = await meridianStatus(root, { ...linux, run: meridian.run });
    expect(status).toMatchObject({ rendersOnCpu: true, ready: true });
    expect(meridianStatusLines(status).join('\n')).toContain('renders on the CPU');
    const checks = await meridianChecks(root, { ...linux, run: meridian.run });
    expect(checks.map((check) => [check.id, check.ok, check.required, check.group])).toEqual([
      ['meridian', true, false, 'tool'],
      ['meridian-device', false, false, 'tool'],
    ]);
    expect(checks[1]!.detail).toContain('renders on the CPU');
  });

  it('ST-251: a doctor that is not ok gives its reason; no answer in time is "did not answer"', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const old = await meridianStatus(root, { ...linux, run: stand({ ...GOOD, opengl: '3.3 Mesa' }).run });
    expect(old).toMatchObject({ installed: true, ready: false });
    expect(old.reason).toContain('OpenGL 4.3 is not available');
    expect(meridianStatusLines(old).join('\n')).toContain('Not ready: OpenGL 4.3');

    const killed = await meridianStatus(root, { ...linux, run: stand({ status: null, stdout: '', stderr: '' }).run });
    expect(killed).toMatchObject({ installed: true, ready: false, reason: 'Meridian did not answer' });
    const [row] = await meridianChecks(root, { ...linux, run: stand({ status: null, stdout: '', stderr: '' }).run });
    expect(row).toMatchObject({ ok: false, required: false });
    expect(row!.detail).toContain('Meridian did not answer');

    const broken = await meridianStatus(root, { ...linux, run: stand({ status: 1, stdout: '', stderr: 'Traceback\nImportError: moderngl' }).run });
    expect(broken.ready).toBe(false);
    expect(broken.reason).toContain('ImportError');
  });
});
