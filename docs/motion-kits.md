# Local motion kits

A workspace adds its own motion components in `local/motion/`, without editing a file the workflow ships ([ADR 0065](adr/0065-local-motion-kits.md)). `local/` belongs to the workspace: `update` never reads, writes, removes or reports a file below it, and the workspace's `.gitignore` does not ignore it, so commit it with your projects.

The **motion registry** is the list of known components: the built-in ones (`BUILTIN_MOTION` in `packages/core/src/motion-registry.ts`) and the ones your local manifest names. `validate`, the render and Remotion Studio read only this registry. A complete kit with a 2D component, a 3D component, a data file and an asset prop, and a project that uses them, is in [`tests/fixtures/local-motion-workspace/`](../tests/fixtures/local-motion-workspace/local/motion/manifest.ts).

## The folder

| File | What it holds |
|---|---|
| `local/motion/manifest.ts` | the name, props schema and flags of each component |
| `local/motion/index.ts` | the same names, each with its React component |
| other files | your components, helpers and tests |

`init` writes an example kit from `templates/local-motion/`, unless the folder already has a `local/`: `ExampleCard.tsx`, a title card, and `ExampleCard.test.ts`, which checks that the kit loads into the registry and that the schema refuses a wrong prop. When you rename or remove `ExampleCard`, change its test with it. `npm test` runs every `local/**/*.test.ts`, and `npm run typecheck` covers `local/`.

### The manifest module

`manifest.ts` exports `defineMotionManifest({ … })` by default. `validate` imports it in Node, so it imports only from `@coreslopper/core/browser` and `zod`: no React, and no component.

```ts
import { defineMotionManifest } from '@coreslopper/core/browser';
import { z } from 'zod';

export const scoreCardProps = z.object({ title: z.string().min(1), logo: z.string().optional() });

export default defineMotionManifest({
  ScoreCard: {
    props: scoreCardProps,
    assets: ['logo'],
    dataFiles: { scores: { file: 'scores.yaml', schema: z.object({ rows: z.array(z.string()) }) } },
  },
});
```

### The component module

`index.ts` pairs the same names with their components:

```ts
import { defineMotionComponents } from '../../packages/remotion/src/motion/registry';
import manifest from './manifest';
import { ScoreCard } from './ScoreCard';

export default defineMotionComponents(manifest, { ScoreCard });
```

A component gets `MotionComponentProps` (from the same registry module):

| Prop | What it is |
|---|---|
| `props` | the component's own values (see [Props](#props-motionlocal)) |
| `localData` | the parsed project data files, by key |
| `shot`, `timing`, `style` | the resolved shot, the song's timing, the style bible |
| `energy`, `beatProgress`, `downbeat` | the song at the current frame |
| `width`, `height` | the frame of the rendered format |
| `layer` | drawn above media (a layer of a mixed shot, or an overlay): keep the background transparent |
| `children` | the media a wrapper takes (`wrapsMedia`) |

A component is a pure function of its props and the frame: animate from `useCurrentFrame()` and `useVideoConfig()`, take randomness from `random(seed)`, no clock, no file access. Import from `@coreslopper/core/browser`, `remotion`, `zod` and, for 3D, `@remotion/three`; take `defineMotionComponents` and `MotionComponentProps` from `../../packages/remotion/src/motion/registry`. Other files under `packages/` are internals that an update may change; a 3D component that wants the style bible's postprocessing places `<PostFx {...usePostFx(shot, style, timing)} />` from `../../packages/remotion/src/components/PostFx` in its canvas.

## Manifest options

Every option is optional; a misspelt or unknown one refuses the manifest.

| Option | Effect |
|---|---|
| `props` | a `z.object` schema of the component's props. Without it any value passes |
| `threeD` | the component renders a 3D scene: the render uses software GL at concurrency 1 for the frames of its shots, and `motion.props.postfx` applies to its shot |
| `overlay` | `motion.props.overlay` may name it, to draw it above the shot's picture. It is then no `motion.component` and no motion layer |
| `wrapsMedia` | as a motion layer of a mixed shot it gets the media layers below it (draw order: `zIndex`, then list order) as `children`: `one` stacked as one child, `each` one child per medium. They are not drawn a second time; a higher wrapper gets only what no lower one took |
| `drawsText` | the component shows the shot's `text` itself, so the text overlay is left out, whether it is a motion component or an overlay |
| `staticProps` | props the component always gets; the shot's values override them. The props schema does not check them |
| `assets` | paths into its props that name project files, such as `image` or `clips.*.src` (`*` stands for every item of a list or a map) |
| `dataFiles` | project files the component reads, by key: `{ file, schema, assets? }` |

