# Release package

Everything the user needs to publish, in one folder: `renders/release/` (on the media drive when `renders/` is linked there). The user only uploads files and pastes texts. You choose the moments, stills, and words and write them into `review/upload.yaml`; `npm run cli -- short`, `thumbnail`, `release`, `upload-text`, and `qa` cut, compose, assemble, lay out, and check.

Write every text in the project's language (`song.json` `language`, the language of the brief) and in the tone of the brief: a satire sounds like the song, not like a press release. Facts come from the project files only: spend from `state.json`, models from `assets/manifest.jsonl`, credits from `song.json`, the brief, and the `release:` block of `project.yaml`, and links, footer lines, and hashtag sets from `config/channel.yaml` when it exists. A tool, model, cost, person, name, ISRC, or right that is not in those files does not go into the texts; `release` marks the gap as a TODO for the user.

## Pick the path

The release shape follows from `project.yaml` (`kind`, `formats.master`) and the length of `timing.json`; `release` records it in `manifest.json` as `shape` (ADR 0057):

| Project | Shape | Path |
|---|---|---|
| `kind: meme` | meme | [A meme's release package](#a-memes-release-package) |
| An episode whose master is at least as tall as wide (9:16, 4:5, 1:1), up to 3 minutes | short episode | [A short episode's release package](#a-short-episodes-release-package) |
| A 16:9 episode up to 3 minutes | episode | Sections 1–8; its one Short is the **vertical version** (sections 2–4) |
| A vertical episode over 3 minutes | episode | Sections 1–8 with one main-video thumbnail (section 1) |
| A music video, a 16:9 episode over 3 minutes | music video, episode | Sections 1–8 |

An episode without `timing.json` has no length yet: `release` builds it as an episode and leaves a TODO that the shape is provisional. Run `episode-track` first, then release. Once a post went out, the shape is kept: a run with another shape fails and changes nothing.

## A meme's release package

A meme (`kind: meme`) takes this path instead of sections 1–8: it has no thumbnails, Shorts, song WAV, canvas, lyrics, or announcement. Its folder is one 9:16 video, one 1080x1920 cover, and the TikTok, YouTube Shorts, and Instagram Reels texts (ADR 0051).

1. Compose the cover from the strongest still, with the hook as its text:

   ```bash
   npm run cli -- thumbnail projects/<slug> --still <still> --text "<HOOK>" --format 9x16 \
     --out projects/<slug>/renders/cover-1080x1920.jpg
   ```

2. Write `review/upload.yaml` with `version`, `language`, and `main` only: `file: renders/9x16.mp4`, the title (the YouTube Shorts title), the description (the Reel and TikTok caption body, without hashtags), `hashtags`, `tags`, and `platforms: [youtube, tiktok]`. `release` lays the same text out three times and ignores the music-video entries.
3. `npm run cli -- release projects/<slug> --no-render` writes `renders/release/`: `video/<slug>-9x16.mp4`, `cover/<slug>-1080x1920.jpg`, and `texts/youtube.md`, `texts/tiktok.md`, `texts/instagram.md`, `texts/release-plan.md`. Every platform text carries the `credit` of each library sound the meme took (`takes.json` → `library/sounds/<id>/sound.yaml`). A sound whose licence is `unknown` or that asks for attribution without a credit is a TODO in `README.md` and `manifest.json`, never a failure: close it with `npm run cli -- sound edit <id> --licence <licence|own> --credit "<text>"`, then run `release` again. The release calendar plans the three posts — YouTube Shorts, TikTok, and Instagram Reels — on the release day, with no story and no announcement.
4. `npm run cli -- qa projects/<slug>` reports no FAIL; `Release cover`, `Release formats`, `Release texts`, and `Release sounds` are PASS (or `Release sounds` is TODO while a licence or credit is the user's call).

Done when the folder holds the video, the cover, and the three platform texts, and `qa` reports no FAIL in the release checks.

## A short episode's release package

A short episode takes this path instead of sections 1–8. It is one video, posted on the release day to YouTube Shorts, TikTok, Instagram Reels, X, and the microsite: no main video, Shorts, 16:9 thumbnails, story, community post, pinned comment, or LinkedIn. Its folder is the master video, one 1080x1920 cover, and one 1080x1440 TikTok cover.

1. Compose both covers from the strongest still, with the hook as their text (the rules in [thumbnails.md](thumbnails.md)):

   ```bash
   npm run cli -- thumbnail projects/<slug> --still <still> --text "<HOOK>" --format 9x16 \
     --out projects/<slug>/renders/cover-1080x1920.jpg
   npm run cli -- thumbnail projects/<slug> --still <still> --text "<HOOK>" --format 3x4 \
     --out projects/<slug>/renders/cover-1080x1440.jpg
   ```

2. Run the `art-director` agent on both covers with the rules of section 6 for 9:16 Short thumbnails and 3:4 TikTok covers; re-compose until each passes.
3. Write `review/upload.yaml` (the facts as in section 7) with one text per platform:
   - `main`: `file: renders/<master>.mp4` (e.g. `renders/9x16.mp4`), the YouTube Shorts title and description, `hashtags`, `tags`, `made_for_kids`, `synthetic_media`, `platforms: [youtube]`. `publish` and the autopilot also post it to TikTok from the release plan.
   - `tiktok` and `instagram`: `caption` and `hashtags` each, two different texts (identical captions fail).
   - `x`: `post` and `hashtags`; `reply` is optional and carries the YouTube link.
   - `microsite`: `teaser` and `text`.
   - `announcement`: optional, with `text`, `hashtags`, and an optional `story` caption of at most 120 characters; its teaser is cut from the master.

   `shorts`, `instagram_post`, `spotify`, `linkedin`, `pinned_comment`, and `community_post` stay out: a short episode does not use them.
4. `npm run cli -- release projects/<slug> --no-render` writes `renders/release/`: `video/<slug>-<master>.mp4`, `cover/<slug>-1080x1920.jpg`, `cover/<slug>-1080x1440.jpg`, and `texts/youtube.md`, `texts/tiktok.md`, `texts/instagram.md`, `texts/x.md`, `texts/release-plan.md`. The release calendar plans the five posts on the release day, and the announcement a week before when there is one. Adding the Short to the series' YouTube playlist is a checklist line for the user.
5. `npm run cli -- qa projects/<slug>` reports no FAIL; `Release cover`, `Release formats`, and `Release texts` are PASS.

Done when the folder holds the video, both covers, and the five platform texts, the art director passed both covers, and `qa` reports no FAIL in the release checks.

## 1. Main video thumbnails

Make the three 16:9 thumbnails with [thumbnails.md](thumbnails.md). A vertical episode over 3 minutes gets one: `thumb-1-<subject>.jpg`.

## 2. Pick three hook lines

A 16:9 episode up to 3 minutes cuts no Shorts: its one Short is its **vertical version**, the 9:16 render of the whole episode, which `release` places as `shorts/<slug>-9x16.mp4`. It needs `9:16` in `formats.derivatives` of `project.yaml`. Skip sections 2 and 3, compose its thumbnail and TikTok cover as the vertical covers in section 4, and write its texts as the one `shorts` entry with `name: <slug>` and `file: renders/9x16.mp4` (section 7); `release` ignores every other entry.

Read `learnings/shorts.md` when it exists (every measured Short with its hook line, frame 0 and numbers), the lines and words of `timing.effective.json` and the storyboard (its Short openers and their "Applies" column, when it marks them). Pick three **hook lines**: the lines that carry the title, the punchline, or the strongest image. A Short opens on its hook line, so the first second already holds what makes a viewer stay. The intro is a Short only when it is itself the hook; a chorus or a climax is not a hook line by its place in the song.

| # | Pick | Example name |
|---|---|---|
| 1 | The line with the title or the punchline | `Z1-klick` |
| 2 | The line with the strongest image | `Z2-wolf` |
| 3 | A third line that stops a viewer on its own | `Z3-ende` |

- When the storyboard marks Short openers (`shortOpener: true`), the three windows start on them. A start elsewhere needs a reason (name it in the Short's `hook.why_stop` in `upload.yaml`) and still has to pass the opening check. When no opener passes, `shorts_note` says that the storyboard has no opener.
- Each Short's `hook.applies` in `upload.yaml` (section 7) names the past result the pick applies (`<project>/<Short>: viewed 38.9 % at 7 d`); `qa` warns for a hook without it once the learnings list a measured Short. A single result is a hint, not a rule; compare loop cuts by engaged views, because a loop cut inflates views; never copy a hook line's wording from another song.
- Three different hook lines, each with as little overlap with the others as the song allows.
- Window: start `--from line:<id>` or `--from word:<line>:<n>`, never `section:`, no offset. End `--to downbeat:<n>` so the cut ends on a bar boundary (a line end when the timing has no downbeats), never mid-word.
- Length: 10–20 s (`shorts.target_seconds` in `config/defaults.yaml`). A Short over the target is allowed up to 60 s (the command refuses more) and carries `length_reason` in `upload.yaml` (section 7). Never stretch or move a window to reach a length.
- Inside the song only: a music video's post-credits scene is never part of a Short, and `short` refuses a window that ends after the song.
- Name them `<Letter><n>-<word>`: the first letter of the title in capitals, 1–3, and one lowercase word for the line.

## 3. Cut the Shorts

The Shorts come from `renders/9x16.mp4`; render it first if it is missing (`npm run cli -- render projects/<slug> --format 9x16`).

```bash
npm run cli -- short projects/<slug> --from line:l12 --to downbeat:20 --name Z1-klick
npm run cli -- short projects/<slug> --from word:l24:3 --to downbeat:40 --name Z2-wolf --loop
npm run cli -- short projects/<slug> --from line:l31 --to downbeat:56 --name Z3-ende
```

`--from` and `--to` take seconds or anchors: `line:<id>[:start|end]`, `word:<line>:<n>[:start|end]`, `beat:<n>`, `downbeat:<n>`, each with an optional offset such as `:end-0.5`; `--from` takes a line or word anchor. The command snaps to frames, re-encodes, and fades the audio. The ids above are examples: take line, word, and downbeat numbers from `timing.effective.json`. Run the cuts one after another. `short` writes `renders/shorts/<name>.short.json` beside the video, with the hash of the 9:16 render.

**Loop cut, per Short.** Add `--loop` when the end leads back into the hook line, so the phrase comes round again when the player repeats the Short: it lasts whole bars from its start and has no fade-out. Otherwise cut without it: the Short ends on a downbeat and fades out. Decide for each Short; no Short needs `--loop`.

A warning for a start off a hook line or an end off a bar boundary means the anchor is wrong: pick the right line or downbeat and cut again; do not move a boundary to silence the warning, and do not stretch a window for the length warning.

**Opening check after every cut.**

```bash
npm run cli -- short-opening projects/<slug> --name Z1-klick
```

`STAY` (exit code 0) keeps the Short. `SWIPE` (exit code 2) means a stranger in a feed scrolls past: cut again on another start or on another hook line, at most twice per Short, and check each new cut. When no cut holds, delete that Short's files in `renders/shorts/` (video, `.short.json`, opening frames, thumbnails) and write `shorts_note` in `upload.yaml` (section 7): why it has no opener on the storyboard. A `SWIPE` Short is never kept. Fewer than three Shorts is a warning, not a stop: the release goes on.

**A Short variant (optional).** After the three Shorts passed, cut one more on the hook line you trust most: the same hook line, another start, a line earlier or a word later. The two differ only in their opening, so their numbers compare openings, not songs (`learnings/shorts.md` lists the Short a variant varies). A release without a variant is complete.

- Name it `<Letter>4-<word>-b`: the letter and word of its original, the number 4.
- Cut it like the others (`short … --from line:<id>` or `word:<line>:<n>`), more than one frame away from the original's start, with a window that still holds the hook line. Run `short-opening` on it.
- `SWIPE` drops the variant without a note: delete its files, give it no entry in `upload.yaml`, and leave `shorts_note` alone.
- In `upload.yaml` (section 7) list it last with `variant_of: <the original's name>` and the original's `hook.line`; the calendar posts it on a later slot day than its original.

## 4. Short thumbnails

One 1080x1920 thumbnail per Short, from a generated still of a shot inside that Short's window (pick it with the rules in [thumbnails.md](thumbnails.md)). The hook is the Short's own line, at most three lines of four words.

```bash
npm run cli -- thumbnail projects/<slug> --format 9x16 \
  --still assets/image/keyframe/<hash>-0.png --text "EIN KLICK|UND AUS" --focus 0.5,0.35 \
  --out projects/<slug>/renders/shorts/Z3-klick-thumb.jpg
```

The vertical layout is fixed: the face in the upper middle, the hook in the lower part above the Shorts buttons, its first line inside the central square that grid views show. Name each file `<short-name>-thumb.jpg` beside its video.

For the vertical version, compose the same two images once from a still of the whole episode, at the paths `release` takes them from: `--format 9x16 --out projects/<slug>/renders/cover-1080x1920.jpg` and `--format 3x4 --out projects/<slug>/renders/cover-1080x1440.jpg`.

### TikTok covers

TikTok shows a cover only as a 3:4 tile in the profile grid and crops a 9:16 upload to its middle, so each Short also gets a 1080x1440 TikTok cover: the same still and hook as its Short thumbnail, composed again with `--format 3x4` (the hook sits in the lower part, above the view count). Name it `<short-name>-tiktok.jpg` beside its video:

```bash
npm run cli -- thumbnail projects/<slug> --format 3x4 \
  --still assets/image/keyframe/<hash>-0.png --text "EIN KLICK|UND AUS" --focus 0.5,0.35 \
  --out projects/<slug>/renders/shorts/Z3-klick-tiktok.jpg
```

## 5. Streaming cover

One 3000x3000 cover for the distributor, from the strongest still (the rules in [thumbnails.md](thumbnails.md), section "Cover"). The text is the artist and the title, nothing else:

```bash
npm run cli -- thumbnail projects/<slug> --format 1x1 \
  --still assets/image/keyframe/<hash>-0.png --text "<ARTIST>|<TITLE>" --focus 0.5,0.4 \
  --out projects/<slug>/renders/cover-3000x3000.jpg
```

## 6. Review the images

Run the `art-director` agent on all thumbnails (three, or one for a vertical episode over 3 minutes), the Short thumbnails and TikTok covers (three each, or one each for the vertical version), and the cover with the rules in [thumbnails.md](thumbnails.md). For the 9:16 Short thumbnails also: the hook reads at a quarter size, the face sits above the text and inside the central square, nothing important lies in the bottom 15 % (the Shorts UI). For the 3:4 TikTok covers: the hook reads in a 120x160 grid tile, the face sits above the text, nothing important lies in the bottom 12 % (the view count). Re-compose until each passes.

## 7. Write `review/upload.yaml`

Run `npm run cli -- release projects/<slug> --no-render` once first: its `renders/release/README.md` lists the TODOs, and `texts/` shows the chapters, footer, and limits your texts land in.

Gather the facts:

- **Spend:** `budget.spentUsd` in `state.json`.
- **Models:** group `assets/manifest.jsonl` by `provider`, `model`, and `role`; a `comfyui` provider ran locally, every other provider in the cloud. Name each model as `config/models.yaml` or the ComfyUI workflow names it, by what it made (keyframes, clips, lip-sync).
- **Credits:** artist, song source, and notes in `song.json` and `release:`; idea, cameo, and disclosure wishes in the brief.
- **Channel:** handles, footer lines, and hashtag sets in `config/channel.yaml`. Its footer is appended to the YouTube description for you; leave links out of your own text.

Then write the upload data. `schema/upload.schema.json` is the contract; the PostToolUse hook validates the file on every write. Paths are relative to the project.

```yaml
version: 1
language: de                       # the project's language (BCP-47)
main:
  file: renders/16x9.mp4
  title: "<title, at most 100 characters>"
  thumbnail: renders/thumbnails/thumb-1-hero.jpg     # becomes thumbnails/thumb-1.jpg
  alternate_thumbnails: [renders/thumbnails/thumb-2-cameo.jpg, renders/thumbnails/thumb-3-ensemble.jpg]
  description: |
    <3–6 narrative sentences in the voice of the song, built from the lyrics and the treatment>

    <⚠️ satire or AI disclosure, if the brief calls for it>

    🎬 <how it was made: the agent and coreslopper>
    🖥️ <what ran locally and what in the cloud, with the cloud spend from state.json>
    🛠️ <model list from the manifest, one line per job>
  hashtags: ['#tag1', '#tag2']     # 8–12; release appends them after chapters and footer
  tags: [studio tag, another tag]  # at most 500 characters together
  pinned_comment: "<a question or a line from the song that invites replies>"
  community_post: "<two or three lines announcing the video>"
  # summary_en: { title: "...", description: "..." }   # only when the brief names an international audience
  made_for_kids: false
  synthetic_media: true            # "altered or synthetic content"
  platforms: [youtube]
shorts:
  - name: Z1-klick                 # as in renders/shorts/Z1-klick-9x16.mp4
    moment: Hook line
    file: renders/shorts/Z1-klick-9x16.mp4
    thumbnail: renders/shorts/Z1-klick-thumb.jpg
    hook:
      line: l12                    # the id of the hook line the Short starts on
      frame0: "<what the first frame shows, at most 300 characters>"
      why_stop: "<why a stranger stops on it, at most 300 characters>"
      applies: "<the past result this pick applies, at most 300 characters; only when learnings/shorts.md lists a measured Short>"
    # variant_of: Z2-wolf          # only the variant: the original's name, listed before it; the same hook.line as the original
    # length_reason: "<only for a Short over shorts.target_seconds: why it needs the length>"
    title: "<the Short's line> <one emoji> #<topic> #shorts"
    description: |
      <one or two lines on the moment, with the emoji>
      <"Full video: link above ☝️" in the project's language>
      <the disclosure line, short, if the brief calls for it>
    hashtags: ['#topic', '#shorts']  # 4–6, ending with #shorts
    instagram:
      caption: "<the Reel's own hook and one line of context; no #shorts>"
      hashtags: ['#topic']           # at most 5, counting those in the caption
      cover_frame: 1.5               # second of the Reel with the hook visible
      # story: "<at most 120 characters>"  # optional, first Short only: the caption of the release-day story, which shows that Short's video; QA warns about it on any other Short
    tiktok:
      caption: "<short, spoken-sounding, a question or a dare>"
      hashtags: ['#topic']
      overlay: "<'Full video on YouTube: @handle' in the project's language>"  # pointer line in the description; TikTok Studio has no text overlay
      pinned_comment: "<optional>"
    platforms: [youtube, tiktok]
    # x: { post: "<the Short's line for X>", hashtags: ['#topic'] }   # optional: the Short also goes to X
instagram_post:                    # the main video's Reel on the release day; only for a main video of at most 3 minutes (QA warns otherwise)
  caption: "<the hook in the first 125 characters, then one line of context>"
  hashtags: ['#topic']             # at most 5, counting those in the caption
spotify:
  artist_pick: "<one line pinned on the artist profile>"
  pitch: "<at most 500 characters: mood, genre, instruments, story>"
announcement:                      # a week before: Instagram story, YouTube post, X with the teaser
  text: "<the release day and one line that makes people curious>"  # the YouTube post and the X post
  hashtags: ['#topic']             # at most 5
  # story: "<at most 120 characters>"   # optional: the announcement story's caption while it shows the teaser
  # image: { still: assets/image/keyframe/<hash>-0.png, focus: "0.5,0.35" }   # only when the cover has no recipe
x:
  post: "<at most 280 characters with the hashtags>"
  hashtags: ['#topic']             # one or two
  # reply: "<'Full video:' in the project's language>"  # optional; release appends the YouTube link
  # media: <Short name>            # optional: without it the post carries the whole main video
linkedin:
  decision: post                   # post | skip
  reason: "<one sentence: why the song does or does not suit LinkedIn>"
  post: |                          # only with decision post
    <first paragraph at most 210 characters: the hook before "see more">

    <a personal story: what the song is about at work, in society, or in tech, and how it was made>
  hashtags: ['#KI']                # at most three
  media: main                      # main (the 4:5 or 1:1 render) or a Short name
microsite:
  teaser: "<one or two sentences for the release list and link previews>"
  text: |
    <a few paragraphs about the song for its page on the artist microsite, Markdown>
  quote: "<one line of the lyrics as sung>"
```

- Write each platform's text for that platform: YouTube explains, Instagram hooks in the first line, TikTok talks. Identical Instagram and TikTok captions fail the check.
- Quote every value that contains `#`: unquoted, YAML reads `#…` as a comment and drops it.
- Leave out `main.chapters` and `release` derives the chapters from the sections. Explicit chapters (`chapters: [{ start: 0, title: "…" }, …]`, in seconds) are taken as written; those of a music video with a post-credits scene of 10 seconds or more end with the scene's chapter at the song's end, or `release` warns.
- A variant's `hook` repeats its original's `line`; `hook.why_stop` says how its start differs (a line earlier, a word later). `qa` fails a variant on another hook line, without that line in its window, or starting within one frame of its original; three Shorts and a variant read `3 Shorts and 1 variant`.
- Every Short in `renders/shorts/` gets an entry with its `hook` (`line`, `frame0`, `why_stop`, and `applies` once the learnings list a measured Short), and a Short over the target also its `length_reason`. A Short deleted after `SWIPE` has no entry; `shorts_note` (top level, at most 500 characters) says why there are fewer than three. `related: main` becomes a checklist item, since YouTube sets the related video only by hand. No Short is named `main`: that name is the main video.
- Stories carry no text. Only a story that shows a video takes an optional caption of at most 120 characters: the first Short's `instagram.story` and `announcement.story`.
- The X post carries the main video unless `x.media` names a Short; the board notes that X takes more than 140 seconds only with Premium.
- `made_for_kids` and `synthetic_media` follow the brief; `config/channel.yaml` sets the disclosure defaults of the other platforms.
- Episodes have no `spotify` block.
- **LinkedIn is a decision.** Post when the song has a political, work, business, tech, or AI angle that a professional audience discusses (war profits, data sovereignty, AI and jobs, how an AI pipeline makes a video); skip a love song, a party song, or plain satire without that angle. Write the reason in either case. A post reads as a person's story told in the first person.
- **Links are `release`'s job:** write the texts as plain words; `release` appends the YouTube link to the X reply and the end of the LinkedIn post (the live link once the user enters it on the release board), and the other platforms link through stickers, bios, and the related video.
- **The microsite** text is the song's own page: what the song is about and how it was made, in the voice of the brief; facts follow the same rules as the YouTube description.
- When a limit, a clickable link, or an AI label of a platform is unclear, read `docs/release-platforms.md`.

## 8. Build the release folder

```bash
npm run cli -- release projects/<slug>
npm run cli -- upload-text projects/<slug>
```

`release` renders only formats that are missing or stale, copies (hardlinks) everything else, converts the song to a deliverable WAV only when needed, cuts the Spotify canvas, writes the lyrics files, then plans the release calendar (`review/calendar.yaml`, the next free slots under `config/release-schedule.yaml`; times already planned stay while the release day stays). With the calendar's dates it cuts the 10 s announcement teaser, composes the dated announcement images and the release-day story from the cover's recipe, lays out `texts/` and `README.md`, and records `manifest.json`. A TODO asking for a still means the cover has no recipe: compose the cover again with `thumbnail`, or set `announcement.image`. Broken limits end the run with `✖ The release package breaks <n> rule(s)` and one `- ` line per rule: fix `upload.yaml` and run it again. When it reports that the canvas window shows lyrics, run it again with `--canvas-from <seconds or anchor>` on a part of the song without lyrics (an instrumental or the drop; never the post-credits scene) and check a frame of `streaming/canvas-9x16.mp4` with the art director: no text, no logos. `upload-text` keeps `review/upload.md` as a pointer to the folder. A proposed release date (no `release.release_date` yet) stays a TODO for the user: the date in `project.yaml` is theirs. The user releases from `npm run cli -- release-board`, a server they start themselves: their approval there hands the release to the autopilot.

`npm run cli -- publish projects/<slug> --dry-run` also checks the YouTube and TikTok limits; uploading stays the user's command.

## Completion

`npm run cli -- qa projects/<slug>` reports no FAIL in `Thumbnails`, `Shorts`, `Short openings`, `Short hooks`, `Short thumbnails`, `Upload text`, `Upload data`, and every `Release …` check, and `Release texts` is PASS: every text written, every limit kept. A `Release unused texts` WARN names a text the release does not use: remove it from `upload.yaml`. TODO remains only where the user still has to supply a fact (`Release metadata`, a `<ID>` link, a sound's licence or credit in `Release sounds`) or choose a canvas window; `renders/release/README.md` lists them. The art director passed the thumbnails, the Short thumbnails and TikTok covers, the cover, and the announcement and story images in `renders/release/announce/` and `renders/release/instagram/`.
