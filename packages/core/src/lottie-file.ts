import { z } from 'zod';

/**
 * The Lottie files a LottieLayer plays (ST-090) come from LottieFiles, where anyone can upload, so the check is an
 * allow-list of the format: only what the light SVG player (`lottie_light`) needs to play shape, solid, null, precomp
 * and embedded-image layers. Anything else is refused, so a field the player would fetch, run or crash on cannot
 * pass by being unknown to the check.
 *
 * The check runs in two passes. `scanLottieTree` walks the whole file with an explicit stack (no recursion, a depth
 * and size bound): every number finite and bounded, no expression (a string `x`), and text only under the few keys
 * that carry names, ids and types. `LottieFileSchema` then checks the structure strictly, keyframes included, and the
 * reference pass checks what spans objects: references, masks, and the counts that decide how much the player builds.
 */

/** The deepest nesting a Lottie file may have; real files stay far below it. */
export const LOTTIE_MAX_DEPTH = 64;
/** The most values (objects, arrays, numbers, strings) a Lottie file may hold. */
export const LOTTIE_MAX_NODES = 2_000_000;
/** The largest Lottie file the check reads, in bytes. */
export const LOTTIE_MAX_BYTES = 32 * 1024 * 1024;
/** The largest magnitude a number in a Lottie file may have. */
export const LOTTIE_MAX_NUMBER = 1e7;
/** The highest frame rate, the largest width or height, and the frame range a Lottie file may have. */
export const LOTTIE_MAX_FR = 120;
export const LOTTIE_MAX_SIZE = 8192;
export const LOTTIE_MAX_FRAME = 100_000;

/** The layer types the check allows: precomp, solid, image, null and shape. */
export const LOTTIE_LAYER_TYPES = { 0: 'precomp', 1: 'solid', 2: 'image', 3: 'null', 4: 'shape' } as const;
const REFUSED_LAYER_TYPES: Record<number, string> = {
  5: 'text, which the renderer does not play; convert the text to shapes',
  6: 'audio, which the renderer does not play; the song is the soundtrack',
  13: 'a 3D camera, which the SVG player cannot render',
  15: 'footage, which the player would fetch',
};

/** Top-level keys refused with their reason. */
const REFUSED_KEYS: Record<string, string> = {
  // An empty `fonts.list` and an empty `chars`, which some exporters write without text, are allowed (`isEmptyText`).
  fonts: 'it has fonts, which the player loads from a URL or a stylesheet; convert the text to shapes',
  chars: 'it has glyphs (chars) for text layers, which the renderer does not play; convert the text to shapes',
  segments: 'it has segments, which make the player fetch further files',
  slots: 'it has slots, which replace properties while it plays',
};

/** The keys whose value may be text, with the longest text each may hold. Text anywhere else is refused. */
const TEXT_KEYS = new Map<string, number>(Object.entries({
  nm: 256, // a layer's, shape's or effect's name; the player never writes it into the page
  mn: 256, // the After Effects match name
  ln: 64, // a layer's element id, checked by the schema
  cl: 64, // a layer's element class, checked by the schema
  ty: 8, // a shape's type, checked by the schema
  mode: 1, // a mask's mode
  n: 64, // a keyframe's easing name or a dash's type
  v: 16, // the Bodymovin version
  id: 128, // an asset's id
  refId: 128, // the asset a layer plays
  sc: 9, // a solid's colour
  u: 2048, // an asset's folder, which the schema requires empty
  p: LOTTIE_MAX_BYTES, // an image asset's embedded data URI
}));

type Step = string | number;

/** A path into the file as `layers[0].ks.o`. */
export function lottiePath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const step of path.slice(0, 12)) out += typeof step === 'number' ? `[${step}]` : `${out ? '.' : ''}${String(step)}`;
  return path.length > 12 ? `${out}…` : out;
}

const at = (path: readonly Step[]) => (path.length ? ` (at ${lottiePath(path)})` : '');

