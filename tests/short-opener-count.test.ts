/**
 * ST-133: a project that cuts Shorts and is released publicly marks three Short openers on three different lines –
 * a failure while the storyboard stage is not done, a warning once it is.
 */
import { describe, expect, it } from "vitest";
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
    words: [],
  })),
  meta: { generator: "test" },
};

/** Three shots, one per line; `openers` names the lines whose shot is marked. */
function resolve(openers: string[], shortOpeners?: "fail" | "warn") {
  const shots = lineIds.map((id, index) => ({
    id: `shot-00${index + 1}`,
    section: "verse",
    start: { type: "line", id, edge: "start" },
    end: index === 2 ? { type: "time", seconds: 30 } : { type: "line", id: lineIds[index + 1], edge: "start" },
    source: "motion",
    description: id,
    motion: { component: "TitleCard" },
    ...(openers.includes(id) ? { shortOpener: true, text: `Hook ${id}` } : {}),
  }));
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

describe("Three Short openers", () => {
  it("ST-133: Three openers on three lines validate", () => {
    const resolved = resolve(["l8", "l24", "l40"], "fail");
    expect(resolved.warnings.filter((w) => w.includes("Short openers"))).toEqual([]);
  });

  it("ST-133: Fewer openers fail while the storyboard is being written", () => {
    expect(() => resolve(["l8", "l24"], "fail")).toThrow(new ValidationError(needMore(2, 2)).message);
    // Two openers on one line count as one line.
    expect(() => resolve(["l8"], "fail")).toThrow(needMore(1, 1));
  });

  it("ST-133: A finished storyboard only warns", () => {
    const resolved = resolve([], "warn");
    expect(resolved.warnings).toContain(needMore(0, 0));
  });

  it("ST-133: An internal project needs no opener", () => {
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
    for (const status of ["pending", "running", "failed", undefined]) expect(shortOpenerPolicy(needs, 200, status)).toBe("fail");
    expect(shortOpenerPolicy(needs, 200, "done")).toBe("warn");
    expect(shortOpenerPolicy(exempt, 200, "running")).toBeUndefined();
  });
});
