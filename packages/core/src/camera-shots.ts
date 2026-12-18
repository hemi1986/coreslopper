/**
 * The **Shot Library** of the workspace's camera shots (ADR 0072, ST-211): one entry per recipe the vendored
 * `h3-camera-shots` skill ships in `workspace/.claude/skills/h3-camera-shots/shots/`. `tests/camera-shots.test.ts`
 * keeps this catalog in step with the `Machine-readable` block of every vendored shot file.
 *
 * `bullet-time` is not in the catalog: the library records it as a shot that cannot be done.
 */

export interface CameraShot {
  /** The slug a storyboard shot names in `cameraShot`, and the name of its recipe file. */
  slug: string;
  /** The shot's name as the recipe's `Machine-readable` block gives it. */
  name: string;
  /** Clip length in frames at 24 fps: 124 (about 5.2 s) for a single move, 192 (8 s) for three phases. */
  frames: 124 | 192;
  /** How many subjects the shot puts on screen. */
  subjects: number;
  /** A crash zoom H3 stretches over about two seconds; `generate` ramps it to three frames after the render. */
  crashZoom: boolean;
  /** The bench of ST-219 showed the shot on Pika H3 Flex reference-to-video as its graph ships (ST-242). */
  benchedOnPika?: true;
}

/** Every camera shot the shot library can do, by slug, from the pinned `h3-camera-shots` skill. */
export const CAMERA_SHOTS: readonly CameraShot[] = [
  { slug: 'aerial-pullback', name: 'aerial pullback', frames: 124, subjects: 1, crashZoom: false, benchedOnPika: true },
  { slug: 'crane-down', name: 'crane down', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'crane-rise', name: 'crane rise over the head', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'crash-zoom-in', name: 'crash zoom in', frames: 124, subjects: 1, crashZoom: true, benchedOnPika: true },
  { slug: 'crash-zoom-out', name: 'crash zoom out', frames: 124, subjects: 1, crashZoom: true },
  { slug: 'cutaway-montage', name: 'cut-away montage', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'dolly-zoom', name: 'dolly zoom', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'dolly-zoom-telephoto', name: 'dolly zoom, telephoto direction', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'dutch-angle', name: 'dutch angle', frames: 124, subjects: 1, crashZoom: false, benchedOnPika: true },
  { slug: 'eyes-in', name: 'eyes in', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'fisheye', name: 'fisheye close-up', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'fpv-drone', name: 'racing-drone dive', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'handheld', name: 'handheld tracking shot', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'hero-spin', name: 'hero spin', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'jib-up', name: 'jib up', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'low-angle-hero', name: 'low-angle hero shot', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'orbit-360', name: '360 orbit', frames: 124, subjects: 1, crashZoom: false, benchedOnPika: true },
  { slug: 'overhead-swing', name: 'swing down from overhead', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'pov', name: 'POV shot', frames: 192, subjects: 1, crashZoom: false },
  { slug: 'rack-focus', name: 'rack focus', frames: 124, subjects: 3, crashZoom: false },
  { slug: 'rooftop-swing', name: 'rooftop swing', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'slow-pan-reveal', name: 'slow pan reveal', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'snorricam', name: 'snorricam shot', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'split-screen', name: 'three-panel split screen', frames: 192, subjects: 1, crashZoom: false },
  { slug: 'super-dolly-in', name: 'super dolly in', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'tilt-up-reveal', name: 'tilt up reveal', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'time-lapse', name: 'time-lapse crowd', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'walk-past-camera', name: 'walk-past shot', frames: 124, subjects: 1, crashZoom: false },
  { slug: 'whip-pan', name: 'whip pan', frames: 124, subjects: 2, crashZoom: false, benchedOnPika: true },
  { slug: 'yoyo-zoom', name: 'yo-yo zoom', frames: 192, subjects: 1, crashZoom: false },
];

const BY_SLUG = new Map(CAMERA_SHOTS.map((shot) => [shot.slug, shot]));

/** The camera shot with this slug, or `undefined` when the library does not have it. */
export function cameraShot(slug: string): CameraShot | undefined {
  return BY_SLUG.get(slug);
}
