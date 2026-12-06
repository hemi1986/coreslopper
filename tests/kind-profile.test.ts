import { describe, expect, it } from 'vitest';
import {
  EPISODE_STAGES,
  MEME_MAX_SECONDS,
  MEME_STAGES,
  MUSIC_VIDEO_STAGES,
  ProjectKindSchema,
  isScriptedKind,
  kindProfile,
  projectAudioPath,
  stagesFor,
  subtitleLanguage,
} from '../packages/core/src/index.js';

describe('kind profile (ADR 0067)', () => {
  it('a music video is song-toned, owns its canon, has no subtitles and no limit', () => {
    expect(kindProfile('music-video')).toEqual({
      stages: MUSIC_VIDEO_STAGES,
      toneSource: 'song',
      canon: 'own',
      subtitleDefault: 'off',
      maxSeconds: undefined,
      releaseForm: 'music-video',
    });
    expect(projectAudioPath({ kind: 'music-video' })).toBe('audio/song.wav');
    expect(subtitleLanguage({ kind: 'music-video' })).toBe('off');
    expect(isScriptedKind('music-video')).toBe(false);
  });

  it('an episode is script-toned, uses the series canon, has English subtitles and no limit', () => {
    expect(kindProfile('episode')).toEqual({
      stages: EPISODE_STAGES,
      toneSource: 'script',
      canon: 'series',
      subtitleDefault: 'en',
      maxSeconds: undefined,
      releaseForm: 'episode',
    });
    expect(projectAudioPath({ kind: 'episode' })).toBe('audio/episode.wav');
    expect(subtitleLanguage({ kind: 'episode' })).toBe('en');
    expect(stagesFor('episode').map((s) => s.id)).toEqual(EPISODE_STAGES.map((s) => s.id));
  });

  it('a meme is script-toned, owns its canon, has spoken subtitles and a 30 second limit', () => {
    expect(kindProfile('meme')).toEqual({
      stages: MEME_STAGES,
      toneSource: 'script',
      canon: 'own',
      subtitleDefault: 'spoken',
      maxSeconds: MEME_MAX_SECONDS,
      releaseForm: 'meme',
    });
    expect(MEME_MAX_SECONDS).toBe(30);
    expect(projectAudioPath({ kind: 'meme' })).toBe('audio/episode.wav');
    expect(subtitleLanguage({ kind: 'meme' })).toBe('spoken');
    expect(isScriptedKind('meme')).toBe(true);
  });

  it('every project kind has a profile', () => {
    for (const kind of ProjectKindSchema.options) {
      const profile = kindProfile(kind);
      expect(profile, kind).toBeDefined();
      expect(profile.stages.length, kind).toBeGreaterThan(0);
    }
  });

  it('a missing kind resolves to the music-video profile', () => {
    expect(kindProfile(undefined)).toBe(kindProfile('music-video'));
    expect(stagesFor(undefined)).toBe(MUSIC_VIDEO_STAGES);
    expect(projectAudioPath({} as Parameters<typeof projectAudioPath>[0])).toBe('audio/song.wav');
    expect(subtitleLanguage({} as Parameters<typeof subtitleLanguage>[0])).toBe('off');
  });

  it('an explicit subtitles setting wins over the kind default', () => {
    expect(subtitleLanguage({ kind: 'meme', subtitles: 'off' })).toBe('off');
  });
});
