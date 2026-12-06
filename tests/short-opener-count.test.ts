/**
 * ST-133: a project that cuts Shorts and is released publicly marks three Short openers on three different lines –
 * a failure while the storyboard stage is not done, a warning once it is.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { loadProject, saveState } from "@coreslopper/core";
import { createProject } from "../packages/cli/src/new-project.ts";
import { validateProject } from "../packages/cli/src/validate.ts";
import {
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  cutsShorts,
  shortOpenerPolicy,
  resolveStoryboard,
  type Timing,
} from "@coreslopper/core";

const style = StyleBibleSchema.parse({
  name: "office",
  palette: { background: "#101010", text: "#ffffff" },
  typography: { body: { family: "Inter", weight: 400 } },
});
const characters = CharacterBibleSchema.parse({ version: 1, characters: [] });

const lineIds = ["l8", "l24", "l40"];
const timing: Timing = {
  version: 1,
  audio: { path: "audio/song.wav", duration: 30, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 10, values: [0] },
  sections: [{ id: "verse", label: "verse", start: 0, end: 30, confidence: 1, sources: [] }],
  lines: lineIds.map((id, index) => ({
    id,
    section: "verse",
    start: index * 10,
    end: index * 10 + 8,
    text: `Hook ${id}`,
    words: [
      { text: "Hook", start: index * 10, end: index * 10 + 2 },
      { text: id, start: index * 10 + 2, end: index * 10 + 8 },
    ],
  })),
  meta: { generator: "test" },
};

/** Three shots, one per line; `openers` names the lines whose shot is marked. */
function resolve(openers: string[], shortOpeners?: "fail" | "warn") {
  return resolveFrom(shotsOf(openers), shortOpeners);
}

function shotsOf(openers: string[]) {
  return lineIds.map((id, index) => ({
    id: `shot-00${index + 1}`,
    section: "verse",
    start: { type: "line", id, edge: "start" },
    end: index === 2 ? { type: "time", seconds: 30 } : { type: "line", id: lineIds[index + 1], edge: "start" },
    source: "motion",
    description: id,
    motion: { component: "TitleCard" },
    ...(openers.includes(id) ? { shortOpener: true, text: `Hook ${id}` } : {}),
  }));
}

function resolveFrom(shots: unknown[], shortOpeners?: "fail" | "warn") {
  return resolveStoryboard(
    StoryboardSchema.parse({ version: 1, shots }),
    timing,
    style,
    characters,
    30,
    1,
    shortOpeners ? { shortOpeners } : {},
  );
}

const needMore = (n: number, m: number) =>
  `The storyboard marks ${n} Short openers on ${m} lines; a project that cuts Shorts needs 3 on 3 different lines (shortOpener: true).`;

describe("The count of Short openers", () => {
  it("three openers on three lines count as enough", () => {
    const resolved = resolve(["l8", "l24", "l40"], "fail");
    expect(resolved.warnings.filter((w) => w.includes("Short openers"))).toEqual([]);
  });

  it("fewer openers fail, and two openers on one line count as one line", () => {
    expect(() => resolve(["l8", "l24"], "fail")).toThrow(new ValidationError(needMore(2, 2)).message);
    expect(() => resolve(["l8"], "fail")).toThrow(needMore(1, 1));
  });

  it("two openers on one line count once: n differs from m", () => {
    // Two openers on l8: the shot of the whole line, then one starting on its second word.
    const [first, ...rest] = shotsOf([]);
    const shots = [
      { ...first, end: { type: "word", line: "l8", index: 1, edge: "start", offset: 0 }, shortOpener: true, text: "Hook l8" },
      { ...first, id: "shot-004", start: { type: "word", line: "l8", index: 1, edge: "start", offset: 0 }, end: { type: "line", id: "l24", edge: "start" }, shortOpener: true, text: "Hook l8" },
      ...rest,
    ];
    expect(() => resolveFrom(shots, "fail")).toThrow(needMore(2, 1));
  });

  it("a policy of warn reports the same text", () => {
    const resolved = resolve([], "warn");
    expect(resolved.warnings).toContain(needMore(0, 0));
  });

  it("no policy means no check", () => {
    const resolved = resolve([]);
    expect(resolved.warnings.filter((w) => w.includes("Short openers"))).toEqual([]);
  });
});

