# Ideogram 4.6 prompts (stills on comfyui)

Read this when `npm run cli -- models` names Ideogram 4.6 for an item's image operation: `comfyui/ideogram-4.6`
(and its `-quality` variant). Our summary of
[Ideogram's prompting guide](https://docs.ideogram.ai/using-ideogram/getting-started/prompting-guide), the
[model card](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev), Tela's
[model notes](https://github.com/sfumato-ai/tela/blob/main/skills/tela/models/ideogram-4.6.md) and ComfyUI's
[Ideogram 4.6 page](https://docs.comfy.org/tutorials/image/ideogram/ideogram-4-6).

## The prompt

- Describe the finished picture in plain, full sentences, the main subject first: who or what, where, the light,
  the lens, the material. Photographic cues (focal length, light direction, grain) work.
- Phrase everything as what is there: "an empty street", "her hands rest on the table". The model takes no negative
  prompt.
- Weight or flag syntax (`::2`, `--ar 16:9`) is read as words. Size, aspect and model are settings, never prompt
  words.
- **Text in the picture:** the exact words in double quotes, early in the prompt, with where they sit, how large,
  the weight of the typeface, and the material ("the sign above the door reads \"HARBOUR\" in tall white painted
  capitals"). Two to four large words read better than a sentence. Check the result for extra invented text.
- A Magic Prompt rewrites the prompt by default; for words that must appear exactly as written, turn it
  off with `params.node_inputs {"6.value": false}` (the catalog notes say so per model).

## Sizes

Both sides multiples of 32, from 256 to 4096, the long side at most 6 times the short one. A keyframe follows the
master format's aspect at about 2 MP; `generate` computes it.

## Edits

An edit is an instruction: what changes, and what stays ("Put the woman from the second image at the table; keep
the room, the camera and the light of the first image"). Name references by position, "the first image", "the
second image", in `references` order; the first reference is the image being edited and sets the output size. One
change per edit: a second change is a second edit of the result.