interface Pending {
  value: unknown;
  depth: number;
  /** The object key the value sits under, also for the items of an array under that key. */
  field: string | undefined;
  step: Step | undefined;
  parent: Pending | undefined;
}

function pathOf(node: Pending): Step[] {
  const path: Step[] = [];
  for (let current: Pending | undefined = node; current?.step !== undefined; current = current.parent) path.unshift(current.step);
  return path;
}

/**
 * The first reason the values of a parsed Lottie file are not safe to hand to the player, or undefined. An explicit
 * stack walks the file, so a deeply nested file fails with a sentence instead of a stack overflow. The top-level
 * `meta` block, which the player never reads, may hold any short text.
 */
export function scanLottieTree(data: unknown): string | undefined {
  const stack: Pending[] = [{ value: data, depth: 0, field: undefined, step: undefined, parent: undefined }];
  let nodes = 0;
  while (stack.length) {
    const node = stack.pop()!;
    if (++nodes > LOTTIE_MAX_NODES) return `it holds more than ${LOTTIE_MAX_NODES} values`;
    if (node.depth > LOTTIE_MAX_DEPTH) return `it is nested more than ${LOTTIE_MAX_DEPTH} levels deep${at(pathOf(node))}`;
    const { value } = node;
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || Math.abs(value) > LOTTIE_MAX_NUMBER) {
        return `it has the number ${value}, beyond ±${LOTTIE_MAX_NUMBER}${at(pathOf(node))}`;
      }
      continue;
    }
    if (typeof value === 'string') {
      if (node.field === 'x') {
        return `it has After Effects expressions, which the renderer does not run; export it without expressions${at(pathOf(node))}`;
      }
      const inMeta = pathOf(node)[0] === 'meta';
      const limit = inMeta ? 1024 : node.field === undefined ? undefined : TEXT_KEYS.get(node.field);
      if (limit === undefined) return `it has text where the player reads numbers or structure${at(pathOf(node))}`;
      if (value.length > limit) return `its text is longer than ${limit} characters${at(pathOf(node))}`;
      continue;
    }
    if (value === null || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (let index = value.length - 1; index >= 0; index -= 1) {
        stack.push({ value: value[index], depth: node.depth + 1, field: node.field, step: index, parent: node });
      }
      continue;
    }
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).reverse()) {
      stack.push({ value: entry, depth: node.depth + 1, field: key, step: key, parent: node });
    }
  }
  return undefined;
}

const num = z.number();
const flag = z.union([z.literal(0), z.literal(1)]);
const name = z.string().optional();

/** The most copies a repeater may make, alone and multiplied through nested repeaters, and the most points of a star. */
export const LOTTIE_MAX_REPEATS = 100;
export const LOTTIE_MAX_REPEAT_PRODUCT = 1000;
export const LOTTIE_MAX_STAR_POINTS = 100;

const time = num
  .min(-LOTTIE_MAX_FRAME, { error: `a keyframe time t must be from -${LOTTIE_MAX_FRAME} to ${LOTTIE_MAX_FRAME}` })
  .max(LOTTIE_MAX_FRAME, { error: `a keyframe time t must be from -${LOTTIE_MAX_FRAME} to ${LOTTIE_MAX_FRAME}` });
const numbers = z.union([num, z.array(num)]);
/** An easing handle: `x` and `y` as numbers or lists of numbers. */
const EaseSchema = z.strictObject({ x: numbers, y: numbers });

/** A bezier path: `i`, `o` and `v` are lists of points of the same length; the player reads `i.length` of each path. */
const BezierSchema = z
  .strictObject({
    i: z.array(z.array(num).min(2)),
    o: z.array(z.array(num).min(2)),
    v: z.array(z.array(num).min(2)),
    c: z.boolean(),
  })
  .refine((path) => path.i.length === path.v.length && path.o.length === path.v.length, {
    error: 'a path must have as many in (i) and out (o) tangents as vertices (v)',
  });

