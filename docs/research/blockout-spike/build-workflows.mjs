// Build the four ST-220 control-video graphs from the parked template export
// docs/research/vast-minimax-h3/h3-fun-controlnet-union.json.
//
// grey:  the parked export unchanged (SDPose + RT-DETR find the mannequins in the grey preview)
// depth/pose: SDPose and RT-DETR bypassed; LoadVideo -> Video Slice -> GetVideoComponents -> Apply
// both:  depth apply then a second pose apply chained on its patched model
//
// Usage: node build-workflows.mjs [patch-file] [out-dir]

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const basePath = resolve(here, '..', 'vast-minimax-h3', 'h3-fun-controlnet-union.json');
const patchFile =
  process.argv[2] ?? 'minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors';
const outDir = resolve(process.argv[3] ?? join(here, 'workflows'));

const SEED = 20261217;
const DURATION = 5.17;
const PROMPT = [
  'Two people walk toward each other across a plain grey studio, stopping on either side of a small table.',
  'The person in <Picture 1> is one of them.',
  'The camera slowly dollies in from a wide shot to a medium shot.',
  'Full body visible, soft even studio lighting, grey backdrop. No music.',
].join(' ');

const clone = (value) => JSON.parse(JSON.stringify(value));

function common(doc, videoFile, outputPrefix) {
  doc['129'].inputs.noise_seed = SEED;
  doc['132'].inputs.value = DURATION;
  doc['138'].inputs.value = PROMPT;
  doc['173'].inputs.name = patchFile;
  doc['174'].inputs.file = videoFile;
  delete doc['174'].inputs['video-preview'];
  doc['115'].inputs.aspect_ratio = '16:9 (Widescreen)';
  doc['115'].inputs.megapixels = 0.4;
  doc['115'].inputs.multiple = 32;
  doc['146'].inputs.value = false;
  doc['707'].inputs.filename_prefix = outputPrefix;
  doc['900'] = {
    inputs: { image: 'blockout-ref.png' },
    class_type: 'LoadImage',
    _meta: { title: 'blockout reference' },
  };
  doc['136'].inputs['ref_images.ref_image_0'] = ['900', 0];
  return doc;
}

function bypassPoseSubgraph(doc, videoFile) {
  doc['174'].inputs.file = videoFile;
  doc['172'].inputs.control_video = ['700:692', 0];
  delete doc['172'].inputs.mask;
  delete doc['172'].inputs.source_video;
  for (const id of ['700:671', '700:672', '700:673', '700:674', '700:677', '700:678', '704']) {
    delete doc[id];
  }
  return doc;
}

const base = JSON.parse(readFileSync(basePath, 'utf8'));
mkdirSync(outDir, { recursive: true });

const grey = common(clone(base), 'blockout-grey.mp4', 'blockout/grey');
writeFileSync(join(outDir, 'grey.json'), `${JSON.stringify(grey, null, 2)}\n`);

const depth = bypassPoseSubgraph(common(clone(base), 'blockout-depth.mp4', 'blockout/depth'), 'blockout-depth.mp4');
depth['172'].inputs.strength = 1.0;
writeFileSync(join(outDir, 'depth.json'), `${JSON.stringify(depth, null, 2)}\n`);

const pose = bypassPoseSubgraph(common(clone(base), 'blockout-pose.mp4', 'blockout/pose'), 'blockout-pose.mp4');
pose['172'].inputs.strength = 1.0;
writeFileSync(join(outDir, 'pose.json'), `${JSON.stringify(pose, null, 2)}\n`);

const both = bypassPoseSubgraph(common(clone(base), 'blockout-depth.mp4', 'blockout/both'), 'blockout-depth.mp4');
both['172'].inputs.strength = 1.0;
both['910'] = {
  inputs: { file: 'blockout-pose.mp4' },
  class_type: 'LoadVideo',
  _meta: { title: 'blockout pose control' },
};
both['911'] = {
  inputs: { video: ['910', 0], start_time: 0, duration: 0, strict_duration: false },
  class_type: 'Video Slice',
  _meta: { title: 'Trim Video' },
};
both['912'] = {
  inputs: { video: ['911', 0] },
  class_type: 'GetVideoComponents',
  _meta: { title: 'Get Video Components' },
};
both['913'] = {
  inputs: {
    model: ['172', 0],
    model_patch: ['173', 0],
    vae: ['119', 0],
    strength: 1.0,
    start_percent: 0,
    end_percent: 1,
    control_video: ['912', 0],
  },
  class_type: 'MiniMaxH3FunControlNetApply',
  _meta: { title: 'Apply MiniMax H3 Fun ControlNet pose' },
};
both['126'].inputs.model = ['913', 0];
writeFileSync(join(outDir, 'both.json'), `${JSON.stringify(both, null, 2)}\n`);

console.log(`wrote grey, depth, pose, both to ${outDir} (patch ${patchFile})`);
