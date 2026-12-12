/**
 * ST-153: a storyboard plans the motion components the assets stage still has to build. A shot may name a planned
 * component while the assets stage of state.json is not done; once it is done, a planned component that is still not
 * in the motion registry is refused.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import {
  BUILTIN_MOTION,
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  defineMotionManifest,
  loadProject,
  localRenderValues,
  mergeMotionRegistry,
  resolveStoryboard,
  saveState,
  type MotionManifest,
  type Timing,
} from "@coreslopper/core";
import { z } from "zod";
import { createProject } from "../packages/cli/src/new-project.ts";
import { validateProject } from "../packages/cli/src/validate.ts";

const style = StyleBibleSchema.parse({
  name: "planned",
  palette: { background: "#101010", text: "#ffffff" },
  typography: { body: { family: "Inter", weight: 400 } },
});
const characters = CharacterBibleSchema.parse({ version: 1, characters: [] });

const timing: Timing = {
  version: 1,
  audio: { path: "audio/song.wav", duration: 8, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 10, values: [0] },
  sections: [{ id: "verse", label: "verse", start: 0, end: 8, confidence: 1, sources: [] }],
  lines: [],
  meta: { generator: "test" },
};

const tower = { name: "TowerCollapse", purpose: "The tower falls apart beat by beat.", craft: "anidoodle/woodcut" };

/** One shot "shot-004" over the whole track; `shot` overrides its fields. */
function shotOf(shot: Record<string, unknown>) {
  return {
    id: "shot-004",
    section: "verse",
    start: { type: "time", seconds: 0 },
    end: { type: "time", seconds: 8 },
    source: "motion",
    description: "the tower",
    motion: { component: "TowerCollapse" },
    ...shot,
  };
}

function storyboardOf(shot: Record<string, unknown>, components?: unknown[]) {
  return { version: 1, ...(components ? { components } : {}), shots: [shotOf(shot)] };
}

function resolve(storyboard: unknown, context: { assetsPending?: boolean; motion?: MotionManifest } = {}) {
  return resolveStoryboard(StoryboardSchema.parse(storyboard), timing, style, characters, 30, 1, context);
}

const notBuilt = 'Motion shot "shot-004" uses planned component "TowerCollapse", which is not built yet (the assets stage is done).';

// The scenarios, through the stage runner's entry point: validateProject on a project in a temp directory.
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** An internal music video whose storyboard is `storyboard` and whose assets stage is `assets`. */
async function project(storyboard: unknown, assets: "running" | "done" | "skipped"): Promise<string> {
  const workspace = await mkdtemp(join(tmpdir(), "coreslopper-planned-components-"));
  temporary.push(workspace);
  for (const folder of ["config", "templates"]) await cp(join(process.cwd(), folder), join(workspace, folder), { recursive: true });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const projectDir = await createProject({ root: workspace, slug: "tower", budget: 10, distribution: "internal" });
  vi.restoreAllMocks();
  const config = parse(await readFile(join(projectDir, "project.yaml"), "utf8")) as { formats: { derivatives: unknown[] } };
  config.formats.derivatives = [];
  await writeFile(join(projectDir, "project.yaml"), stringify(config), "utf8");
  await writeFile(join(projectDir, "timing.json"), JSON.stringify(timing), "utf8");
  await writeFile(join(projectDir, "style.yaml"), stringify(style), "utf8");
  await writeFile(join(projectDir, "characters.yaml"), stringify(characters), "utf8");
  await writeFile(join(projectDir, "storyboard.yaml"), stringify(storyboard), "utf8");
  const loaded = await loadProject(projectDir);
  loaded.state.stages.assets = { status: assets, outputs: [], attempts: 1 };
  await saveState(loaded.paths.state, loaded.state);
  return projectDir;
}

describe("Planned motion components, through the stage runner", () => {
  it("ST-153: A shot may name a planned component before the assets stage is done", async () => {
    const projectDir = await project(storyboardOf({}, [tower]), "running");
    const { resolved } = await validateProject(projectDir, { write: false });
    expect(resolved.shots.map((shot) => shot.motion?.component)).toEqual(["TowerCollapse"]);
  });

  it("ST-153: A planned component that was never built is refused after the assets stage", async () => {
    const projectDir = await project(storyboardOf({}, [tower]), "done");
    await expect(validateProject(projectDir, { write: false })).rejects.toThrow(notBuilt);
  });

  it("refuses a planned component that was never built once the assets stage was skipped", async () => {
    const projectDir = await project(storyboardOf({}, [tower]), "skipped");
    await expect(validateProject(projectDir, { write: false })).rejects.toThrow(notBuilt);
  });

  it("warns about a planned component that is not built yet while the assets stage is running", async () => {
    const projectDir = await project(storyboardOf({}, [tower]), "running");
    const { resolved } = await validateProject(projectDir, { write: false });
    expect(resolved.warnings).toContain(
      'Motion shot "shot-004" uses planned component "TowerCollapse", which is not built yet; a render before the assets stage is done draws a stand-in for it.',
    );
  });

  it("ST-153: A name that is neither registered nor planned stays unknown", async () => {
    const projectDir = await project(storyboardOf({}), "running");
    await expect(validateProject(projectDir, { write: false })).rejects.toThrow(
      'Motion shot "shot-004" uses unknown component "TowerCollapse"',
    );
  });

  it("ST-153: A planned name equal to a built-in component is refused", async () => {
    const storyboard = storyboardOf({ motion: { component: "TitleCard" } }, [{ name: "KineticLyrics", purpose: "Lyrics that move." }]);
    const projectDir = await project(storyboard, "running");
    await expect(validateProject(projectDir, { write: false })).rejects.toThrow(
      'components.0.name: "KineticLyrics" is a built-in motion component',
    );
  });
});