const keyframeShape = { t: time, i: EaseSchema.optional(), o: EaseSchema.optional(), h: flag.optional(), n: z.union([z.string(), z.array(z.string())]).optional() };
/** A keyframe of a value: `s`/`e` a number or a list of numbers, spatial tangents `to`/`ti`. */
const KeyframeSchema = z.strictObject({ ...keyframeShape, s: numbers.optional(), e: numbers.optional(), to: z.array(num).optional(), ti: z.array(num).optional() });
/** A keyframe of a path (`sh` shapes, masks): `s`/`e` hold the path, which the player converts at load. */
const PathKeyframeSchema = z.strictObject({ ...keyframeShape, s: z.array(BezierSchema).min(1).optional(), e: z.array(BezierSchema).min(1).optional() });

/** An animatable property: a static value (`k` a number or a list of numbers) or a list of keyframes. */
const PropSchema = z.strictObject({
  a: flag.optional(),
  k: z.union([num, z.array(num), z.array(KeyframeSchema)]),
  ix: num.optional(),
  l: num.optional(),
});
const prop = PropSchema.optional();

/** A path property: a static path or a list of path keyframes. */
const PathPropSchema = z.strictObject({
  a: flag.optional(),
  k: z.union([BezierSchema, z.array(PathKeyframeSchema)]),
  ix: num.optional(),
});

/** A position split into its axes. */
const SplitPositionSchema = z.strictObject({ s: z.literal(true), x: PropSchema, y: PropSchema, z: prop });

const transformShape = {
  a: prop,
  p: z.union([PropSchema, SplitPositionSchema]).optional(),
  s: prop,
  r: prop,
  o: prop,
  sk: prop,
  sa: prop,
  rx: prop,
  ry: prop,
  rz: prop,
  or: prop,
};
const TransformSchema = z.strictObject(transformShape);

const shapeBase = { nm: name, mn: name, hd: z.boolean().optional(), ix: num.optional(), cix: num.optional(), bm: num.optional(), ln: name, cl: name };
const direction = { d: num.optional() };
const DashSchema = z.strictObject({ n: z.enum(['d', 'g', 'o']), nm: name, mn: name, v: PropSchema });
const GradientSchema = z.strictObject({ p: num, k: PropSchema });
const strokeShape = { w: PropSchema, lc: num.optional(), lj: num.optional(), ml: num.optional(), ml2: prop, d: z.array(DashSchema).optional() };
const gradientShape = { o: PropSchema, s: PropSchema, e: PropSchema, t: num.optional(), g: GradientSchema, h: prop, a: prop, r: num.optional() };

/** The shape types of a shape layer the light player draws or modifies. */
const SHAPE_VARIANTS = {
  gr: { it: z.array(z.lazy((): z.ZodType => ShapeSchema)), np: num.optional() },
  rc: { ...direction, s: PropSchema, p: PropSchema, r: PropSchema },
  el: { ...direction, s: PropSchema, p: PropSchema },
  sr: { ...direction, sy: num, pt: PropSchema, p: PropSchema, r: PropSchema, or: PropSchema, os: PropSchema, ir: prop, is: prop },
  sh: { ...direction, ks: PathPropSchema, ind: num.optional(), closed: z.boolean().optional() },
  fl: { c: PropSchema, o: PropSchema, r: num.optional(), fillEnabled: z.boolean().optional() },
  st: { c: PropSchema, o: PropSchema, fillEnabled: z.boolean().optional(), ...strokeShape },
  gf: gradientShape,
  gs: { ...gradientShape, ...strokeShape },
  no: {},
  tr: transformShape,
  tm: { s: PropSchema, e: PropSchema, o: PropSchema, m: num.optional() },
  rd: { r: PropSchema },
  rp: { c: PropSchema, o: PropSchema, m: num.optional(), tr: z.strictObject({ ...transformShape, ty: z.literal('tr').optional(), nm: name, so: prop, eo: prop }) },
  mm: { mm: num.optional() },
  pb: { a: PropSchema },
  zz: { s: PropSchema, r: PropSchema, pt: PropSchema },
  op: { a: PropSchema, lj: num.optional(), ml: prop },
} as const;
export const LOTTIE_SHAPE_TYPES = Object.keys(SHAPE_VARIANTS) as (keyof typeof SHAPE_VARIANTS)[];

