---
name: board-questions
description: Ask the user on the board when the answer needs their eyes or ears – a choice between stills, clips, voices, or sounds, or between options a file shows. Use when a skill names a board question, and to write its surface, run ask, and act on the answer.
license: MIT
---

# Board questions

A **board question** puts files in front of the user on the board – stills large, clips and takes in a player – with the choice beside them, and hands their click back to you (`ask`, ADR 0069). The conversation stays the place for everything else.

## When

Ask on the board when the user decides by **looking or listening**:

- a choice between 2 to 12 candidate files: stills, clips, voice takes, sounds;
- a choice between options whose difference a still, a clip, or a sound shows.

Keep the question in the conversation when the answer is the user's own words, a yes or no, or a fact you can look up yourself.

Ask only where a skill names the board question – the question, its key, and what holds when the user dismisses it. The autonomous pipeline stages decide with the art director and ask nothing.

## Steps

1. **Files.** Every file the surface shows lies in the project (or the series canon): `assets/`, `renders/`, `review/`, `characters/`, `sets/`, or `props/`. Copy a file from anywhere else – a library sound, a file under `.cache/` – to `review/ask/<key>/` first.
2. **Surface.** Write the surface with the Write tool to `.cache/questions/<key>.json` of the workspace. Start from the closest example and follow the catalog ([`catalog.md`](catalog.md)):
   - [`examples/still-choice.json`](examples/still-choice.json): a choice between stills, with a note;
   - [`examples/voice-choice.json`](examples/voice-choice.json): a choice between voices, an audio player each;
   - [`examples/choice-with-text.json`](examples/choice-with-text.json): options a still shows, as a `ChoicePicker`, with a text field.

   Say in the first `Text` what the user decides and why it matters now. Give each candidate a `label` and a `caption` with what sets it apart.
3. **Ask.** `npm run cli -- ask <project> --key <key> --title "<the question, at most 120 characters>" --surface .cache/questions/<key>.json --wait 0` stores the question and returns at once. A refused surface prints one fault per line: fix each and run it again. Tell the user in one line that a question waits on the board, with the result's `address`; when `board` is not `running`, add how to start it, as the result says.
4. **Wait.** Run the same command without `--wait`, with the Bash tool's `timeout` set to `600000`: one call waits up to 540 seconds, and without the timeout Claude Code cuts it after 120. Act on the result's `status`:
   - `answered` → go on with `action` (the button's event), `context` (what it bound), and `data` (everything the user chose and typed). The user's pick wins over the art director's.
   - `open` → run the same command again.
   - `left-open` → 30 minutes have passed since you asked. Tell the user that the question waits on the board, with its `address`, and end the step. A later answer reaches your session by itself – a message from the board, or a line of the session hook at your next tool step – while it works on the project; otherwise the same key returns it when the step runs again.
   - `dismissed` → the user does not want to answer. Ask this key never again. Go on only with what the calling skill names as holding without an answer; when it names nothing, end that part and say the question was dismissed.

Done when the result is `answered` and you acted on it, or the step ended on `left-open` or `dismissed` as above.

## Keys

A key is `<what>-<subject>`: lowercase letters, digits, and hyphens, at most 64 characters – `still-s012`, `clip-s012`, `voice-mara`, `sound-l03`. The same key with the same title and surface asks nothing new and returns the stored answer, so a later round on the same subject is a new key: `still-s012-r2`, `still-s012-r3`.
