// Submit one ST-220 workflow to a ComfyUI server (local or vast), wait for it,
// download the clip and record the wall time and VRAM polled from /system_stats.
//
// Usage: node run-clip.mjs --url URL [--token TOKEN] --workflow FILE --out FILE
//        [--prefix PREFIX] [--patch PATCH_FILE] [--report REPORT.json] [--timeout SECONDS]

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error(`unexpected argument ${key}`);
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`missing value for ${key}`);
    args[key.slice(2)] = value;
    i += 1;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const baseUrl = (args.url ?? 'http://127.0.0.1:8188').replace(/\/$/, '');
const token = args.token;
const workflowPath = resolve(args.workflow ?? join(here, 'workflows', 'depth.json'));
const outPath = resolve(args.out ?? join(here, 'renders', 'clip.mp4'));
const reportPath = args.report ? resolve(args.report) : `${outPath}.report.json`;
const timeoutSeconds = Number(args.timeout ?? 3600);

function headers(extra = {}) {
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

async function jsonFetch(path, init = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: headers({ ...(init.headers ?? {}) }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${body.slice(0, 500)}`);
  return body ? JSON.parse(body) : undefined;
}

const workflow = JSON.parse(readFileSync(workflowPath, 'utf8'));
if (args.patch) workflow['173'].inputs.name = args.patch;
if (args.prefix) workflow['707'].inputs.filename_prefix = args.prefix;
if (args.seed) workflow['129'].inputs.noise_seed = Number(args.seed);
if (args.prompt) workflow['138'].inputs.value = args.prompt;
if (args['workflow-out']) writeFileSync(resolve(args['workflow-out']), `${JSON.stringify(workflow, null, 2)}\n`);

const vram = { samples: [], minFreeBytes: null, maxUsedBytes: null, totalBytes: null };
let monitoring = true;
const monitor = (async () => {
  while (monitoring) {
    try {
      const stats = await jsonFetch('/system_stats');
      const device = stats.devices?.[0];
      if (device) {
        const free = device.vram_free ?? device.torch_vram_free;
        const total = device.vram_total;
        if (typeof free === 'number' && typeof total === 'number') {
          const used = total - free;
          vram.samples.push({ t: Date.now(), used, free, total });
          vram.minFreeBytes = vram.minFreeBytes === null ? free : Math.min(vram.minFreeBytes, free);
          vram.maxUsedBytes = vram.maxUsedBytes === null ? used : Math.max(vram.maxUsedBytes, used);
          vram.totalBytes = total;
        }
      }
    } catch {
      // A server busy with a large model can take a moment to answer stats; keep polling.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 2000));
  }
})();

const startedAt = Date.now();
const queued = await jsonFetch('/prompt', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ prompt: workflow, client_id: 'st-220-blockout-spike' }),
});
const promptId = queued.prompt_id;
if (typeof promptId !== 'string') throw new Error(`ComfyUI did not queue the prompt: ${JSON.stringify(queued).slice(0, 500)}`);
console.log(`queued ${workflowPath} as ${promptId}`);
if (args['prompt-id-out']) writeFileSync(resolve(args['prompt-id-out']), promptId);

let entry;
let lastNote = 0;
while (true) {
  if ((Date.now() - startedAt) / 1000 > timeoutSeconds) {
    monitoring = false;
    await monitor;
    throw new Error(`prompt ${promptId} did not finish within ${timeoutSeconds}s`);
  }
  const history = await jsonFetch(`/history/${encodeURIComponent(promptId)}`);
  entry = history[promptId];
  if (entry) {
    const status = entry.status ?? {};
    if (status.status_str === 'error') {
      const failure = (status.messages ?? []).find(
        (message) => Array.isArray(message) && (message[0] === 'execution_error' || message[0] === 'execution_interrupted'),
      );
      monitoring = false;
      await monitor;
      throw new Error(
        `ComfyUI prompt ${promptId} failed: ${JSON.stringify(failure ?? status.messages ?? status).slice(0, 2000)}`,
      );
    }
    if (status.completed || status.status_str === 'success' || entry.outputs) break;
  }
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  if (elapsed >= lastNote + 15) {
    lastNote = elapsed;
    const queue = await jsonFetch('/queue').catch(() => ({}));
    console.log(`${promptId}: ${elapsed}s (running ${queue.queue_running?.length ?? '?'}, pending ${queue.queue_pending?.length ?? '?'})`);
  }
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 2000));
}
const elapsedSeconds = (Date.now() - startedAt) / 1000;
monitoring = false;
await monitor;

// Collect output files across nodes; prefer a video extension.
const files = [];
for (const [nodeId, output] of Object.entries(entry.outputs ?? {})) {
  for (const list of Object.values(output ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && typeof item.filename === 'string') files.push({ nodeId, ...item });
    }
  }
}
// LoadVideo also reports its input in the history outputs (type "input"); only SaveVideo's "output" is the clip.
const video =
  files.find((file) => file.type === 'output' && /\.(mp4|webm|mov|mkv)$/i.test(file.filename)) ??
  files.find((file) => file.type !== 'input' && /\.(mp4|webm|mov|mkv)$/i.test(file.filename));
if (!video) {
  throw new Error(`prompt ${promptId} produced no video output (files: ${JSON.stringify(files)})`);
}
const query = new URLSearchParams({ filename: video.filename, subfolder: video.subfolder ?? '', type: video.type ?? 'output' });
const response = await fetch(`${baseUrl}/view?${query}`, { headers: headers(), signal: AbortSignal.timeout(120_000) });
if (!response.ok) throw new Error(`download failed: ${response.status}`);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, Buffer.from(await response.arrayBuffer()));

// Compact the VRAM samples to a short summary.
const report = {
  workflow: workflowPath,
  promptId,
  out: outPath,
  startedAt: new Date(startedAt).toISOString(),
  elapsedSeconds,
  output: video,
  vram: {
    totalBytes: vram.totalBytes,
    minFreeBytes: vram.minFreeBytes,
    maxUsedBytes: vram.maxUsedBytes,
    samples: vram.samples.filter((_, index, list) => index === 0 || index === list.length - 1 || index % 5 === 0),
  },
  status: entry.status,
  outputs: entry.outputs,
};
writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`done in ${elapsedSeconds.toFixed(1)}s -> ${outPath} (${extname(outPath)})`);
console.log(
  `vram total ${(vram.totalBytes / 2 ** 30).toFixed(2)} GiB, peak used ${(vram.maxUsedBytes / 2 ** 30).toFixed(2)} GiB, min free ${(vram.minFreeBytes / 2 ** 30).toFixed(2)} GiB`,
);