const ShapeSchema: z.ZodType = z.discriminatedUnion(
  'ty',
  LOTTIE_SHAPE_TYPES.map((ty) => z.strictObject({ ty: z.literal(ty), ...shapeBase, ...SHAPE_VARIANTS[ty] })) as unknown as [
    z.ZodObject,
    ...z.ZodObject[],
  ],
  { error: (issue) => `shape type must be one of ${LOTTIE_SHAPE_TYPES.join(', ')}; got ${JSON.stringify((issue.input as { ty?: unknown })?.ty)}` },
);

const MaskSchema = z.strictObject({
  inv: z.boolean().optional(),
  mode: z.enum(['n', 'a', 's', 'i', 'l', 'd', 'f']),
  pt: PathPropSchema,
  o: prop,
  x: prop,
  nm: name,
  cl: z.boolean().optional(),
});

const EffectValueSchema = z.strictObject({ ty: num, nm: name, mn: name, ix: num.optional(), v: prop });
const EffectSchema = z.strictObject({
  ty: num,
  nm: name,
  mn: name,
  ix: num.optional(),
  en: num.optional(),
  np: num.optional(),
  ef: z.array(EffectValueSchema).optional(),
});

/** An element id or class the player sets on the layer's element (`setAttribute`): short text without markup quotes. */
const CSS_NAME = z.string().regex(/^[^<>"']*$/, { error: 'must be plain text without < > " or \'' });

const layerBase = {
  ddd: flag.optional(),
  ind: num.optional(),
  nm: name,
  mn: name,
  ln: CSS_NAME.optional(),
  cl: CSS_NAME.optional(),
  sr: num.optional(),
  ks: TransformSchema,
  ao: flag.optional(),
  ip: num,
  op: num,
  st: num,
  bm: num.optional(),
  parent: num.optional(),
  hasMask: z.boolean().optional(),
  masksProperties: z.array(MaskSchema).optional(),
  tt: num.optional(),
  td: num.optional(),
  tp: num.optional(),
  ef: z.array(EffectSchema).optional(),
  hd: z.boolean().optional(),
  ct: flag.optional(),
  cp: z.boolean().optional(),
};
const LAYER_VARIANTS = {
  0: { refId: z.string(), w: num, h: num, tm: prop },
  1: { sc: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, { error: 'must be a colour #rrggbb' }), sw: num, sh: num },
  2: { refId: z.string() },
  3: {},
  4: { shapes: z.array(ShapeSchema) },
} as const;

const LayerSchema = z.discriminatedUnion(
  'ty',
  ([0, 1, 2, 3, 4] as const).map((ty) => z.strictObject({ ty: z.literal(ty), ...layerBase, ...LAYER_VARIANTS[ty] })) as unknown as [
    z.ZodObject,
    ...z.ZodObject[],
  ],
  {
    error: (issue) => {
      const ty = (issue.input as { ty?: unknown } | undefined)?.ty;
      if (!issue.input || typeof issue.input !== 'object' || Array.isArray(issue.input)) return 'a layer must be an object';
      const reason = typeof ty === 'number' ? REFUSED_LAYER_TYPES[ty] : undefined;
      if (reason) return `layer type ${ty} is ${reason}`;
      const allowed = Object.entries(LOTTIE_LAYER_TYPES).map(([key, label]) => `${key} (${label})`).join(', ');
      return `layer type must be one of ${allowed}; got ${JSON.stringify(ty)}`;
    },
  },
);
type Layer = { ty: number; refId?: string; tt?: number; tp?: number; ind?: number; hasMask?: boolean; masksProperties?: unknown[]; shapes?: Shape[] };
type Shape = { ty: string; it?: Shape[]; c?: { k: unknown }; pt?: { k: unknown }; r?: { k: unknown } };