describe("Who needs openers", () => {
  const upright = { width: 1080, height: 1920, aspect: "9:16" };
  const wide = { width: 1920, height: 1080, aspect: "16:9" };
  const config = (extra: Record<string, unknown>) =>
    ({ kind: "music-video", formats: { master: wide, derivatives: [upright] }, ...extra }) as never;

  it("a public music video or a long episode with a 9:16 format cuts Shorts", () => {
    expect(cutsShorts(config({}), 200)).toBe(true);
    expect(cutsShorts(config({ kind: "episode" }), 200)).toBe(true);
  });

  it("a meme, a short episode, a posted vertical version and a project without 9:16 cut none", () => {
    expect(cutsShorts(config({ kind: "meme" }), 20)).toBe(false);
    expect(cutsShorts(config({ kind: "episode" }), 120)).toBe(false);
    expect(cutsShorts({ kind: "episode", formats: { master: upright, derivatives: [] } } as never, 120)).toBe(false);
    expect(cutsShorts({ kind: "music-video", formats: { master: wide, derivatives: [] } } as never, 200)).toBe(false);
  });

  it("an internal project and a demo are exempt", () => {
    expect(cutsShorts(config({ distribution: "internal" }), 200)).toBe(false);
    expect(cutsShorts(config({ demo: true }), 200)).toBe(false);
  });

  it("fails until the storyboard stage is done, then warns", () => {
    const needs = config({});
    const exempt = config({ distribution: "internal" });
    for (const status of ["pending", "running", "failed", undefined] as const) expect(shortOpenerPolicy(needs, 200, status)).toBe("fail");
    expect(shortOpenerPolicy(needs, 200, "done")).toBe("warn");
    expect(shortOpenerPolicy(exempt, 200, "running")).toBeUndefined();
  });
});

// The scenarios, through the stage runner's entry point: validateProject on a project in a temp directory.
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const hookLines = ["l8", "l24", "l40"];

/** A public music video "neon-rain" with a 9:16 derivative, three hook lines and the storyboard `marked` on them. */
async function neonRain(options: { marked: string[]; stage: "running" | "done"; internal?: boolean }): Promise<string> {
  const workspace = await mkdtemp(join(tmpdir(), "coreslopper-short-openers-"));
  temporary.push(workspace);
  for (const folder of ["config", "templates"]) await cp(join(process.cwd(), folder), join(workspace, folder), { recursive: true });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const projectDir = await createProject({ root: workspace, slug: "neon-rain", budget: 10, ...(options.internal ? { distribution: "internal" as const } : {}) });
  vi.restoreAllMocks();

  const config = parse(await readFile(join(projectDir, "project.yaml"), "utf8")) as { formats: { master: unknown; derivatives: unknown[] } };
  config.formats.derivatives = [{ aspect: "9:16", width: 1080, height: 1920, fps: 30 }];
  await writeFile(join(projectDir, "project.yaml"), stringify(config), "utf8");

  const duration = 48;
  const fileTiming: Timing = {
    ...timing,
    audio: { path: "audio/song.wav", duration, sampleRate: 48_000 },
    sections: [{ id: "verse", label: "verse", start: 0, end: duration, confidence: 1, sources: [] }],
    lines: hookLines.map((id, index) => ({ id, section: "verse", start: index * 16, end: index * 16 + 8, text: `Hook ${id}`, words: [] })),
  };
  await writeFile(join(projectDir, "timing.json"), JSON.stringify(fileTiming), "utf8");
  await writeFile(join(projectDir, "style.yaml"), stringify(style), "utf8");
  await writeFile(join(projectDir, "characters.yaml"), stringify(characters), "utf8");
  const shots = hookLines.map((id, index) => ({
    id: `shot-00${index + 1}`,
    section: "verse",
    start: index === 0 ? { type: "time", seconds: 0 } : { type: "line", id, edge: "start" },
    end: index === 2 ? { type: "time", seconds: duration } : { type: "line", id: hookLines[index + 1], edge: "start" },
    source: "motion",
    description: id,
    motion: { component: "TitleCard" },
    ...(options.marked.includes(id)
      ? { start: { type: "line", id, edge: "start" }, shortOpener: true, text: `Hook ${id}` }
      : {}),
  }));
  await writeFile(join(projectDir, "storyboard.yaml"), stringify({ version: 1, shots }), "utf8");

  const project = await loadProject(projectDir);
  project.state.stages.storyboard = { status: options.stage, outputs: [], attempts: 1 };
  await saveState(project.paths.state, project.state);
  return projectDir;
}

const openerWarnings = (warnings: string[]) => warnings.filter((warning) => warning.includes("Short openers"));

describe("Three Short openers, through the stage runner", () => {
  it("ST-133: Three openers on three lines validate", async () => {
    const projectDir = await neonRain({ marked: ["l8", "l24", "l40"], stage: "running" });
    const { resolved } = await validateProject(projectDir, { write: false });
    expect(openerWarnings(resolved.warnings)).toEqual([]);
  });

  it("ST-133: Fewer openers fail while the storyboard is being written", async () => {
    const projectDir = await neonRain({ marked: ["l8", "l24"], stage: "running" });
    await expect(validateProject(projectDir, { write: false })).rejects.toThrow(needMore(2, 2));
  });

  it("ST-133: A finished storyboard only warns", async () => {
    const projectDir = await neonRain({ marked: [], stage: "done" });
    const { resolved } = await validateProject(projectDir, { write: false });
    expect(openerWarnings(resolved.warnings)).toEqual([needMore(0, 0)]);
  });

  it("ST-133: An internal project needs no opener", async () => {
    const projectDir = await neonRain({ marked: [], stage: "running", internal: true });
    const { project, resolved } = await validateProject(projectDir, { write: false });
    expect(project.config.distribution).toBe("internal");
    expect(openerWarnings(resolved.warnings)).toEqual([]);
  });
});
