// ST-247: doctor names what a Ripple Edit needs on the local ComfyUI server besides the Max files.
import { describe, expect, it } from 'vitest';
import { rippleModelChecks } from '../packages/cli/src/doctor.ts';

const RIPPLE_LORA = 'minimax_H3_Ripple-v1.safetensors';
const PIKA_LORA = 'pika_h3_flex_fl2va_v1_bf16.safetensors';

/** A ComfyUI /object_info double: the node classes it knows and the LoRA files it lists. */
function objectInfo(nodes: string[], loras: string[]) {
  return async (url: string) => {
    const classType = decodeURIComponent(url.split('/object_info/')[1] ?? '');
    if (classType === 'LoraLoaderModelOnly') {
      return Response.json({ LoraLoaderModelOnly: { input: { required: { lora_name: [loras] } } } });
    }
    // ComfyUI answers an unknown class with an empty object.
    return Response.json(nodes.includes(classType) ? { [classType]: { input: { required: {} } } } : {});
  };
}

describe('doctor and Ripple', () => {
  it('reports a missing Ripple LoRA and a missing ComfyUI-WepeNerd node pack', async () => {
    const checks = await rippleModelChecks('http://comfy.test:8188', objectInfo([], [PIKA_LORA]));
    expect(checks.filter((check) => !check.ok).map((check) => check.id)).toEqual([
      'comfyui-node-wepenerd',
      `comfyui-model-${RIPPLE_LORA}`,
    ]);
    expect(checks.find((check) => check.id === 'comfyui-node-wepenerd')!.detail).toContain('install ComfyUI-WepeNerd');
    expect(checks.find((check) => check.id === `comfyui-model-${RIPPLE_LORA}`)!.detail).toContain(`models/loras/${RIPPLE_LORA} is missing`);
    expect(checks.every((check) => !check.required && check.group === 'local')).toBe(true);
  });

  it('passes a server with all three, and stays quiet when /object_info cannot be read', async () => {
    const all = await rippleModelChecks('http://comfy.test:8188', objectInfo(['WN_RippleClip'], [PIKA_LORA, RIPPLE_LORA]));
    expect(all.map((check) => check.ok)).toEqual([true, true, true]);
    const down = await rippleModelChecks('http://comfy.test:8188', async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(down).toEqual([]);
  });
});
