/**
 * ST-132: a shot marked `shortOpener` is checked mechanically by validation – it starts on a hook line or word, in the
 * song, with a hard cut, and shows that line from its first frame. The subject size is the art director's call.
 */
import { describe, expect, it } from "vitest";
import {
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  resolveStoryboard,
  type Timing,
} from "@coreslopper/core";

const style = StyleBibleSchema.parse({
  name: "office",
  palette: { background: "#101010", text: "#ffffff" },
  typography: { body: { family: "Inter", weight: 400 } },
});
const characters = CharacterBibleSchema.parse({ version: 1, characters: [] });

const timing: Timing = {
  version: 1,
  audio: { path: "audio/song.wav", duration: 20, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 10, values: [0] },
  sections: [
    {
      id: "chorus_1",
      label: "chorus",
      start: 0,
      end: 10,
      confidence: 1,
      sources: [],
    },
    {
      id: "outro",
      label: "outro",
      start: 10,
      end: 20,
      confidence: 1,
      sources: [],
    },
  ],
  lines: [
    {
      id: "l24",
      section: "chorus_1",
      start: 4,
      end: 7,
      text: "It works on my machine",
      words: [
        { text: "It", start: 4, end: 4.5 },
        { text: "works", start: 4.5, end: 5 },
      ],
    },
    {
      id: "l30",
      section: "outro",
      start: 12,
      end: 15,
      text: "Credits roll",
      words: [],
    },
  ],
  meta: { generator: "test" },
};

function shotOf(
  id: string,
  start: Record<string, unknown>,
  end: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    section: "chorus_1",
    start,
    end,
    source: "motion",
    description: id,
    motion: { component: "TitleCard" },
    ...extra,
  };
}

const section = { type: "section", id: "chorus_1", edge: "start" };
const line = (id: string) => ({ type: "line", id, edge: "start" });

/** shot-001 fills 0–4 s, the opener shot-012 plays 4–10 s, then the outro. */
function storyboard(opener: Record<string, unknown>, songSeconds?: number) {
  const shots = [
    shotOf("shot-001", section, line("l24")),
    {
      ...shotOf(
        "shot-012",
        line("l24"),
        { type: "time", seconds: 10 },
        { shortOpener: true, text: "It works on my machine" },
      ),
      ...opener,
    },
    shotOf(
      "shot-013",
      { type: "section", id: "outro", edge: "start" },
      { type: "section", id: "outro", edge: "end" },
    ),
  ];
  return () =>
    resolveStoryboard(
      StoryboardSchema.parse({ version: 1, shots }),
      timing,
      style,
      characters,
      30,
      1,
      songSeconds ? { songSeconds } : {},
    );
}

function message(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).message;
  }
  throw new Error("expected a ValidationError");
}

describe("Short opener validation", () => {
  it("ST-132: A marked shot on its hook line validates", () => {
    expect(storyboard({})().shots).toHaveLength(3);
    expect(
      storyboard({
        start: {
          type: "word",
          line: "l24",
          index: 0,
          edge: "start",
          offset: 0,
        },
      })().shots,
    ).toHaveLength(3);
    expect(storyboard({ text: "works ON my (machine)" })().shots).toHaveLength(
      3,
    );
    expect(
      storyboard({
        motion: { component: "KineticLyrics", props: { preset: "punch" } },
      })().shots,
    ).toHaveLength(3);
  });

  it("ST-132: An opener that starts on a section is refused", () => {
    expect(
      message(
        storyboard({ start: section, end: { type: "time", seconds: 10 } }),
      ),
    ).toContain(
      'Short opener "shot-012" must start on a line or word start without an offset; its start is section chorus_1 start.',
    );
    expect(
      message(
        storyboard({
          start: { type: "line", id: "l24", edge: "start", offset: 0.5 },
        }),
      ),
    ).toContain("without an offset");
    expect(
      message(storyboard({ start: { type: "line", id: "l24", edge: "end" } })),
    ).toContain("without an offset");
  });

  it("ST-132: An opener that does not show its hook line is refused", () => {
    expect(message(storyboard({ text: "Everything is fine" }))).toContain(
      'Short opener "shot-012" must show its hook line "It works on my machine"; its text is Everything is fine.',
    );
    expect(message(storyboard({ text: undefined }))).toContain(
      "its text is missing.",
    );
    expect(message(storyboard({ text: "   " }))).toContain(
      "its text is missing.",
    );
    expect(message(storyboard({ text: "chin" }))).toContain(
      "must show its hook line",
    );
    expect(message(storyboard({ text: "ork on" }))).toContain(
      "must show its hook line",
    );
    expect(
      message(
        storyboard({
          text: "machine my",
          motion: { component: "KineticLyrics", props: { preset: "punch" } },
        }),
      ),
    ).toContain("must show its hook line");
  });

  it("ST-132: An opener that fades in is refused", () => {
    expect(
      message(storyboard({ transition: { type: "dissolve", duration: 0.5 } })),
    ).toContain(
      'Short opener "shot-012" must start with a hard cut; its transition is dissolve.',
    );
  });

  it("a cut with a duration is no hard cut", () => {
    expect(
      message(storyboard({ transition: { type: "cut", duration: 0.5 } })),
    ).toContain("its transition is a cut of 0.5 s.");
  });

  it("a line of the post-credits scene is no opener", () => {
    const outro = {
      start: line("l30"),
      section: "outro",
      text: "Credits roll",
    };
    const run = () =>
      resolveStoryboard(
        StoryboardSchema.parse({
          version: 1,
          shots: [
            shotOf("shot-001", section, {
              type: "section",
              id: "chorus_1",
              edge: "end",
            }),
            shotOf(
              "shot-002",
              { type: "section", id: "outro", edge: "start" },
              line("l30"),
            ),
            {
              ...shotOf(
                "shot-003",
                line("l30"),
                { type: "section", id: "outro", edge: "end" },
                { shortOpener: true },
              ),
              ...outro,
            },
          ],
        }),
        timing,
        style,
        characters,
        30,
        1,
        { songSeconds: 11 },
      );
    expect(message(run)).toContain(
      'Short opener "shot-003" lies in the post-credits scene; a Short is song only.',
    );
  });
});
