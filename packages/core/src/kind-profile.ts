import type { ProjectKind } from './schema.js';
import { EPISODE_STAGES, MEME_MAX_SECONDS, MEME_STAGES, MUSIC_VIDEO_STAGES, type StageDefinition } from './state.js';

/**
 * The one table entry that describes a project kind (ADR 0067). Code asks the
 * profile for a property and never asks which kind a project is; a query that
 * fits no property stays a named check.
 */
export interface KindProfile {
  /** The kind's base stage list (a music video's post-credits stages are added by `stagesFor`). */
  stages: StageDefinition[];
  /** Where the project's tone comes from: the song, or the script. */
  toneSource: 'song' | 'script';
  /** Whose canon (style, characters, sets) the project uses: its own, its series', or none. */
  canon: 'own' | 'series' | 'none';
  /** What the subtitles show when the project does not set `subtitles`. */
  subtitleDefault: 'off' | 'en' | 'spoken';
  /** The length limit in seconds, or none. */
  maxSeconds: number | undefined;
  /** The base release shape; `short-episode` stays derived from length and format. */
  releaseForm: 'music-video' | 'episode' | 'meme';
}

// Built on first use: the stage lists live in state.ts, which reads this table.
let profiles: Record<ProjectKind, KindProfile> | undefined;

function table(): Record<ProjectKind, KindProfile> {
  profiles ??= {
    'music-video': {
      stages: MUSIC_VIDEO_STAGES,
      toneSource: 'song',
      canon: 'own',
      subtitleDefault: 'off',
      maxSeconds: undefined,
      releaseForm: 'music-video',
    },
    episode: {
      stages: EPISODE_STAGES,
      toneSource: 'script',
      canon: 'series',
      subtitleDefault: 'en',
      maxSeconds: undefined,
      releaseForm: 'episode',
    },
    meme: {
      stages: MEME_STAGES,
      toneSource: 'script',
      canon: 'own',
      subtitleDefault: 'spoken',
      maxSeconds: MEME_MAX_SECONDS,
      releaseForm: 'meme',
    },
  };
  return profiles;
}

/** The profile of a kind. A missing kind means `music-video`. */
export function kindProfile(kind: ProjectKind | undefined): KindProfile {
  return table()[kind ?? 'music-video'];
}