/** An empty text block some exporters write without any text: `fonts: { list: [] }` or `chars: []`. */
function isEmptyText(key: string, value: unknown): boolean {
  if (key === 'chars') return Array.isArray(value) && value.length === 0;
  if (key !== 'fonts' || !value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const list = (value as { list?: unknown }).list;
  return keys.length === 1 && keys[0] === 'list' && Array.isArray(list) && list.length === 0;
}

/** The largest value a property takes: its static number, or the first value of each keyframe's `s`/`e`. */
function largestValue(property: { k: unknown } | undefined): number {
  if (!property) return 0;
  const first = (value: unknown): number => (typeof value === 'number' ? value : Array.isArray(value) && typeof value[0] === 'number' ? value[0] : 0);
  const { k } = property;
  if (!Array.isArray(k) || typeof k[0] === 'number') return first(k);
  return Math.max(0, ...k.flatMap((frame: { s?: unknown; e?: unknown }) => [first(frame.s), first(frame.e)]));
}
const LayersSchema = z.array(LayerSchema, { error: 'layers must be a list of layers' });

const PrecompAssetSchema = z.strictObject({
  id: z.string(),
  nm: name,
  mn: name,
  fr: num.optional(),
  w: num.optional(),
  h: num.optional(),
  xt: num.optional(),
  layers: LayersSchema,
});

/** An embedded raster image; the player would fetch any other path. */
export const LOTTIE_IMAGE_URI = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/;

const ImageAssetSchema = z.strictObject(
  {
    id: z.string(),
    nm: name,
    mn: name,
    w: num,
    h: num,
    u: z.literal('', { error: 'must be empty; the image must be embedded, not fetched' }).optional(),
    p: z.string({ error: 'must be the embedded image' }).regex(LOTTIE_IMAGE_URI, {
      error: 'must be an embedded image (a data:image/png, jpeg, gif or webp URI); export the animation with its images embedded',
    }),
    e: z.literal(1, { error: 'must be 1 (embedded); export the animation with its images embedded' }),
  },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}; an asset is a precomp (with layers) or an embedded image`
        : undefined,
  },
);

const AssetSchema = z.looseObject({}, { error: 'an asset must be an object' }).superRefine((asset, ctx) => {
  if (!('layers' in asset) && 't' in asset) {
    ctx.addIssue({ code: 'custom', message: 'is footage or an image sequence (t), which the player would fetch; only precomps and embedded images are played', path: [] });
    return;
  }
  const parsed = ('layers' in asset ? PrecompAssetSchema : ImageAssetSchema).safeParse(asset);
  if (!parsed.success) for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
});

const frame = (label: string) =>
  num.min(-LOTTIE_MAX_FRAME, { error: `${label} must be from -${LOTTIE_MAX_FRAME} to ${LOTTIE_MAX_FRAME}` }).max(LOTTIE_MAX_FRAME, {
    error: `${label} must be from -${LOTTIE_MAX_FRAME} to ${LOTTIE_MAX_FRAME}`,
  });
const size = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .positive({ error: `${label} must be above 0` })
    .max(LOTTIE_MAX_SIZE, { error: `${label} must be at most ${LOTTIE_MAX_SIZE}` });

/** A Lottie animation the light SVG player plays: header, assets and layers, nothing else. */
export const LottieFileSchema = z
  .strictObject(
    {
      v: z.string().optional(),
      nm: name,
      mn: name,
      ddd: flag.optional(),
      fr: z
        .number({ error: 'fr (frame rate) must be a number' })
        .positive({ error: 'fr (frame rate) must be above 0' })
        .max(LOTTIE_MAX_FR, { error: `fr (frame rate) must be at most ${LOTTIE_MAX_FR}` }),
      ip: z.number({ error: 'ip (first frame) must be a number' }).pipe(frame('ip (first frame)')).default(0),
      op: z.number({ error: 'op (last frame) must be a number' }).pipe(frame('op (last frame)')),
      w: size('w (width)'),
      h: size('h (height)'),
      assets: z.array(AssetSchema, { error: 'assets must be a list' }).optional(),
      layers: LayersSchema,
      fonts: z.strictObject({ list: z.array(z.unknown()).max(0) }).optional(),
      chars: z.array(z.unknown()).max(0).optional(),
      markers: z.array(z.unknown()).max(0, { error: 'markers must be empty; the renderer plays the whole animation' }).optional(),
      meta: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(64)])).optional(),
    },
    {
      error: (issue) =>
        issue.code === 'unrecognized_keys' ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}` : undefined,
    },
  )
  .superRefine((data, ctx) => {
    if (data.op <= data.ip) ctx.addIssue({ code: 'custom', message: 'op (last frame) must be after ip (first frame)', path: [] });
  });

