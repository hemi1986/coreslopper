// Throwaway script of the Ripple spike (ST-240): makes the source clips, edits a frame, runs Ripple on the local
// ComfyUI and measures the run. Media goes to RIPPLE_OUT, outside the repository.
//   tsx docs/research/ripple-spike/spike.mts clip <name> <seconds> "<prompt>" <seed>
//   tsx docs/research/ripple-spike/spike.mts edit <frame.png> "<change>" <name> [seed]
//   tsx docs/research/ripple-spike/spike.mts ripple <clip.mp4> <edited.png> <frame> <megapixels> <upscale> <name> [windowStart] [seconds]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ComfyUIProvider, comfyUIBaseUrl } from '../../../packages/providers/src/comfyui.ts';

const OUT = process.env.RIPPLE_OUT ?? '/tmp/ripple-spike';
const BASE = comfyUIBaseUrl();
const MAX = { speed: 'MiniMax turbo', upscale: 'Steppe 2x', megapixels: 2.0, better_sound: true };
const [command, ...args] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

async function upload(path: string): Promise<string> {
  const form = new FormData();
  form.append('image', new Blob([readFileSync(path)]), basename(path));
  form.append('subfolder', 'ripple-spike');
  form.append('overwrite', 'true');
  const response = await fetch(`${BASE}/upload/image`, { method: 'POST', body: form });
  if (!response.ok) throw new Error(`upload ${path}: ${response.status} ${await response.text()}`);
  const body = (await response.json()) as { name: string; subfolder: string };
  return body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
}

/** Peak of the GPU's used memory while `work` runs, read from nvidia-smi every second. */
async function withPeakVram<T>(work: () => Promise<T>): Promise<{ value: T; peakMiB: number; startMiB: number }> {
  const read = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString().trim());
  const startMiB = read();
  let peakMiB = startMiB;
  const watch = spawn('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits', '-l', '1']);
  watch.stdout.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) if (line.trim()) peakMiB = Math.max(peakMiB, Number(line.trim()));
  });
  try {
    return { value: await work(), peakMiB, startMiB };
  } finally {
    watch.kill();
  }
}

if (command === 'clip') {
  const [name, seconds, prompt, seed] = args;
  const out = await new ComfyUIProvider({ generationTimeoutMs: 60 * 60_000 }).textToVideo({
    model: 'h3-max', prompt: prompt!, seed: Number(seed), durationSeconds: Number(seconds), width: 1920, height: 1080,
    params: MAX, outputDir: join(OUT, name!),
  });
  console.log(JSON.stringify({ name, files: out.files }));
} else if (command === 'edit') {
  const [frame, change, name, seed = "5"] = args;
  const out = await new ComfyUIProvider({ generationTimeoutMs: 30 * 60_000 }).editImage({
    model: 'ideogram-edit-quality', prompt: change!, seed: Number(seed), references: [frame!], outputDir: join(OUT, name!),
  });
  console.log(JSON.stringify({ name, files: out.files }));
} else if (command === 'ripple') {
  const [clip, edited, frame, megapixels, upscale, name, windowStart = '0', seconds] = args;
  const provider = new ComfyUIProvider();
  // The adapter's text-to-video graph, with every input loader it does not use removed, turned into Ripple.
  const graph = (await provider.buildPrompt(
    { model: 'h3-max', prompt: 'unused in Ripple', seed: 1, durationSeconds: 3, width: 1920, height: 1080, params: { ...MAX, upscale }, outputDir: OUT },
    'textToVideo',
    {},
  )) as Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>;
  const probe = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'json', clip!]).toString(),
  ) as { streams: { nb_read_frames: string }[] };
  const frames = Number(probe.streams[0]!.nb_read_frames);
  // The Mode combo carries its choice and that choice's index; the graph reads the index.
  const mode = graph['94:1']!.inputs;
  const index = Object.keys(mode).filter((key) => /^option\d+$/.test(key)).findIndex((key) => mode[key] === 'Ripple (edit a clip)');
  if (index < 0) throw new Error('the Mode combo has no Ripple choice');
  mode.choice = 'Ripple (edit a clip)';
  mode.index = index;
  graph['ripple_clip'] = {
    class_type: 'WN_RippleClip',
    inputs: {
      video: await upload(clip!),
      duration: seconds ? Number(seconds) : frames / 24,
      megapixels: Number(megapixels),
      window_start: Number(windowStart),
      markers: JSON.stringify([{ id: 1, frame: Number(frame), edited: '', edited_at: null }]),
      crop: '', allow_upscale: false, resize_method: 'lanczos', output_width: 0, output_height: 0,
    },
    _meta: { title: 'Ripple Clip' },
  };
  graph['ripple_edit'] = { class_type: 'LoadImage', inputs: { image: await upload(edited!) }, _meta: { title: 'Edited frame' } };
  graph['94:196']!.inputs.on_true = ['ripple_clip', 1];
  graph['94:197']!.inputs.on_true = ['ripple_clip', 0];
  graph['94:198']!.inputs.on_true = ['ripple_clip', 3];
  graph['94:199']!.inputs.edited_anchor_1 = ['ripple_edit', 0];
  writeFileSync(join(OUT, `${name}.prompt.json`), JSON.stringify(graph, null, 1));
  const started = Date.now();
  const run = await withPeakVram(async () => {
    const response = await fetch(`${BASE}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: graph }) });
    const body = (await response.json()) as { prompt_id?: string; error?: unknown; node_errors?: unknown };
    if (!body.prompt_id) return { error: body };
    for (;;) {
      await new Promise((done) => setTimeout(done, 3000));
      const history = (await (await fetch(`${BASE}/history/${body.prompt_id}`)).json()) as Record<string, { status: { status_str: string; messages: unknown[] }; outputs: Record<string, Record<string, { filename: string; subfolder: string; type: string }[]>> }>;
      const entry = history[body.prompt_id];
      if (!entry) continue;
      if (entry.status.status_str !== 'success') return { error: entry.status.messages.slice(-1) };
      const saved = Object.values(entry.outputs).flatMap((output) => Object.values(output).flat()).filter((file) => /\.(mp4|webm|mov)$/i.test(file?.filename ?? ''));
      const files: string[] = [];
      for (const file of saved) {
        const bytes = await (await fetch(`${BASE}/view?${new URLSearchParams({ filename: file.filename, subfolder: file.subfolder, type: file.type })}`)).arrayBuffer();
        const path = join(OUT, `${name}${files.length ? `-${files.length}` : ''}.mp4`);
        writeFileSync(path, Buffer.from(bytes));
        files.push(path);
      }
      return { files };
    }
  });
  console.log(JSON.stringify({ name, megapixels: Number(megapixels), upscale, sourceFrames: frames, seconds: Math.round((Date.now() - started) / 1000), startMiB: run.startMiB, peakMiB: run.peakMiB, ...run.value }));
} else {
  throw new Error('clip | edit | ripple');
}