describe("Planned motion components, as a storyboard rule", () => {
  const local = mergeMotionRegistry(
    BUILTIN_MOTION,
    defineMotionManifest({
      TowerCollapse: { props: z.strictObject({ floors: z.number() }) },
      Stamp: { overlay: true, props: z.strictObject({ word: z.string() }) },
    }),
  );

  it("refuses a planned component unless the caller says the assets stage is not done", () => {
    expect(() => resolve(storyboardOf({}, [tower]))).toThrow(notBuilt);
    expect(resolve(storyboardOf({}, [tower]), { assetsPending: true }).shots).toHaveLength(1);
  });

  it("does not check the props of a planned component before it is registered", () => {
    const shot = { motion: { component: "TowerCollapse", local: { anything: true } } };
    expect(resolve(storyboardOf(shot, [tower]), { assetsPending: true }).shots).toHaveLength(1);
  });

  it("takes a planned name equal to a local component as built, and checks its props", () => {
    const shot = { motion: { component: "TowerCollapse", local: { floors: 3 } } };
    expect(resolve(storyboardOf(shot, [tower]), { motion: local }).shots).toHaveLength(1);
    const wrong = { motion: { component: "TowerCollapse", local: { floors: "three" } } };
    expect(() => resolve(storyboardOf(wrong, [tower]), { motion: local })).toThrow(/motion\.local\.floors/);
  });

  it("lets a motion layer of a mixed shot name a planned component, until the assets stage is done", () => {
    const shot = {
      source: "mixed",
      motion: { component: "TitleCard" },
      layers: [
        { type: "footage", asset: "assets/plate.mp4" },
        { type: "motion", component: "TowerCollapse" },
      ],
    };
    expect(resolve(storyboardOf(shot, [tower]), { assetsPending: true }).shots).toHaveLength(1);
    expect(() => resolve(storyboardOf(shot, [tower]))).toThrow(
      'Mixed shot "shot-004" layer 1 uses planned component "TowerCollapse", which is not built yet (the assets stage is done).',
    );
  });

  it("lets an overlay entry name a planned component, until the assets stage is done", () => {
    const shot = { motion: { component: "TitleCard", props: { overlay: [{ component: "StampBurst", props: { any: 1 } }] } } };
    const planned = [{ name: "StampBurst", purpose: "A stamp lands on the frame." }];
    expect(resolve(storyboardOf(shot, planned), { assetsPending: true }).warnings).toContain(
      'Shot "shot-004" motion.props.overlay.0 uses planned component "StampBurst", which is not built yet; a render before the assets stage is done leaves the overlay out.',
    );
    expect(() => resolve(storyboardOf(shot, planned))).toThrow(
      'Shot "shot-004" motion.props.overlay.0 uses planned component "StampBurst", which is not built yet (the assets stage is done).',
    );
    expect(() => resolve(storyboardOf(shot))).toThrow(/component must be one of .*; got "StampBurst"/);
  });

  it("refuses a planned name that differs from a built-in one in case only, and a name planned twice", () => {
    expect(() => resolve(storyboardOf({ motion: { component: "TitleCard" } }, [{ name: "Titlecard", purpose: "A card." }]), { assetsPending: true }))
      .toThrow('components.0.name: "Titlecard" is a built-in motion component');
    expect(() => resolve(storyboardOf({}, [tower, { ...tower, purpose: "Again." }]), { assetsPending: true }))
      .toThrow('components.1.name: "TowerCollapse" is planned twice');
    expect(() => resolve(storyboardOf({}, [tower, { name: "Towercollapse", purpose: "Again." }]), { assetsPending: true }))
      .toThrow('components.1.name: "Towercollapse" is planned twice');
  });

  it("hands the render no local values for a planned component that is not registered yet", () => {
    const { shots } = resolve(storyboardOf({ motion: { component: "TowerCollapse", local: { floors: 3 } } }, [tower]), { assetsPending: true });
    const values = localRenderValues(shots, local, {}, (file) => `/${file}`);
    expect(values.shots).toHaveLength(1);
    expect(values.localProps).toEqual({ "shot-004": { TowerCollapse: { floors: 3 } } });
    const unbuilt = localRenderValues(shots, BUILTIN_MOTION, {}, (file) => `/${file}`);
    expect(unbuilt.shots).toEqual(shots);
    expect(unbuilt.localProps).toBeUndefined();
  });

  it("checks the shape of a planned component: a PascalCase name, one purpose, a craft of <source>/<style>", () => {
    const parses = (component: unknown) => StoryboardSchema.safeParse(storyboardOf({}, [component])).success;
    expect(parses(tower)).toBe(true);
    expect(parses({ name: "TowerCollapse", purpose: "Falls." })).toBe(true);
    expect(parses({ name: "towerCollapse", purpose: "Falls." })).toBe(false);
    expect(parses({ name: "TowerCollapse", purpose: "" })).toBe(false);
    expect(parses({ name: "TowerCollapse", purpose: "Falls.", craft: "anidoodle" })).toBe(false);
    expect(parses({ name: "TowerCollapse", purpose: "Falls.", craft: "anidoodle/nope" })).toBe(false);
    expect(parses({ name: "TowerCollapse", purpose: "Falls.", craft: "mg-styles/05-cel-boil" })).toBe(true);
    expect(parses({ name: "TowerCollapse", purpose: "Falls.", extra: 1 })).toBe(false);
  });
});