interface Issue {
  code: 'custom';
  message: string;
  path: Step[];
}

/**
 * The layers' references: a precomp layer plays a precomp asset and an image layer an image asset, asset ids are
 * unique, no precomp contains itself (the player would build it without end), and a track matte has a layer above it.
 */
function checkReferences(data: { layers: Layer[]; assets?: { id: string; layers?: Layer[] }[] }, ctx: { addIssue(issue: Issue): void }): void {
  const assets = new Map<string, { layers?: Layer[] }>();
  (data.assets ?? []).forEach((asset, index) => {
    if (assets.has(asset.id)) ctx.addIssue({ code: 'custom', message: `asset id ${JSON.stringify(asset.id)} is used twice`, path: ['assets', index, 'id'] });
    assets.set(asset.id, asset);
  });
  const lists: { layers: Layer[]; path: Step[] }[] = [{ layers: data.layers, path: ['layers'] }];
  (data.assets ?? []).forEach((asset, index) => {
    if (asset.layers) lists.push({ layers: asset.layers, path: ['assets', index, 'layers'] });
  });
  for (const { layers, path } of lists) {
    layers.forEach((layer, index) => {
      if (layer.hasMask && !layer.masksProperties?.length) {
        ctx.addIssue({ code: 'custom', message: 'hasMask is set, but masksProperties lists no mask', path: [...path, index, 'hasMask'] });
      }
      if (layer.shapes) checkShapeCounts(layer.shapes, [...path, index, 'shapes'], ctx);
      const target = layer.refId === undefined ? undefined : assets.get(layer.refId);
      if (layer.ty === 0 && !target?.layers) {
        ctx.addIssue({ code: 'custom', message: `precomp layer plays ${JSON.stringify(layer.refId)}, which is no precomp asset`, path: [...path, index, 'refId'] });
      }
      if (layer.ty === 2 && (!target || target.layers)) {
        ctx.addIssue({ code: 'custom', message: `image layer shows ${JSON.stringify(layer.refId)}, which is no image asset`, path: [...path, index, 'refId'] });
      }
      if (layer.tt !== undefined && layer.tp === undefined && index === 0) {
        ctx.addIssue({ code: 'custom', message: 'the first layer has a track matte (tt) but no matte layer above it', path: [...path, index, 'tt'] });
      }
      if (layer.tp !== undefined && !layers.some((other) => other.ind === layer.tp)) {
        ctx.addIssue({ code: 'custom', message: `the matte parent (tp) ${layer.tp} is no layer's ind`, path: [...path, index, 'tp'] });
      }
    });
  }
  // A precomp that reaches itself through its precomp layers: an iterative depth-first walk over the asset graph.
  const children = (layers: Layer[] | undefined) =>
    (layers ?? []).filter((layer) => layer.ty === 0 && layer.refId !== undefined && assets.get(layer.refId)?.layers).map((layer) => layer.refId!);
  const state = new Map<string, 'open' | 'done'>();
  for (const root of children(data.layers).concat([...assets.keys()].filter((id) => assets.get(id)?.layers))) {
    if (state.has(root)) continue;
    const stack: { id: string; next: string[] }[] = [{ id: root, next: children(assets.get(root)?.layers) }];
    state.set(root, 'open');
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const child = top.next.pop();
      if (child === undefined) {
        state.set(top.id, 'done');
        stack.pop();
        continue;
      }
      if (state.get(child) === 'open') {
        ctx.addIssue({ code: 'custom', message: `the precomp ${JSON.stringify(child)} contains itself`, path: ['assets'] });
        return;
      }
      if (state.has(child)) continue;
      state.set(child, 'open');
      stack.push({ id: child, next: children(assets.get(child)?.layers) });
    }
  }
}

