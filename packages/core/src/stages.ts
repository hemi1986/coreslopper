export interface StageDefinition {
  id: string;
  label: string;
  skills: string[];
  outputs: string[];
  mechanical: boolean;
  /**
   * Interactive stages run in the main session with the user (the
   * `new-video`, `new-episode`, or `new-meme` skill), never in an autonomous
   * stage runner.
   */
  interactive: boolean;
}

/** The stages of a music video. */
export const MUSIC_VIDEO_STAGES: StageDefinition[] = [
  {
    id: 'setup',
    label: 'Project setup & song import',
    skills: ['new-video'],
    outputs: ['lyrics.txt', 'song.json', 'audio/song.wav'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'brief',
    label: 'Brief',
    skills: ['grilling', 'video-brief'],
    outputs: ['brief.md'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'treatment',
    label: 'Concept & treatment',
    skills: ['grilling', 'video-treatment'],
    outputs: ['treatment.md'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'audio-analysis',
    label: 'Audio analysis',
    skills: ['audio-analysis'],
    outputs: ['timing.json', 'timing.report.md'],
    mechanical: true,
    interactive: false,
  },
  {
    id: 'style-character',
    label: 'Style & character bible',
    skills: ['style-bible', 'character-bible', 'set-world'],
    outputs: ['style.yaml', 'characters.yaml'],
    mechanical: false,
    interactive: false,
  },
  {
    id: 'storyboard',
    label: 'Storyboard',
    skills: ['storyboard'],
    outputs: ['storyboard.yaml', 'storyboard.md', 'review/contact-sheet.svg'],
    mechanical: false,
    interactive: false,
  },
  {
    id: 'assets',
    label: 'Asset production',
    skills: ['remotion-motion', 'ai-clips', 'footage', 'world-shots'],
    outputs: ['assets/manifest.jsonl'],
    mechanical: false,
    interactive: false,
  },
  {
    id: 'assembly',
    label: 'Assembly',
    skills: ['assembly-render'],
    outputs: ['renders/preview-{master}.mp4'],
    mechanical: true,
    interactive: false,
  },
  {
    id: 'qa-export',
    label: 'QA & export',
    skills: ['video-qa'],
    outputs: ['review/report.md', 'renders/{master}.mp4'],
    mechanical: true,
    interactive: false,
  },
];

/** The music-video stage list; kept for callers written before project kinds. */
export const STAGES = MUSIC_VIDEO_STAGES;

const SHARED_STAGE_IDS = ['storyboard', 'assets'];

/**
 * The stages of a series episode. Its canon (style, characters, sets) belongs
 * to the series, so there is no style-character stage.
 */
export const EPISODE_STAGES: StageDefinition[] = [
  {
    id: 'setup',
    label: 'Episode setup',
    skills: ['new-episode'],
    outputs: ['project.yaml'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'script',
    label: 'Script',
    skills: ['grilling', 'new-episode'],
    outputs: ['script.yaml'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'voice-track',
    label: 'Takes & ambience',
    skills: ['voice-track'],
    outputs: ['takes.json'],
    mechanical: true,
    interactive: false,
  },
  {
    id: 'episode-track',
    label: 'Episode track & timing',
    skills: ['episode-track'],
    outputs: ['timing.json', 'audio/episode.wav'],
    mechanical: true,
    interactive: false,
  },
  ...MUSIC_VIDEO_STAGES.filter((stage) => SHARED_STAGE_IDS.includes(stage.id)),
  {
    id: 'assembly',
    label: 'Assembly',
    skills: ['assembly-render'],
    outputs: ['renders/preview-{master}.mp4'],
    mechanical: true,
    interactive: false,
  },
  {
    id: 'qa-export',
    label: 'QA & export',
    skills: ['video-qa'],
    outputs: ['review/report.md', 'renders/{master}.mp4', 'renders/{slug}.en.srt'],
    mechanical: true,
    interactive: false,
  },
];

export const stageOf = (list: StageDefinition[], id: string): StageDefinition => list.find((stage) => stage.id === id)!;

/**
 * The stages of a meme (ADR 0051): no song and no series. Its style and
 * characters come after the script, and its audio is built like an episode's.
 */
export const MEME_STAGES: StageDefinition[] = [
  {
    id: 'setup',
    label: 'Meme setup & pitch',
    skills: ['new-meme'],
    outputs: ['project.yaml', 'pitch.md'],
    mechanical: false,
    interactive: true,
  },
  {
    id: 'script',
    label: 'Script',
    skills: ['grilling', 'new-meme'],
    outputs: ['script.yaml'],
    mechanical: false,
    interactive: true,
  },
  {
    ...stageOf(MUSIC_VIDEO_STAGES, 'style-character'),
    label: 'Style, set & character bible',
    outputs: ['style.yaml', 'characters.yaml', 'sets.yaml'],
  },
  stageOf(EPISODE_STAGES, 'voice-track'),
  stageOf(EPISODE_STAGES, 'episode-track'),
  ...MUSIC_VIDEO_STAGES.filter((stage) => SHARED_STAGE_IDS.includes(stage.id)),
  stageOf(EPISODE_STAGES, 'assembly'),
  stageOf(MUSIC_VIDEO_STAGES, 'qa-export'),
];

/** A meme lasts at most this many seconds; episode-track refuses a longer track (HS-264). */
export const MEME_MAX_SECONDS = 30;