## Props: `motion.local`

A shot's local components take their props from `motion.local`. `motion.props` belongs to the built-in components: their props and the shot's own keys (`overlay`, `world`, `onTwos`, `frameHold`, `lyrics`, `postfx`, `chimes`) always mean what the built-in kit says.

```yaml
- id: shot-003
  source: motion
  motion:
    component: ScoreCard
    local: { title: Half time, logo: assets/logo.png }
```

- Every local component of a shot reads the same `motion.local`, and each one's schema checks all of it. A `z.object` ignores keys it does not name; a `z.strictObject` refuses the keys of the other components.
- The component gets its `staticProps`, overridden by `motion.local`, as written in the storyboard: the schema checks the values, its defaults and transforms are not applied.
- A **local overlay** is an entry of the `motion.props.overlay` list and reads that entry's `props`, not `motion.local`. Its own schema checks them; the built-in overlays' keys (`box`, `formats`, anchors) mean only what your component makes of them.

```yaml
  motion:
    props:
      overlay:
        - component: ScoreBug
          props: { label: "3:1" }
```

## Data files and asset props

A **data file** is a `.yaml` file in the project folder (a name without folders). `validate` parses every declared data file the project has with its schema, whether or not a shot uses the component, and the components get the parsed value, with the schema's defaults, as `localData.<key>`. A project without the file has no value for the key, so a component handles `undefined`.

An **asset path** (`assets` of a component or of a data file) names a file by its path relative to the project folder. `validate` checks that it exists, and the render replaces it with a public path: load it with `staticFile(...)`, whatever the file's type. A shot's local components share `motion.local`, so a path one of them declares is replaced for all of them.

`validate` refuses an asset value that

- is not a non-empty string,
- is an absolute path or leaves the project folder, or
- names a file that does not exist.

The refusal names the shot, the component and the field, or the data file and the field.

## What refuses a kit

A local component never replaces a built-in one, and a refusal names each clash. `validate` refuses:

- `index.ts` without `manifest.ts`;
- a `manifest.ts` that cannot be loaded or does not export a manifest by default, including a name with surrounding whitespace;
- a local name equal to a built-in name, also when only the case differs. When a later release ships a component under your name, rename yours;
- a data file named `ink-lyrics.yaml`, which is built in;
- a data key that two components declare differently: `localData.<key>` is one value, so both take the same file, the same schema (the same object) and the same asset paths.

The render and Remotion Studio also refuse an `index.ts` that does not name exactly the components of the manifest.

## Start in an existing workspace

`update` brings the template as `templates/local-motion/` and adds nothing below `local/`. Copy it by hand, only when you have no `local/motion/` yet:

```bash
mkdir -p local && cp -R templates/local-motion local/motion
```

The tests and the type check of `local/` need the current `vitest.config.ts` and `tsconfig.json`: if you changed one of them, merge its `.coreslopper-new` copy.

## Move an existing kit

For a workspace that registered its components in the shipped files:

1. Move the components into `local/motion/`, name each in `manifest.ts` with its [flags](#manifest-options) and pair it in `index.ts`. Declare its project files as `dataFiles` and the file paths in its props as `assets`.
2. Take upstream's version of every shipped file you edited for them, so later updates merge cleanly. Local code imports from core and adds no export to it.
3. In every storyboard, rename the keys of your components from `motion.props.X` to `motion.local.X`. The built-in props and the shot's own keys stay in `motion.props`.

   ```yaml
   # before
   motion: { component: ScoreCard, props: { title: Half time } }
   # after
   motion: { component: ScoreCard, local: { title: Half time } }
   ```

4. Write an overlay list of names as a list of entries, and give each overlay its own values in `props`:

   ```yaml
   # before
   motion:
     props:
       overlay: [ScoreBug]
       label: "3:1"
   # after
   motion:
     props:
       overlay:
         - component: ScoreBug
           props: { label: "3:1" }
   ```

5. Run `npm run typecheck`, `npm test` and `npm run cli -- validate projects/<slug>` for each project, then render a still of a shot per component (`npm run cli -- render projects/<slug> --still <frame>`).