/**
 * What a number makes the player build: each copy of a repeater is new elements, and nested repeaters multiply, so
 * a repeater makes at most LOTTIE_MAX_REPEATS copies and the repeaters a shape sits in at most LOTTIE_MAX_REPEAT_PRODUCT
 * together; a star has at most LOTTIE_MAX_STAR_POINTS points and a zig-zag as many ridges. An explicit stack walks the groups.
 */
function checkShapeCounts(shapes: Shape[], path: Step[], ctx: { addIssue(issue: Issue): void }): void {
  const stack: { shapes: Shape[]; path: Step[]; outer: number }[] = [{ shapes, path, outer: 1 }];
  while (stack.length) {
    const group = stack.pop()!;
    let product = group.outer;
    group.shapes.forEach((shape, index) => {
      const where = [...group.path, index];
      if (shape.ty === 'rp') {
        const copies = largestValue(shape.c);
        if (copies > LOTTIE_MAX_REPEATS) {
          ctx.addIssue({ code: 'custom', message: `a repeater makes ${copies} copies, more than ${LOTTIE_MAX_REPEATS}`, path: [...where, 'c'] });
        }
        product *= Math.max(1, copies);
        if (product > LOTTIE_MAX_REPEAT_PRODUCT) {
          ctx.addIssue({ code: 'custom', message: `nested repeaters make ${product} copies, more than ${LOTTIE_MAX_REPEAT_PRODUCT}`, path: [...where, 'c'] });
        }
      }
      if (shape.ty === 'sr' && largestValue(shape.pt) > LOTTIE_MAX_STAR_POINTS) {
        ctx.addIssue({ code: 'custom', message: `a star has ${largestValue(shape.pt)} points, more than ${LOTTIE_MAX_STAR_POINTS}`, path: [...where, 'pt'] });
      }
      if (shape.ty === 'zz' && largestValue(shape.r) > LOTTIE_MAX_STAR_POINTS) {
        ctx.addIssue({ code: 'custom', message: `a zig-zag has ${largestValue(shape.r)} ridges, more than ${LOTTIE_MAX_STAR_POINTS}`, path: [...where, 'r'] });
      }
    });
    // A repeater copies the shapes before it in its group, groups included, so they sit inside its count.
    group.shapes.forEach((shape, index) => {
      if (shape.ty === 'gr' && shape.it) stack.push({ shapes: shape.it, path: [...group.path, index, 'it'], outer: product });
    });
  }
}

/**
 * The first reason a parsed Lottie file cannot be played safely, as a sentence, or undefined: the values first
 * (`scanLottieTree`: bounds, expressions, text), then the structure (`LottieFileSchema`). A refused field is named by
 * its path in the file.
 */
export function lottieFileProblem(data: unknown): string | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'it is not a Lottie animation (a JSON object)';
  for (const [key, reason] of Object.entries(REFUSED_KEYS)) {
    if (Object.hasOwn(data, key) && !isEmptyText(key, (data as Record<string, unknown>)[key])) return reason;
  }
  const scanned = scanLottieTree(data);
  if (scanned) return scanned;
  const parsed = LottieFileSchema.safeParse(data);
  const issues: { message: string; path: PropertyKey[] }[] = [];
  if (parsed.success) {
    // The references are checked once the structure holds, so every layer list is a list.
    checkReferences(parsed.data as unknown as Parameters<typeof checkReferences>[0], { addIssue: (issue) => issues.push(issue) });
  } else issues.push(...parsed.error.issues);
  const issue = issues[0];
  if (!issue) return undefined;
  const where = lottiePath(issue.path);
  // A header field's message already names it ("fr (frame rate) must be …").
  return where && !issue.message.startsWith(`${where} `) ? `${where}: ${issue.message}` : issue.message;
}
