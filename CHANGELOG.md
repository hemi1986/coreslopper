# Changelog

## [0.28.2](https://github.com/hemi1986/coreslopper/compare/v0.28.1...v0.28.2) (2027-01-01)


### Documentation

* **changelog:** add the features of [#333](https://github.com/hemi1986/coreslopper/issues/333) to 0.28.1 ([a88fcd7](https://github.com/hemi1986/coreslopper/commit/a88fcd73414f933ef35bb23f0de4520440ed97ab))
* **changelog:** add the features of [#333](https://github.com/hemi1986/coreslopper/issues/333) to 0.28.1 ([f63128b](https://github.com/hemi1986/coreslopper/commit/f63128b1a52c545c0b1711e0cd22c74de46f46ea))

## [0.28.1](https://github.com/hemi1986/coreslopper/compare/v0.28.0...v0.28.1) (2027-01-01)


### Features

* **generate:** Happy Wan takes MP4 files as motion references and bills their seconds ([e60d024](https://github.com/hemi1986/coreslopper/commit/e60d0241809e22cf79d1f561aa3922ba5e31e955))
* **models:** add Muse Image 2.0 on Higgsfield to the catalog ([240e81b](https://github.com/hemi1986/coreslopper/commit/240e81b9669e8dbffebe0c2254289d81140acaee))
* **queue:** queue add --no-review files results without the art director's verdict ([cfe2be2](https://github.com/hemi1986/coreslopper/commit/cfe2be25cc4339a39e6d7b8e9450699bce56d77c))
* **render:** a footage shot plays its own file for a format when one lies beside it ([154fc45](https://github.com/hemi1986/coreslopper/commit/154fc4512bcb7859920f9e545ff8b53b6c8f7728))
* **stage-runner:** hand a stage off to a fresh runner before 150,000 tokens ([00cbe92](https://github.com/hemi1986/coreslopper/commit/00cbe92ec79c40c7e78403d805388eb440f6d63d))
* **thumbnail:** --look plain sets flat type on the picture and the tag as an ink stamp ([4929543](https://github.com/hemi1986/coreslopper/commit/4929543261ac32b48a98c2c6863308c889cb283c))


### Bug Fixes

* canvas cut in release, spend of parallel processes, clip-audio on post-credits scenes ([a4541b0](https://github.com/hemi1986/coreslopper/commit/a4541b07fb930951350e5da3373967963ebe75a2))
* **clip-audio:** work on a music video's post-credits scene ([e6ef499](https://github.com/hemi1986/coreslopper/commit/e6ef4999bf22033cb7ce948b504ce4e93d64e310))
* **generate:** add a generation's spend to the state file's figure, not to the loaded one ([42ba941](https://github.com/hemi1986/coreslopper/commit/42ba9416c3266227487e2007e2e86f9f84b2962d))
* **release:** cut the canvas with the canvas crossfade, not the true-peak target ([3738a92](https://github.com/hemi1986/coreslopper/commit/3738a924403dab3e7515d993e997c081e89916e2))


### Performance Improvements

* **render:** only the frames of 3D shots pay for software GL ([efef613](https://github.com/hemi1986/coreslopper/commit/efef613a7c58126ddbb3a3ba6f506d80c387594c))

## [0.28.0](https://github.com/hemi1986/coreslopper/compare/v0.27.0...v0.28.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **board:** `board.agent` in config/defaults.yaml has no effect any more, and the routes /api/agent/…/{sessions,messages,stop,end,resume,permissions} are gone.

### Features

* **character:** ship Claudia in the character library ([a71b9d8](https://github.com/hemi1986/coreslopper/commit/a71b9d815ca1088f79a9e3266ce04d3e06a5baaf))
* **character:** ship Claudia in the character library ([c80cef6](https://github.com/hemi1986/coreslopper/commit/c80cef61828384ab2aa9b044f500da4d73a93fa2))
* **formats:** new projects run at 24 fps, the frame rate of the generated clips ([f206b6f](https://github.com/hemi1986/coreslopper/commit/f206b6f3042b35193bf8beb2a56982a69b6b5ae6))
* **storyboard:** rich detail instead of decorative effects in shots and prompts ([2ae6a09](https://github.com/hemi1986/coreslopper/commit/2ae6a0942f60bb585682f9d86e54fe6ca394ea25))
* **verdict:** block clips with invented figures, wrong sizes, a poorer look or unasked light ([8988446](https://github.com/hemi1986/coreslopper/commit/898844659dfd6a0b4a18963ac856b17500343151))
* **verdict:** check a clip item before it is generated (ADR 0079) ([4b6bf58](https://github.com/hemi1986/coreslopper/commit/4b6bf58806b7b2bb97e0c58dbc3fa50dd12806a4))
* **verdict:** check clip items before they are generated and block clips that look like another film ([e26ee4c](https://github.com/hemi1986/coreslopper/commit/e26ee4c2fdb819f6263dcd20a3076bc418bd81cb))


### Bug Fixes

* **board:** a running render no longer reloads the review player ([ccc1ea7](https://github.com/hemi1986/coreslopper/commit/ccc1ea734e43b7809352b26e42ba0c98c70a341a))
* **board:** a running render no longer reloads the review player ([2057362](https://github.com/hemi1986/coreslopper/commit/2057362eb48bf78f0b662b7d11857d14ecf6abff))
* **render:** joined clips no longer jump at the cut ([bae0d59](https://github.com/hemi1986/coreslopper/commit/bae0d597f7a98fd08b5fc74e455bb3952b536202))
* **render:** never zoom a clip, so joined clips do not jump at the cut ([e870e05](https://github.com/hemi1986/coreslopper/commit/e870e051371e667dd46e3dcbc7ad436c01428c1e))


### Performance

* **board:** answer lists from an index in memory and show picture previews (ADR 0080) ([caa8ac7](https://github.com/hemi1986/coreslopper/commit/caa8ac7b0f692855dca595ed03fef8bf93fb6947))
* **board:** answer lists from an index in memory and show picture previews (ADR 0080) ([870d680](https://github.com/hemi1986/coreslopper/commit/870d680f1f68a4b192aa7616e69240e768729182))


### Documentation

* **adr:** accept ADR 0080 and 0081, finish ST-279 ([c33d945](https://github.com/hemi1986/coreslopper/commit/c33d945989679aa2cb6d59ccd7d11a080d2664b9))
* **adr:** accept ADR 0080 and 0081, finish ST-279 ([0cb7bdb](https://github.com/hemi1986/coreslopper/commit/0cb7bdb8e75a8b6e3b49c187c510cc277619718a))
* **ai-clips:** same architecture in both end pictures, watch flights in half-second steps ([766bf46](https://github.com/hemi1986/coreslopper/commit/766bf46f58318ca00829989e1a8c538cefd4d715))
* **skills:** one world in both end pictures, join on the last shown frame, look at cuts in the rendered film ([e1c261a](https://github.com/hemi1986/coreslopper/commit/e1c261a6c49ee5478e164c1c40a4bcf9b3a22ad3))


### Refactoring

* **board:** remove the chat, agents run in the user's terminal (ST-279) ([6599b71](https://github.com/hemi1986/coreslopper/commit/6599b71b2f687c192eddbc526916dbff09653a44))

## [0.27.0](https://github.com/hemi1986/coreslopper/compare/v0.26.0...v0.27.0) (2026-12-22)


### Features

* **meridian:** pin Meridian 0.6.0; world shots switch lights on the beat – run `meridian install` after the update ([66ba385](https://github.com/hemi1986/coreslopper/commit/66ba38520768ac515a70f418ea3499989b5d8815))
* **meridian:** pin Meridian 0.6.0; world shots switch lights on the beat – run `meridian install` after the update ([acd6a4e](https://github.com/hemi1986/coreslopper/commit/acd6a4e600ef75d4a4a5dd8181a358363602a07c))

## [0.26.0](https://github.com/hemi1986/coreslopper/compare/v0.25.0...v0.26.0) (2026-12-22)


### ⚠ BREAKING CHANGES

* **vast:** comfyui/minimax-h3, minimax-h3-control-* and the vast plain models leave the catalog; their ids resolve to presets of minimax-h3-max.
* **models:** a pick written as a workflow slug (pika-h3-flf2va, pika-h3-ref2va, pika-h3-ref2va-lipsync) is no longer known; the catalog ids still resolve. A bare minimax-h3-max pick now means the preset `pika` instead of `turbo`.

### Features

* **bench:** a stress set with generated fixtures, and the prompt form of the Max graph's speed ([5f93d36](https://github.com/hemi1986/coreslopper/commit/5f93d36effc2c4085b43a8b98c221102de76382a))
* **bench:** MiniMax turbo targets on int8 and pruned bf16 ([4f96084](https://github.com/hemi1986/coreslopper/commit/4f9608405aac4f02095564c9f6a0d60af6bd5906))
* **bench:** stress set with generated fixtures; prompt form by the Max graph's speed ([2ee547a](https://github.com/hemi1986/coreslopper/commit/2ee547a735a86c1fcb00de4dc93c300ab43d1429))
* **bibles:** a set names its set world and a plate its plate view (ST-253) ([921e8ef](https://github.com/hemi1986/coreslopper/commit/921e8ef483a902a5188c6e24dd7644f06a8c1fd0))
* **board:** change the models of a production after it was created ([f91a775](https://github.com/hemi1986/coreslopper/commit/f91a775a595de596497436305c2fa56dd6a854be))
* **board:** change the models of a production after it was created ([930a348](https://github.com/hemi1986/coreslopper/commit/930a348cd5c64f1a0af9d82ba07cca616147f50d))
* **camera-shots:** a camera shot is built from its keyframe on the shot's model ([4cdc121](https://github.com/hemi1986/coreslopper/commit/4cdc121206c6efab6dcc6094a2e49ac4e5d09342))
* **catalog:** full-size quality models for H3 Max and the Pika lip-sync ([8d07276](https://github.com/hemi1986/coreslopper/commit/8d07276be8e49ece5d578b5aecf5ad052af4451c))
* **catalog:** MiniMax H3 + Pika Flex is the local default for clips from a picture again ([f20fbba](https://github.com/hemi1986/coreslopper/commit/f20fbba83b4cffc2f14a1b8a50581b7103f6e6ca))
* **catalog:** Pika is the local default for clips from a picture again; accept ADR 0076 ([dfff631](https://github.com/hemi1986/coreslopper/commit/dfff6311c20331b5c30fd41d2e8b656b605f5d87))
* **meridian:** meridian run passes a command to the installed Meridian (ST-252) ([5d7f33e](https://github.com/hemi1986/coreslopper/commit/5d7f33e3f67443659e1cd2e6e39b6ab70d82e00a))
* **meridian:** meridian status and the Meridian rows of doctor (ST-251) ([c5b1c80](https://github.com/hemi1986/coreslopper/commit/c5b1c80c74ecbc4b1a75b9c43c9af9d6335b1e8e))
* **meridian:** render on the GPU the workspace names under WSL (ST-250) ([1563264](https://github.com/hemi1986/coreslopper/commit/1563264636421a3da79f09086aaf56ad15400e9d))
* **meridian:** world plates renders the plates of a set from its set world (ST-256) ([23d2de1](https://github.com/hemi1986/coreslopper/commit/23d2de123cbdcb9335ff9a6dde96cc9ee1904601))
* **meridian:** world render renders the world shots into their clips (ST-260) ([e113b57](https://github.com/hemi1986/coreslopper/commit/e113b57b494aca814f270cb7e1debf7e53a491c5))
* **models:** a pick sets speed, size and upscale; the Max graph is one catalog model ([e5bfa40](https://github.com/hemi1986/coreslopper/commit/e5bfa40d2d5af130487cf2346b6cb4baa223916e))
* **models:** a pick sets speed, size and upscale; the Max graph is one catalog model ([cbea77d](https://github.com/hemi1986/coreslopper/commit/cbea77dafa0cb41d1e0c52491c2f6b009129d8ec))
* **models:** basic and hard picks for video and lip-sync ([72bd912](https://github.com/hemi1986/coreslopper/commit/72bd9129d4ca3fd37b8013c94143f4b5867a41c8))
* **models:** quality is the default preset of MiniMax H3 Max on vast ([d464aeb](https://github.com/hemi1986/coreslopper/commit/d464aebf0db15b334f5cbe29a3c4c877bef2e8fd))
* **queue:** a storyboard end keyframe makes a first-and-last-frame clip ([c0c7f16](https://github.com/hemi1986/coreslopper/commit/c0c7f16d962d5338706e0e8d07db70c90fe791aa))
* **queue:** queue run --shots and --package work one asset package ([4955476](https://github.com/hemi1986/coreslopper/commit/49554769ecb1345c42f98372aa752421ce769e0f))
* **queue:** refuse to file a clip far smaller than its model promises ([61bc07f](https://github.com/hemi1986/coreslopper/commit/61bc07fd8bd9f824d15d4ca5c0d150af3c6d4ab3))
* **skills:** the treatment and the series bible plan set worlds (ST-254) ([9f2e6c4](https://github.com/hemi1986/coreslopper/commit/9f2e6c4f56a80471af3b34992e29126499547572))
* **storyboard:** a storyboard shot can be a world shot (ST-258) ([c3714d1](https://github.com/hemi1986/coreslopper/commit/c3714d136ae4808c79476fdb6da356821534e53e))
* **storyboard:** a world direction is checked when it is written (ST-259) ([63e5dff](https://github.com/hemi1986/coreslopper/commit/63e5dff6653a754d1305f71cf0f6832c5bba9794))
* **vast:** the rental runs the MiniMax H3 Max graph, and a pick picks its weights ([83a020a](https://github.com/hemi1986/coreslopper/commit/83a020a788eaaec294e5b910eac16fb2d67a89fa))


### Bug Fixes

* **bench:** a fixture that cannot be generated does not stop the others ([8f5a988](https://github.com/hemi1986/coreslopper/commit/8f5a9887233f0d16a041d9e31e2a4f3b32700c7f))
* **bench:** base-form H3 prompts for the stress set's image cases, and a rent estimate that counts every weight set ([93d8e70](https://github.com/hemi1986/coreslopper/commit/93d8e7028e7b823bd799aa8024cda80e95b8c148))
* **bibles:** refuse reserved device names as set world ids (ST-253) ([4a8fd37](https://github.com/hemi1986/coreslopper/commit/4a8fd37aad34a5a4e36c169fc2fa017535b749b0))
* **comfyui:** a generation's timeout grows with its clip's length and size ([5fbd6e1](https://github.com/hemi1986/coreslopper/commit/5fbd6e1c3c5a395728e0932c0f70605e75f541cb))
* **frame:** the last frame of a clip whose sound outlasts its picture ([c1aa2c7](https://github.com/hemi1986/coreslopper/commit/c1aa2c720aaeaefcc131d5a061c72377c70d02fe))
* **generate:** first and last frame on the Max graph need the same aspect ratio ([89b3e87](https://github.com/hemi1986/coreslopper/commit/89b3e87cb106b5bb646f1c47b6326546ab9fe9e0))
* **gpu:** a boot limit of a minute per 3 GB for every rental ([8d98e93](https://github.com/hemi1986/coreslopper/commit/8d98e938d97bd0958396fbc560b45d0c6ed6ac3d))
* **gpu:** expect the boot to take as long as the measured download rate ([cd7a645](https://github.com/hemi1986/coreslopper/commit/cd7a645a460d36553298165a014cbcd38bccb278))
* **gpu:** give larger weights a boot limit of a minute per 3 GB ([d33468b](https://github.com/hemi1986/coreslopper/commit/d33468b7360bf91fc4bf4eda333a2996afbc82d2))
* **gpu:** rent only hosts that download at 2000 Mbit/s or more ([462d1f4](https://github.com/hemi1986/coreslopper/commit/462d1f4e8320dbfd6834bdf232f585944f4cc917))
* **gpu:** try the next offer when the chosen one is gone ([6758566](https://github.com/hemi1986/coreslopper/commit/6758566f9daccbd4e6dad70fc7b73fe64f3b874e))
* **gpu:** wait for the boot as long as the rental's downloads need ([959b066](https://github.com/hemi1986/coreslopper/commit/959b066bc4c6fb181a17848c8d5601cc59350988))
* H3 Max production run feedback (camera shots, queue, catalog, hard picks) ([325a336](https://github.com/hemi1986/coreslopper/commit/325a336e130710a52c7fe87fb3368f99dbb762ec))
* **h3-max:** doctor warns that MiniMax turbo applies only partly on the int8_convrot base ([68c1d15](https://github.com/hemi1986/coreslopper/commit/68c1d15bfb74163fbd3f8de7d07b3377798f2ff6))
* **h3-max:** refuse the upscale "Steppe 2x on top", which adds no resolution ([1310ae4](https://github.com/hemi1986/coreslopper/commit/1310ae4e4e4ebe4f2a4e9af5e1a902b124f11d28))
* **h3-max:** say why the Max graph takes no audio, and where full-size lip-sync runs ([0151981](https://github.com/hemi1986/coreslopper/commit/0151981d7f0447336501059e258da59724d63352))
* **meridian:** a doctor answer without an OpenGL version is not ready (ST-249) ([df1ec4c](https://github.com/hemi1986/coreslopper/commit/df1ec4c23084ff6418ea0c5e59bd0ea2cdf1218d))
* **meridian:** a negative check names the storyboard shot, the stage record is checked before filing, the refusal says what is kept (ST-260) ([adc0a2b](https://github.com/hemi1986/coreslopper/commit/adc0a2b129ed5a094345c90bf5a25fd9fbabb7c5))
* **meridian:** a new world render makes the film's format renders stale ([5a925b4](https://github.com/hemi1986/coreslopper/commit/5a925b44ebeed633ade8b6217f4ec807629e7691))
* **meridian:** a new world render makes the film's format renders stale ([017c3c5](https://github.com/hemi1986/coreslopper/commit/017c3c51e225812c68f88024e314d33173756cd0))
* **meridian:** a plate is current only for the venue file the set names; skills exempt plates with a view from generating (ST-257, ST-255) ([5ecc839](https://github.com/hemi1986/coreslopper/commit/5ecc8397305f319f396b58902d6a8c41b87bf4ed))
* **meridian:** name the right hint for a missing git (ST-249) ([522b3fe](https://github.com/hemi1986/coreslopper/commit/522b3fe12ac8e3774132d8131586dcf2673e6b2c))
* **meridian:** refuse run --stage-to and relay signals in meridian run (ST-252) ([b8beb3a](https://github.com/hemi1986/coreslopper/commit/b8beb3a98c58f1ca3e6e82f91f4aa2cb1b1ddd68))
* **meridian:** settle the open questions of the meridian run ([d1612ec](https://github.com/hemi1986/coreslopper/commit/d1612ec0c70a4d74010a75ea199af3fc3210ef66))
* **meridian:** settle the open questions of the meridian run ([d9ddbd7](https://github.com/hemi1986/coreslopper/commit/d9ddbd768d19430f482a1c452204eec1803af9c5))
* **meridian:** write plate refs by id and name refused sets by whole names (ST-256) ([504a99a](https://github.com/hemi1986/coreslopper/commit/504a99acb67119be2bd33d43d06cb090e1c44f27))
* **queue:** an item added without a review target keeps its shot ([1d9cb36](https://github.com/hemi1986/coreslopper/commit/1d9cb36c9a3e8dc65c164637814fec0e998879a2))
* **queue:** name a filed clip as its shot's asset, so AI shots no longer render ASSET PENDING ([0eb9e07](https://github.com/hemi1986/coreslopper/commit/0eb9e07313840285c1b3bc76d5a61f15e863d387))
* **queue:** name a filed clip as its shot's asset, so AI shots no longer render ASSET PENDING ([261ded7](https://github.com/hemi1986/coreslopper/commit/261ded704c5f7e6e2f35b8f03b06b5b02764c52e))
* **render:** a mixed shot's AI-clip layer without its own asset plays the shot's asset ([6ba9707](https://github.com/hemi1986/coreslopper/commit/6ba970791428e6568ab94d2e5525c48139cd03e7))
* **render:** a mixed shot's AI-clip layer without its own asset plays the shot's asset ([9444ae8](https://github.com/hemi1986/coreslopper/commit/9444ae88b4eb7637f11ae3b688c93ffb356d7bd4))
* **storyboard:** an effect without a start starts at frame 0 (ST-259) ([5a01082](https://github.com/hemi1986/coreslopper/commit/5a0108235108a6f6e74cb141399a1e14135eebbc))
* **storyboard:** the world-shot queue test fails without the world-shot skip (ST-258) ([6cd00e9](https://github.com/hemi1986/coreslopper/commit/6cd00e92ad89c36e6bb3a00548fa428ed4d7bcdd))
* **storyboard:** type the world-direction test rows (ST-259) ([928010b](https://github.com/hemi1986/coreslopper/commit/928010ba6b97af58c00d289cc1fe31b2cb9fcedf))
* **world-shots:** final render after a stopped shot, episode refusal and --fresh (ST-268) ([9b8e80a](https://github.com/hemi1986/coreslopper/commit/9b8e80afa3493b361eb9217f6166dec590e4ad17))


### Documentation

* **adr:** accept ADR 0076, camera shots from the keyframe by default ([2167d51](https://github.com/hemi1986/coreslopper/commit/2167d51115873db284feb1f003cb959e8660a72d))
* **ai-clips:** image-to-video prompts anchor the first frame ([d098f13](https://github.com/hemi1986/coreslopper/commit/d098f1331d77af25e018c2aeae5da7346416c0dd))
* **meridian:** approve the stories and accept ADR 0075 (ST-249 to ST-275) ([8ae32bd](https://github.com/hemi1986/coreslopper/commit/8ae32bd3b68902e647ffe1a77530872456f37bbe))
* **meridian:** approve the stories and accept ADR 0075 (ST-249 to ST-275) ([4f8fcd9](https://github.com/hemi1986/coreslopper/commit/4f8fcd9aaf5c6c6daf5fb027c714ff12c9d5d708))
* **meridian:** note the open real run (ST-275) ([ef6fe05](https://github.com/hemi1986/coreslopper/commit/ef6fe0502ba5dbe565986c7a8ac412f83d42d4a9))
* **meridian:** specify set worlds and world shots through Meridian (ST-249 to ST-275) ([91e2284](https://github.com/hemi1986/coreslopper/commit/91e22842a0b643eb93ae70da4c59d6b77dcd10aa))
* **meridian:** specify set worlds and world shots through Meridian (ST-249 to ST-275) ([9ac84c2](https://github.com/hemi1986/coreslopper/commit/9ac84c2a86ab78e896805b7011de3be2616c0e27))
* **providers:** settings for vast from the stress-set benchmark ([e285945](https://github.com/hemi1986/coreslopper/commit/e285945064e3b015fda531686b084a1b86659743))


### Refactoring

* **models:** MiniMax H3 Max replaces the standalone Pika graphs and runs lip-sync and depth control ([24d0e86](https://github.com/hemi1986/coreslopper/commit/24d0e86841ec950a4983bfb83399524088d4e735))

## [0.25.0](https://github.com/hemi1986/coreslopper/compare/v0.24.0...v0.25.0) (2026-12-19)


### Features

* **blockout:** a blockout states its length and has one mannequin per character (ST-231) ([cd5da25](https://github.com/hemi1986/coreslopper/commit/cd5da257840bd08e2b0702c00c9a7716cd6f3f85))
* **camera-shots, blockout-control:** marathon 2026-12-16-2 – ST-215 to ST-222 ([950f9a2](https://github.com/hemi1986/coreslopper/commit/950f9a2293d5fbdc9f2a5512bb2492883e206a84))
* **camera-shots:** marathon 2026-12-16 – ST-211 to ST-214 ([5cd11a3](https://github.com/hemi1986/coreslopper/commit/5cd11a3d1e25c2c96aeb42a2e686edac89e5b40d))
* **comfyui:** MiniMax H3 Image runs on the local server (ST-210) ([990dbc1](https://github.com/hemi1986/coreslopper/commit/990dbc10db2bfd9d6ab7f727562ab626ac59b89e))
* **comfyui:** MiniMax H3 Image runs on the local server (ST-210) ([e9ba2a8](https://github.com/hemi1986/coreslopper/commit/e9ba2a83767b19289226fd469e7beb094d4849f2))
* **comfyui:** plain MiniMax H3 runs on the local server (ST-209) ([f6e5f63](https://github.com/hemi1986/coreslopper/commit/f6e5f637d77bf6d92d611bbe4b90175ff7b181a6))
* **comfyui:** plain MiniMax H3 runs on the local server (ST-209) ([7556b46](https://github.com/hemi1986/coreslopper/commit/7556b465bc674f2f29086404e57c06da361cd786))
* **comfyui:** run the local video operations on MiniMax H3 Ultimate Max (ST-232) ([0e24c9b](https://github.com/hemi1986/coreslopper/commit/0e24c9b2b939774e96b061e7772b73b72d75030f))
* **comfyui:** the local video operations run on MiniMax H3 Ultimate Max (ST-232) ([9757ca6](https://github.com/hemi1986/coreslopper/commit/9757ca68b2caaeaddd45585b5fdca4d174a47d40))
* **generation:** a camera shot benched on Pika runs on Pika (ST-242) ([4a5485c](https://github.com/hemi1986/coreslopper/commit/4a5485c27b13681986acc95f1ccd87fd8806e06e))
* **generation:** a Ripple item edits a clip from one edited frame in the Max workflow (ST-244) ([7793f2f](https://github.com/hemi1986/coreslopper/commit/7793f2fa80990ced017e03c8cab9d39119457fa8))
* **generation:** a Ripple item edits a clip from one edited frame in the Max workflow (ST-244) ([c21c2dd](https://github.com/hemi1986/coreslopper/commit/c21c2ddabf76de9dd18f6cf061c42f62356b63d1))
* **queue:** ripple a clip from one edited frame (ST-245) ([3f627e9](https://github.com/hemi1986/coreslopper/commit/3f627e9114d727a6d8350b92e037b0ab746684f1))
* **queue:** ripple a clip from one edited frame (ST-245) ([52d1d28](https://github.com/hemi1986/coreslopper/commit/52d1d28b01f518637557f62aab797338f282d08c))
* **skills:** plan, prompt and judge guide frames and continued clips (ST-239) ([e143c56](https://github.com/hemi1986/coreslopper/commit/e143c5658b70700315e76ece56ced286ca3fc4d0))
* **vast:** first/last frame runs the multiframe reference graph (ST-208) ([3c1deb6](https://github.com/hemi1986/coreslopper/commit/3c1deb68e7ff2b86c46d357e5daf81b342154fe3))
* **vast:** first/last frame runs the multiframe reference graph (ST-208) ([05a4e51](https://github.com/hemi1986/coreslopper/commit/05a4e511dbdea57b05b3e5ee49305d4406d9810c))
* **verdict:** judge a Ripple attempt against its edited frame, and teach when to ripple (ST-246) ([df9cfe4](https://github.com/hemi1986/coreslopper/commit/df9cfe4d701220c83e5e5143714458f1d350d1ba))
* **verdict:** judge a Ripple attempt against its edited frame, and teach when to ripple (ST-246) ([1dbbfe3](https://github.com/hemi1986/coreslopper/commit/1dbbfe335b604ab474a83baeb2b7390f8b71f676))


### Bug Fixes

* **comfyui:** review fixes for the H3 Max workflow (ST-232) ([79a0f31](https://github.com/hemi1986/coreslopper/commit/79a0f3183a11619e91ac19714915d30ea4f90e5a))
* **generate:** keep a continued clip's frame count on ffmpeg 7 (ST-237) ([9da3b81](https://github.com/hemi1986/coreslopper/commit/9da3b81b876750c6985231682b09b407854babe1))
* **generation:** fill an off-grid Ripple clip to 17n+5 and cut the result back (ST-244) ([b4a3d90](https://github.com/hemi1986/coreslopper/commit/b4a3d90bbabf4e6d258d469cc7b1055127c17e65))
* **generation:** guard the Ripple Clip from node_inputs and count the clip's frames (ST-244) ([f9b41bd](https://github.com/hemi1986/coreslopper/commit/f9b41bd7dde899c75c1ddf8a6868d60d76b73035))
* **queue:** keep every attempt file and check the ripple flags (ST-245) ([40d22fc](https://github.com/hemi1986/coreslopper/commit/40d22fc4e1229e83f53c743ef65782e26958bdbc))
* **verdict:** match a Ripple record only while it holds the file, and keep the queue off Ripple attempts (ST-246) ([927a89a](https://github.com/hemi1986/coreslopper/commit/927a89a36f686b785b6da4c689a97b613c47e08b))


### Documentation

* **adr:** accept ADR 0072 camera shots ([079bd30](https://github.com/hemi1986/coreslopper/commit/079bd307051f348f99e085555fefe8ec89d8e4bb))
* **adr:** accept ADR 0072 camera shots ([2ec7353](https://github.com/hemi1986/coreslopper/commit/2ec73534fdf7aa945f207367e2b7bd93a0a47c85))
* **ai-clips:** write a Flex prompt for a camera shot benched on Pika (ST-243) ([c20bb05](https://github.com/hemi1986/coreslopper/commit/c20bb0574f113c91c7ed66115951e265ba12dfe8))
* **ai-clips:** write a Flex prompt for a camera shot benched on Pika (ST-243) ([3264c9b](https://github.com/hemi1986/coreslopper/commit/3264c9b66240406f0a63c239285a18760e1a1c28))
* **blockout-control:** approve ST-220 to ST-230 ([565fe72](https://github.com/hemi1986/coreslopper/commit/565fe72b848a793bdb6f37cf1cd33a164285e145))
* **blockout-control:** discovery – research, model, ADR 0073 and stories ST-220 to ST-230 ([3219c68](https://github.com/hemi1986/coreslopper/commit/3219c6814ed430e1a0c4861670c23e449eb4ea2b))
* **blockout-control:** discovery for blockout-steered clips (ST-220–ST-230) ([41bd561](https://github.com/hemi1986/coreslopper/commit/41bd56122d4459c5c7679bf2d18e7690064901fa))
* **blockout-control:** the spike runs on the parked ControlNet export (ST-220) ([1d50621](https://github.com/hemi1986/coreslopper/commit/1d5062121ed556cd9fd418d3e30e277cf6f7daed))
* **blockout-control:** the spike runs on the parked ControlNet export (ST-220) ([12065e8](https://github.com/hemi1986/coreslopper/commit/12065e88a66482c9841001406b281aca65fc0fe3))
* **camera-shots:** discovery for H3 camera shots from the shot library ([2d9f289](https://github.com/hemi1986/coreslopper/commit/2d9f289baaee71a44ab7d1afbe6f26a3c2abac0d))
* **camera-shots:** discovery for H3 camera shots from the shot library ([e547ca4](https://github.com/hemi1986/coreslopper/commit/e547ca4795ce1a4ca4c0802825a64d0f693d7b8f))
* **h3-max:** discovery of phase 2 – guide frames, continued clips and the Ripple spike (ST-233 to ST-241) ([01de772](https://github.com/hemi1986/coreslopper/commit/01de772e28acd8802a3b64bdad1d271fbbf921d7))
* **h3-max:** discovery of phase 2 – guide frames, continued clips, Ripple spike (ST-233 to ST-241) ([330efb1](https://github.com/hemi1986/coreslopper/commit/330efb13b3650795e12e71cf2d0f7ba1b5cf7776))
* **h3-max:** set ST-233 to ST-241 ready and render the backlog ([e510119](https://github.com/hemi1986/coreslopper/commit/e51011978631e1764a243ecb3967febdf8f87ebd))
* **h3-max:** ST-233 to ST-241 ready ([c368d07](https://github.com/hemi1986/coreslopper/commit/c368d07bb94de9059d0b1f3cc66fd058b19296d4))
* **h3-max:** ST-233 to ST-241 ready ([2a0c12f](https://github.com/hemi1986/coreslopper/commit/2a0c12f4804628f199a4d0d8ce5b96b8a0feac27))
* **research:** bench camera shots on Pika H3 Flex (ST-219) ([ac97c6c](https://github.com/hemi1986/coreslopper/commit/ac97c6cbd4610e748f5c4a5e87a44e0c8d26ded6))
* **research:** Ripple spike on the local GPU (ST-240) ([2c6bed4](https://github.com/hemi1986/coreslopper/commit/2c6bed4061fb9df9bba5552d0d61dc393d833e08))
* **ripple:** model the Ripple feature and write its stories (ST-244–ST-248) ([9a7fc38](https://github.com/hemi1986/coreslopper/commit/9a7fc389b8fd95f645156c9b279f4c72200bb299))
* **ripple:** model the Ripple feature and write its stories (ST-244–ST-248) ([02a15b5](https://github.com/hemi1986/coreslopper/commit/02a15b573ce744aa7be97c0f926c0f6d04480a87))
* **stories:** name the paths ST-224 to ST-229 touch ([e9eaa59](https://github.com/hemi1986/coreslopper/commit/e9eaa5998eb177bc06185f4564a94bb1c02c797f))

## [0.24.0](https://github.com/hemi1986/coreslopper/compare/v0.23.0...v0.24.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* the tela provider and its commands are removed. A workspace that uses tela switches providers.<group> and its model choices to comfyui, vast or a cloud provider; clip edits, extensions and dubs have no replacement.

### Features

* remove the tela provider (ST-207) ([6970db9](https://github.com/hemi1986/coreslopper/commit/6970db93e5d2ce5c5319411e7f6220322ee5acc0))

## [0.23.0](https://github.com/hemi1986/coreslopper/compare/v0.22.0...v0.23.0) (2026-12-15)


### Features

* **assets:** /video-next runs one stage runner per asset package (ST-157) ([41857c1](https://github.com/hemi1986/coreslopper/commit/41857c1a0a0b3e49316c1882ae47588cb1b1ae5c))
* **assets:** /video-next runs one stage runner per asset package (ST-157) ([287c345](https://github.com/hemi1986/coreslopper/commit/287c345e88d30377142630aa1c5923b82a23b2ae))
* **bench:** INT8 and INT4 checkpoints measured on a 16 GB card (ST-205) ([98a1ca3](https://github.com/hemi1986/coreslopper/commit/98a1ca3bdd94918c2dbfaf7a7aaff2179104715c))
* **bench:** INT8 and INT4 checkpoints measured on a 16 GB card, the recommendation stays INT8 (ST-205) ([e894a71](https://github.com/hemi1986/coreslopper/commit/e894a71da5aedab69ca5e48d4ce758629014d072))
* **board:** an answer nobody waited for reaches the session on the project (ST-175) ([fe6ae67](https://github.com/hemi1986/coreslopper/commit/fe6ae67c48e63c7e3b6dcc2700a058703cc54b79))
* **board:** pin dismissal refusals, the guard, a series and the move aside; document dismissing (ST-164) ([00411d5](https://github.com/hemi1986/coreslopper/commit/00411d530db652ae0bcd480c590d29fca2bf52b5))
* **board:** pin refusals, the write guard and a series answer; document answering (ST-163) ([2876bfe](https://github.com/hemi1986/coreslopper/commit/2876bfe795c94b16cda2d187154ea27ac2632ea4))
* **board:** resume an ended agent session in the board or a terminal (ST-174) ([48b43cc](https://github.com/hemi1986/coreslopper/commit/48b43ccec794ff54efb31c296c9832bb354987e9))
* **board:** the agent panel shows the board's message as the board's; docs for the announced answer (ST-175) ([f7cfb3b](https://github.com/hemi1986/coreslopper/commit/f7cfb3b2148da26b20639c22202a39f9cbf64c53))
* **board:** the agent panel shows what waits for the user, with the Agent chip (ST-162) ([03f3125](https://github.com/hemi1986/coreslopper/commit/03f3125176f6ca2b623a4e76e7a2426e2356d7cd))
* **board:** the board announces changes over a server-sent event stream (ST-166) ([0cbed84](https://github.com/hemi1986/coreslopper/commit/0cbed8403a809529030d864589d2ae123f41c1cb))
* **board:** the page reloads what changed and never under the user's hands (ST-166) ([e4eef25](https://github.com/hemi1986/coreslopper/commit/e4eef25d0e482cbb9a4557b1cb3e174360fe291e))
* **board:** the user starts an agent session on the board (ST-168) ([c3b7d46](https://github.com/hemi1986/coreslopper/commit/c3b7d46a689b7dd694e0099c69f2ccdd728686f9))
* **cli:** tela install downloads the missing files of the tela model sets into the Tela model folder (ST-180) ([b5af391](https://github.com/hemi1986/coreslopper/commit/b5af3914c7c30f9eb894415ae12ca3cc94a6f7de))
* **cli:** tela install refuses a missing hf, a gated set without access and too little disk space before it downloads, and names what a failed download left missing (ST-181) ([8f9f71a](https://github.com/hemi1986/coreslopper/commit/8f9f71a897585a1843de2b72f7b6d2818d90327a))
* **cli:** tela start starts the Tela server with the workspace's settings, records it and stops it when it is not ready (ST-182) ([1c8942c](https://github.com/hemi1986/coreslopper/commit/1c8942cc835c7103f4dd84d386042c543d8a3ae5))
* **cli:** tela status and a Tela group in doctor say what works on the tela provider and the command for what is missing (ST-201) ([7d8e158](https://github.com/hemi1986/coreslopper/commit/7d8e158cb33fd29f696fd33e3a2d3d7e7f92e446))
* **cli:** tela stop ends the Tela server the workspace started, leaves the user's own running and names the generations it interrupts (ST-183) ([af5cf19](https://github.com/hemi1986/coreslopper/commit/af5cf19adc5d1d7f0b9cf8595639a295b57b9466))
* **cli:** the other local provider frees its GPU memory before a generation on ComfyUI or Tela, and tela free frees Tela on request (ST-184) ([bd53c66](https://github.com/hemi1986/coreslopper/commit/bd53c6614a0dc37906a18e1eb6d95575a1437286))
* **comfyui:** add Ideogram 4.6 quality workflows and bench them on person keyframes ([0d9dd5a](https://github.com/hemi1986/coreslopper/commit/0d9dd5a96b905042e52177fbc72780dd6b92c015))
* **comfyui:** add Ideogram 4.6 quality workflows and bench them on person keyframes ([33c7b24](https://github.com/hemi1986/coreslopper/commit/33c7b243311c595b9a8551fe6a1f5334f071dede))
* **generation:** generate clips, lip-sync, stills, reference modules and the restore pass on the tela provider (ST-185, ST-186, ST-187, ST-188, ST-189, ST-190, ST-191) ([706fd4a](https://github.com/hemi1986/coreslopper/commit/706fd4aa0ae72799e76d04dcab98a427300c1459))
* **patch:** a region patch on tela sends the whole image with a mask of the box, or asks for a face fix (ST-198) ([815ae5b](https://github.com/hemi1986/coreslopper/commit/815ae5b61f45441ca1ccff2a3bd9dcaacac3d4a1))
* **providers:** the tela provider, its models and three clip operations enter the model catalog (ST-179) ([e048e2d](https://github.com/hemi1986/coreslopper/commit/e048e2d12dce101f485183d505237e86c004b2b1))
* **queue:** a failed clip is repaired as a clip edit or a clip dub when its verdict names one (ST-199, ST-200) ([da33f87](https://github.com/hemi1986/coreslopper/commit/da33f87410818bcad90a54edade9df0c7fa52470))
* **queue:** a failed clip is repaired as a clip edit or a clip dub when its verdict names one (ST-199, ST-200) ([96fadc8](https://github.com/hemi1986/coreslopper/commit/96fadc822ddfd8126889c662e5797c054a0ffa5f))
* **queue:** a failed tela item is tried again after Tela frees its GPU memory, and an unusable Tela stops the run (ST-197) ([fa0f6b4](https://github.com/hemi1986/coreslopper/commit/fa0f6b4d93ce9628da6e3c3f8b7bcb44ba03604f))
* **render:** write render and bundler output to renders/logs/ and print a summary (ST-158) ([9a68580](https://github.com/hemi1986/coreslopper/commit/9a6858073ce9d8ca4f4cec1e94cc43ebc15cfc5e))
* **storyboard:** read the storyboard in excerpts with line ranges (ST-156) ([e582b93](https://github.com/hemi1986/coreslopper/commit/e582b93cb59c285bd3d7e0e5aef1940942fad108))
* **surface:** the surface catalog and its validator (ST-159) ([1870498](https://github.com/hemi1986/coreslopper/commit/1870498e7bc7e485692723413b2af7b90defa35d))
* **surface:** the surface catalog and its validator (ST-159) ([15b646c](https://github.com/hemi1986/coreslopper/commit/15b646cff11ae3735bd26845c41607d2eea0c147))
* **tela:** clip operations on tela – edit, extend, dub, control video (ST-192–196, ST-206) ([76b6abc](https://github.com/hemi1986/coreslopper/commit/76b6abc1ebc1c4c7ee8c60d75cd6ae7c1a9e0f0f))
* **tela:** clip operations on tela – edit, extend, dub, control video and pose control (ST-192, ST-193, ST-194, ST-195, ST-196, ST-206) ([3170664](https://github.com/hemi1986/coreslopper/commit/31706642ca8d4f9cc64dda2d5984e3cc67cac94e))
* **tela:** stage A – install, refusals, stop, GPU handover, status (ST-180, ST-181, ST-183, ST-184, ST-201) ([97f9b37](https://github.com/hemi1986/coreslopper/commit/97f9b37df30897d018d8bff3be301cb28548353b))
* **tela:** stage B – generation on the tela provider (ST-185–ST-191, ST-203) ([2a772fa](https://github.com/hemi1986/coreslopper/commit/2a772fa6173addaebb4d4a6be527627c7f0b1540))
* **tela:** stage D, first half – a failed tela item in the queue, the region patch on tela (ST-197, ST-198) ([539ef0e](https://github.com/hemi1986/coreslopper/commit/539ef0e6da5fd28d230bb9672bb50252be7c60c0))
* **tela:** stage E – board, agents and bench for the tela provider (ST-202, ST-204, ST-205) ([b7dc46f](https://github.com/hemi1986/coreslopper/commit/b7dc46fa74461dfb502955e92269777f7a07ae1e))
* **tela:** the board offers tela, the agents know its operations, the bench measures it (ST-202, ST-204, ST-205) ([9a7cf04](https://github.com/hemi1986/coreslopper/commit/9a7cf042718d1b9438f48abe6b2d11609723034f))
* **workspace:** a terminal session claims the project it works on (ST-173) ([2512b4c](https://github.com/hemi1986/coreslopper/commit/2512b4ccf784ea019aa2d9dca49070376b68c184))
* **workspace:** a terminal session claims the project it works on (ST-173) ([f41892a](https://github.com/hemi1986/coreslopper/commit/f41892ab08425766bb19dccb19157b075b6bfcb4))
* **workspace:** the skills ask on the board where the user has to look or listen (ST-165) ([13eebb2](https://github.com/hemi1986/coreslopper/commit/13eebb2e6e68ace7c68410b3f7e160b7a9093069))


### Bug Fixes

* **board:** a Bash permission card shows every field of the call, a request waits until it is decided or cancelled, Always allow only for localSettings, the decided card stays for the turn, a dead board leaves nothing waiting (ST-172, review [#1](https://github.com/hemi1986/coreslopper/issues/1), [#3](https://github.com/hemi1986/coreslopper/issues/3), [#4](https://github.com/hemi1986/coreslopper/issues/4), [#5](https://github.com/hemi1986/coreslopper/issues/5), [#6](https://github.com/hemi1986/coreslopper/issues/6)) ([221cced](https://github.com/hemi1986/coreslopper/commit/221ccedc79699861da3c0d554cf6bcc43d968c6b))
* **board:** a deeply nested question file is a card that cannot be shown, and the others still show (ST-162, review [#2](https://github.com/hemi1986/coreslopper/issues/2)) ([bb0c6ba](https://github.com/hemi1986/coreslopper/commit/bb0c6ba871fdc1f42acb1110fb4e0490b5af4921))
* **board:** a dismissal names the question it saw and is refused when it was asked again since (ST-164, review [#2](https://github.com/hemi1986/coreslopper/issues/2), [#4](https://github.com/hemi1986/coreslopper/issues/4)) ([cff9276](https://github.com/hemi1986/coreslopper/commit/cff927682ec6cc9c6b0fbee69815a970a10c1a4a))
* **board:** a live reload shows no spinner, skips a document and a paused medium, and its wiring is one tested function (ST-166, review [#2](https://github.com/hemi1986/coreslopper/issues/2), [#3](https://github.com/hemi1986/coreslopper/issues/3), [#4](https://github.com/hemi1986/coreslopper/issues/4), [#7](https://github.com/hemi1986/coreslopper/issues/7), [#8](https://github.com/hemi1986/coreslopper/issues/8), [#10](https://github.com/hemi1986/coreslopper/issues/10), [#11](https://github.com/hemi1986/coreslopper/issues/11), [#12](https://github.com/hemi1986/coreslopper/issues/12)) ([b3c53ab](https://github.com/hemi1986/coreslopper/commit/b3c53abd732294fd986da1810b1eb7a9178d60e0))
* **board:** a page that leaves during the first scan no longer leaks the watching, and a stream error is a 500 (ST-166, review [#1](https://github.com/hemi1986/coreslopper/issues/1), [#6](https://github.com/hemi1986/coreslopper/issues/6), [#9](https://github.com/hemi1986/coreslopper/issues/9)) ([60d9375](https://github.com/hemi1986/coreslopper/commit/60d93751e37c6b7991ff376d2cf3614df801312c))
* **board:** a question file removed between the check and the read counts as removed (ST-161, review [#3](https://github.com/hemi1986/coreslopper/issues/3)) ([2e15ce5](https://github.com/hemi1986/coreslopper/commit/2e15ce5b6e0b12dafcd27e0b67e80cd01c2a050e))
* **board:** a record of the answer's context takes its key type (ST-160) ([7639249](https://github.com/hemi1986/coreslopper/commit/7639249c10478a8007f315b9236b2e9bc808bf02))
* **board:** a refused answer leaves the action disabled while a required input is empty (ST-163, review [#4](https://github.com/hemi1986/coreslopper/issues/4)) ([699b096](https://github.com/hemi1986/coreslopper/commit/699b09672034bfdd27fa86ab112180e1f1af0f68))
* **board:** a refused answer names its reason, and the page says it in English or German (ST-163, review [#3](https://github.com/hemi1986/coreslopper/issues/3)) ([d9e51ba](https://github.com/hemi1986/coreslopper/commit/d9e51baa63ca61727e56d7c70e2902ba9841c2a9))
* **board:** a Remove refused because the agent removed the report first reads the reason in place of Remove (ST-177, review CR [#1](https://github.com/hemi1986/coreslopper/issues/1)) ([b924035](https://github.com/hemi1986/coreslopper/commit/b9240355da515deae1ee6ec0c87d596e597de6fa))
* **board:** a report removed while the Agent tab reads it is left out (ST-177, review CR [#3](https://github.com/hemi1986/coreslopper/issues/3)) ([78d2acd](https://github.com/hemi1986/coreslopper/commit/78d2acdcdd35c136a2f93829c1f281fa0616559e))
* **board:** a resume is taken up only by Claude Code's answer to its request, one startability check, a session-history module, the wait as an option (ST-174, review CR [#2](https://github.com/hemi1986/coreslopper/issues/2)-[#8](https://github.com/hemi1986/coreslopper/issues/8), [#10](https://github.com/hemi1986/coreslopper/issues/10), [#11](https://github.com/hemi1986/coreslopper/issues/11)) ([a5dd57d](https://github.com/hemi1986/coreslopper/commit/a5dd57d27ce37eb97952bdad8fb09d0800c2ffaf))
* **board:** a start or resume shows the new session, a way back from an earlier one, the terminal command always (ST-174, review CR [#1](https://github.com/hemi1986/coreslopper/issues/1), [#9](https://github.com/hemi1986/coreslopper/issues/9)) ([2d66581](https://github.com/hemi1986/coreslopper/commit/2d66581b8306ddaca009e01eeabc3c7613ec4722))
* **board:** a surface never writes through __proto__, constructor or prototype (ST-162, review [#1](https://github.com/hemi1986/coreslopper/issues/1)) ([e5776fa](https://github.com/hemi1986/coreslopper/commit/e5776fa88ee4cff54e1ee39d662197a08b37ad7b))
* **board:** a surface no longer valid names its first fault as ask does and counts only real faults (ST-162, review [#10](https://github.com/hemi1986/coreslopper/issues/10)) ([86541ab](https://github.com/hemi1986/coreslopper/commit/86541abfc69e1398ca90990b12521c5a9c23d87e))
* **board:** an answer names the question it saw, and one to a question asked again since is refused (ST-163, review [#1](https://github.com/hemi1986/coreslopper/issues/1)) ([cac9ca1](https://github.com/hemi1986/coreslopper/commit/cac9ca1021476b09395baf1dd7d1f477f455c19a))
* **board:** an answered question holds its answer, a dismissed one its time (ST-160, review [#2](https://github.com/hemi1986/coreslopper/issues/2)) ([c9dcb81](https://github.com/hemi1986/coreslopper/commit/c9dcb81baa1e4558c41897d7f91ade4f2c67dd0b))
* **board:** an ended session holds its project until Claude Code has gone, a clean turn clears the last error line, SIGKILL after 5 s tested, docs (ST-171, review [#1](https://github.com/hemi1986/coreslopper/issues/1), [#2](https://github.com/hemi1986/coreslopper/issues/2), [#3](https://github.com/hemi1986/coreslopper/issues/3), [#4](https://github.com/hemi1986/coreslopper/issues/4), [#9](https://github.com/hemi1986/coreslopper/issues/9)) ([072f13a](https://github.com/hemi1986/coreslopper/commit/072f13a3e2888f2eb02704dee0544f085a314cb3))
* **board:** ask probes the board before it records the delivery, so the print follows the write (ST-161, review [#2](https://github.com/hemi1986/coreslopper/issues/2)) ([012890a](https://github.com/hemi1986/coreslopper/commit/012890a0238fc698f515724f692bea0d92f8cf33))
* **board:** ask takes only a project the board lists, checks the stored key and the surface's size first (ST-160, review [#1](https://github.com/hemi1986/coreslopper/issues/1) [#3](https://github.com/hemi1986/coreslopper/issues/3) [#4](https://github.com/hemi1986/coreslopper/issues/4) [#5](https://github.com/hemi1986/coreslopper/issues/5) [#6](https://github.com/hemi1986/coreslopper/issues/6)) ([89da34d](https://github.com/hemi1986/coreslopper/commit/89da34dcf8afdcd7cba7140186d42e272afea327))
* **board:** conversation read from the loopback only, board questions in the conversation, claim written on change, first-in first-out queued marks (ST-169, review [#1](https://github.com/hemi1986/coreslopper/issues/1)-[#11](https://github.com/hemi1986/coreslopper/issues/11), [#17](https://github.com/hemi1986/coreslopper/issues/17)) ([6fa9eac](https://github.com/hemi1986/coreslopper/commit/6fa9eac9f303265f0fdf44a81c58ed5ec47e5a3d))
* **board:** every handed-over message loses its queued mark, questions of an ended session stop at its end, not-sent in the model, steadier tests (ST-169, review round 2) ([bd2c78d](https://github.com/hemi1986/coreslopper/commit/bd2c78d75eae17dd86a36987b551cfa8b99dd074))
* **board:** hosted sessions start from the loopback only, end on close, keep a terminal claim and survive a signal (ST-168, review [#1](https://github.com/hemi1986/coreslopper/issues/1)-[#20](https://github.com/hemi1986/coreslopper/issues/20)) ([7d15a8c](https://github.com/hemi1986/coreslopper/commit/7d15a8cb92e3ab8dc9a7af9b45c60dd0c2654dd4))
* **board:** only a loopback click reaches a hosted session, the hook reads only question files and prints before it exits, no linked node_modules is tracked (ST-175, review CR [#1](https://github.com/hemi1986/coreslopper/issues/1)-[#6](https://github.com/hemi1986/coreslopper/issues/6), AT [#1](https://github.com/hemi1986/coreslopper/issues/1)) ([0dbc8fd](https://github.com/hemi1986/coreslopper/commit/0dbc8fd02ba02dd753aded4731be5b842c12a457))
* **board:** open a shot's modal over the contact sheet without redrawing it ([9a59b4d](https://github.com/hemi1986/coreslopper/commit/9a59b4d3eef5231d3f1cec7773cd9f9be2255067))
* **board:** open a shot's modal over the contact sheet without redrawing it ([be21190](https://github.com/hemi1986/coreslopper/commit/be21190b1bd0a7accde3a2d92400ab7e52373eb5))
* **board:** stop state decided by queued marks, second stop refused, chip live through the claim, stopped notice worded on the page, no lines after it, scenario tests check their Then (ST-170, review [#1](https://github.com/hemi1986/coreslopper/issues/1), [#2](https://github.com/hemi1986/coreslopper/issues/2), [#4](https://github.com/hemi1986/coreslopper/issues/4), [#5](https://github.com/hemi1986/coreslopper/issues/5), [#6](https://github.com/hemi1986/coreslopper/issues/6)) ([6476a24](https://github.com/hemi1986/coreslopper/commit/6476a240b843689ac0e120c102beb8d51379ba61))
* **board:** tell a reused pid from the claim's process, refuse the container first, one liveness rule, drop a dead catch (ST-168, review [#21](https://github.com/hemi1986/coreslopper/issues/21)-[#24](https://github.com/hemi1986/coreslopper/issues/24)) ([5172b11](https://github.com/hemi1986/coreslopper/commit/5172b11edc4db74fe6486213395928f8b5b8e4a3))
* **board:** the Agent chip is read on the first load and Refresh only, and View kept is about the main view (ST-162, review [#5](https://github.com/hemi1986/coreslopper/issues/5) [#6](https://github.com/hemi1986/coreslopper/issues/6)) ([00740b6](https://github.com/hemi1986/coreslopper/commit/00740b6e68115a5baf0a2d0fc6c733c1c74a4f49))
* **board:** the agent panel collapses in place, and a chip link opens the panel on screen (ST-162, review [#3](https://github.com/hemi1986/coreslopper/issues/3) [#4](https://github.com/hemi1986/coreslopper/issues/4)) ([541a136](https://github.com/hemi1986/coreslopper/commit/541a1363d6ad7058865fc3f9ae12946f2e51160b))
* **board:** the Agent tab reads reports through reportKeys and reportPath, one BOARD_URL, faults printed by their data, the replace test draws the tab (ST-176, review CR [#1](https://github.com/hemi1986/coreslopper/issues/1)-[#5](https://github.com/hemi1986/coreslopper/issues/5)) ([45e742e](https://github.com/hemi1986/coreslopper/commit/45e742e588a748b47eb54983cf21cec3b34441b1))
* **board:** the page tests wait for the redrawn card, the data model says what ends a request (ST-172, review [#9](https://github.com/hemi1986/coreslopper/issues/9), [#10](https://github.com/hemi1986/coreslopper/issues/10)) ([762e1df](https://github.com/hemi1986/coreslopper/commit/762e1dfcd118aad62276f6dfdfc345ca483f667c))
* **cli:** a downloaded model file is placed exclusively, and copied when its folder is on another disk (ST-180) ([bae4f27](https://github.com/hemi1986/coreslopper/commit/bae4f276ee6a1312862de6d527c92a86e88af95c))
* **cli:** a recorded process counts as the Tela server only when it runs the serve subcommand (ST-182) ([07ce034](https://github.com/hemi1986/coreslopper/commit/07ce0342763259dafaa8426b2abf03e87c46aac2))
* **cli:** a report file gone under the lock is the No report refusal (ST-177, review CR [#4](https://github.com/hemi1986/coreslopper/issues/4)) ([4d018da](https://github.com/hemi1986/coreslopper/commit/4d018da74cb8f1c6d78b398a3190a8453defe2cb))
* **cli:** an hf stopped by a signal names the signal (ST-180) ([145501b](https://github.com/hemi1986/coreslopper/commit/145501bb938b23c92af539a2432dd00d2d7a34cc))
* **cli:** every Tela process gets a filtered environment by exact names, one start at a time, secrets masked, clearer refusals, stale records dropped (ST-182) ([f9d19f5](https://github.com/hemi1986/coreslopper/commit/f9d19f5718f8eb92d0eb840801f45be7600e01e4))
* **cli:** one install run holds the model folder, partial downloads of other files stay, a file two sets share is downloaded once, the result carries the set's files and size (ST-180) ([a58459d](https://github.com/hemi1986/coreslopper/commit/a58459dd30d3964b9e53033c9739028eeedc44e0))
* **cli:** stage A review – the workspace check compares folder identities, the disk check counts the Windows drive under WSL, and the GPU handover reads only Tela's URL and key (ST-180, ST-181, ST-184) ([3361c37](https://github.com/hemi1986/coreslopper/commit/3361c3732ca45245b6415b8a2a2ebc868799d45c))
* **cli:** TELA_MODELS expands ~ and may be neither relative nor inside the workspace (ST-180) ([9e9bad4](https://github.com/hemi1986/coreslopper/commit/9e9bad48dfad8c268a2c3978d0baafe63ad9124a))
* **core:** a folder at a model file's place is named as not a file; ModelSetState carries present and missing (ST-180) ([e02f68d](https://github.com/hemi1986/coreslopper/commit/e02f68d19065d6b5081186f2c49c77313e4aaddf))
* **core:** the catalog groups, h3 and control checks derive from the provider table and tela-models.yaml; model set paths are safe; a missing tela-models.yaml is one error (ST-179) ([5541d05](https://github.com/hemi1986/coreslopper/commit/5541d057f2c7388682cf3f1f2f0b2f25b1a09294))
* **core:** the model folder is compared with the workspace as real paths, case folded where the disk ignores case (ST-180) ([80e1c3b](https://github.com/hemi1986/coreslopper/commit/80e1c3b3b3a28fb9b8e27bea93c4eea5429b761b))
* **generation:** stage B review – refuse an edit without its image, check a user's Tela server against the batch's starts, free ComfyUI before a Tela start, keep the clip filed when its restore pass fails (ST-185, ST-190, ST-191) ([8585a10](https://github.com/hemi1986/coreslopper/commit/8585a10d2de74ea74b70267bc450e8a816868890))
* **providers:** createProvider('tela') stops the batch with a ConfigError; the tela binary check reads HOME from the given env and counts only an executable file (ST-179) ([8a4e1f3](https://github.com/hemi1986/coreslopper/commit/8a4e1f3c7d592323affdc9fa944ce12af45e1484))
* **queue:** stage D review – a stopped queue run gives up on its tela job, a batch waits for an idle Tela, and the free after a failure is recorded (ST-197) ([124fae7](https://github.com/hemi1986/coreslopper/commit/124fae7d3113bd4d5a61ec1b54dfcba9bd6117d1))
* **surface:** a list limit keeps the schema check linear, whole-place faults hide no schema fault (ST-159) ([81ef7f7](https://github.com/hemi1986/coreslopper/commit/81ef7f7eabdeae4a5a63d7d39b2faebd9b7e3504))
* **surface:** an object limit, faults against the alternative an object names (ST-159) ([8cb68d3](https://github.com/hemi1986/coreslopper/commit/8cb68d35c5e416a240957e1e3463b23f891af4d9))
* **surface:** limits stop the work, a surface is a tree reachable from root (ST-159) ([92da5e7](https://github.com/hemi1986/coreslopper/commit/92da5e7516d6f74f266a3710d2c79260a385b005))
* **surface:** linear fault filters, a fault limit, document faults hide no schema fault (ST-159) ([834c6a0](https://github.com/hemi1986/coreslopper/commit/834c6a0b311f42797448b38eded2a03e4e0f9614))
* **surface:** narrow a function call where the catalog's functions are offered (ST-159) ([949e511](https://github.com/hemi1986/coreslopper/commit/949e51133dfed0ccf927e885fa36a4ef40610207))
* **surface:** narrow only to an offered alternative, never leave a place without a fault, in one pass (ST-159) ([04c40c5](https://github.com/hemi1986/coreslopper/commit/04c40c529cab4f88c33b13de958dce254eb608c1))
* **tela:** a silent loopback port that is free starts the server (ST-205) ([54771a4](https://github.com/hemi1986/coreslopper/commit/54771a491c5faa0ad5ad1fb6adc96b13934f13c3))
* **tela:** a silent loopback port that is free starts the server, and a bench run in which every case failed exits 1 (ST-205) ([765e423](https://github.com/hemi1986/coreslopper/commit/765e4239cdabc5e51110c695ce2f389af31c2b96))
* **tela:** clip operations send a canvas and a dub picture of the requested frame count (ST-206) ([96f1b9a](https://github.com/hemi1986/coreslopper/commit/96f1b9a43b156086e111b53b8a50d392925452ec))
* **tela:** clip operations send a canvas and a dub picture of the requested frame count (ST-206) ([c56a09d](https://github.com/hemi1986/coreslopper/commit/c56a09da46b6d121e77b36270ec66529e34c9bdc))
* **workspace:** the session hook finds the workspace among a path's folders by the disk's own identity, a marker it cannot put back tells nothing (ST-173, review R3-1, R3-2) ([f56ca47](https://github.com/hemi1986/coreslopper/commit/f56ca478dd8b7ce78249d27611da9a0db104ca26))
* **workspace:** the session hook reaches the workspace by any spelling of its path, a fresh warning marker moved aside is put back (ST-173, review R2-1, R2-2) ([4d115b6](https://github.com/hemi1986/coreslopper/commit/4d115b6ac39ec0f32304c130d85b0d9420839dee))
* **workspace:** the session hook runs through a symlinked workspace, finds a project by any spelling, and shares the board's liveness (ST-173, review [#1](https://github.com/hemi1986/coreslopper/issues/1)-[#10](https://github.com/hemi1986/coreslopper/issues/10)) ([f9e9b42](https://github.com/hemi1986/coreslopper/commit/f9e9b42e68ebc6f2641dc0d209b54f0d2236df54))


### Documentation

* **adr:** accept ADR 0068 ([8268c75](https://github.com/hemi1986/coreslopper/commit/8268c75217431bd776c2087c44de036429887228))
* **adr:** accept ADR 0068 ([4b42985](https://github.com/hemi1986/coreslopper/commit/4b42985ee88f5eb102c7abde72f14e5bb2f5c031))
* **ai-clips:** prompt guides for MiniMax H3 and Ideogram 4.6, routed by the model an item runs on (ST-203) ([678f592](https://github.com/hemi1986/coreslopper/commit/678f592a7b3050c8c03838d48363b4e22b15b286))
* **board:** accept ADR 0070 and carry the spike's details into the stories ([096d838](https://github.com/hemi1986/coreslopper/commit/096d838fcbc71e4442de6174bd0334170b5cef54))
* **board:** accept ADR 0070 and carry the spike's details into the stories ([380a6d6](https://github.com/hemi1986/coreslopper/commit/380a6d6265e8d0686e7a1109b0b9eddbba819707))
* **board:** hosted agent sessions, the login they use and when the board offers only the command (ST-168) ([23470f2](https://github.com/hemi1986/coreslopper/commit/23470f2039c1f9bd58a551f49d6d67c09dc4dbff))
* **board:** note where the unknown-session message was seen; acceptance review (ST-167) ([b8ae7e2](https://github.com/hemi1986/coreslopper/commit/b8ae7e259a405f4255cef937ff63733b2e9cddee))
* **board:** record the ST-167 spike on hosting the installed Claude Code (ST-167) ([67de8c8](https://github.com/hemi1986/coreslopper/commit/67de8c8d244fb81f938c4922df6710e88df0b91d))
* **board:** resume handshake, earlier sessions, the terminal command (ST-174) ([d5f5dbe](https://github.com/hemi1986/coreslopper/commit/d5f5dbe43dfc499a3455376f5e15cb3352dfb3b7))
* **board:** talking to the agent in the panel (ST-169) ([e909f00](https://github.com/hemi1986/coreslopper/commit/e909f002d2ff61d02901a311b4a20dbccfd2a1cc))
* **board:** the board updates live (ST-166) ([48004e2](https://github.com/hemi1986/coreslopper/commit/48004e27d4083c669c99d988315f4e7a5652987b))
* **board:** the stream's Host rule, the connection limit and what a live reload skips (ST-166, review [#5](https://github.com/hemi1986/coreslopper/issues/5), [#13](https://github.com/hemi1986/coreslopper/issues/13)) ([84ce5e9](https://github.com/hemi1986/coreslopper/commit/84ce5e97b340830a1d70ba3843e143299938ea73))
* **conventions:** the seam of tela start is in the seam catalog (ST-182) ([68da20a](https://github.com/hemi1986/coreslopper/commit/68da20ad83018485499085aac77e99f4b1a59e0e))
* **events:** EVT-TelaStartRefused names the reasons the start gives (ST-182) ([307532c](https://github.com/hemi1986/coreslopper/commit/307532cc794e7718ef0d1642712b228ec28c0974))
* **gaps:** a malformed JSON body is a 400 since ST-168 ([d0e0dcc](https://github.com/hemi1986/coreslopper/commit/d0e0dcc9cf64414e05f9e588eb6d68141647965c))
* **providers:** Ideogram 4.6 needs Tela 0.5.21 or later (ST-179) ([f92a9c9](https://github.com/hemi1986/coreslopper/commit/f92a9c9ee1ac19a1cb404f6dd95ceff6bd3e284e))
* **spec:** accept ADR 0069 and approve ST-159 to ST-177 ([3225dfc](https://github.com/hemi1986/coreslopper/commit/3225dfccd26cbde916bdbf1e81246e22acedad60))
* **spec:** accept ADR 0069 and approve ST-159 to ST-177 ([c4bf194](https://github.com/hemi1986/coreslopper/commit/c4bf1941ec6fb6ab609a766243e5c35b0bfffbe9))
* **spec:** the board hosts agent sessions and A2UI board questions ([7746348](https://github.com/hemi1986/coreslopper/commit/7746348c7696b781b5963fd3ec53e4ba9d3589d5))
* **spec:** the board hosts agent sessions and A2UI board questions ([a27163d](https://github.com/hemi1986/coreslopper/commit/a27163dd9ac30a4e1dcb270c13245cef5731ec26))
* **stage-context-budget:** asset packages and smaller stage-runner contexts ([3e4756e](https://github.com/hemi1986/coreslopper/commit/3e4756ee9c9dc612b0a386c10d5b3db3899d6edc))
* **stage-context-budget:** specify asset packages and smaller stage-runner contexts ([0220c85](https://github.com/hemi1986/coreslopper/commit/0220c857ca77e8422bb17c4cad0fae76594e26d4))
* **stories:** ST-163 names the refusal of a question asked again since (review [#1](https://github.com/hemi1986/coreslopper/issues/1)) ([5afe8f4](https://github.com/hemi1986/coreslopper/commit/5afe8f41d17cf6c4495e1b8c32454779d5a41a62))
* **stories:** the sandbox evidence of the three board questions (ST-165) ([8231535](https://github.com/hemi1986/coreslopper/commit/8231535195a6448a1ad7700af9ad46c65c81e7cf))
* **tela:** approve stories ST-178 to ST-206 as ready ([7534bab](https://github.com/hemi1986/coreslopper/commit/7534bab186462608b764aed9b90f427633ea3cf8))
* **tela:** INT4 bench target, idle GPU and the start on a silent port (ST-205) ([0ae9e9a](https://github.com/hemi1986/coreslopper/commit/0ae9e9a8427355e62bafd910660a8e1f59f360db))
* **tela:** specify Tela as a second local provider ([3c6ff74](https://github.com/hemi1986/coreslopper/commit/3c6ff74541992362213adf523b8458c3000fb0bb))
* **tela:** specify Tela as a second local provider (feature tela-provider) ([740e955](https://github.com/hemi1986/coreslopper/commit/740e95562ddcc6ab290ebda349f2cb7e855ed603))
* **tela:** the bench README and the provider guide name the INT4 target, the idle GPU and the start on a silent port (ST-205) ([466fe0b](https://github.com/hemi1986/coreslopper/commit/466fe0b8b53069f22d6bd99e3db9b819397a6308))

## [0.22.0](https://github.com/hemi1986/coreslopper/compare/v0.21.0...v0.22.0) (2026-12-11)


### ⚠ Local image default

ComfyUI keyframes and image edits now run on **Ideogram 4.6 Dev** (`ideogram-4.6`) instead of Qwen Image 2.1: Qwen Image 2.1 moved to the Qwen Research License (research and evaluation only), while Ideogram 4.6 Non-Commercial allows commercial use below USD 1 million annual revenue. Download the four Ideogram files listed in `comfyui/README.md` before the next local run, or keep Qwen with `model_choice` (`qwen-image`). Character sheets and background removal stay on Qwen. coreslopper ships no weights; check your own license.

### Features

* **core:** kind profile read by the kind helpers (ST-148) ([ac4fdea](https://github.com/hemi1986/coreslopper/commit/ac4fdead7394d9c135e051ef1e16145599e37791))
* **higgsfield:** Happy Wan for every video operation, the Higgsfield default ([2ceb114](https://github.com/hemi1986/coreslopper/commit/2ceb114bea0d94fe62f4ad5845082632f8dadb51))
* **higgsfield:** Happy Wan for every video operation, the Higgsfield default ([8d366f3](https://github.com/hemi1986/coreslopper/commit/8d366f39c6d292761f6108255cbc8ddca0661c99))
* **models:** Happy Wan on Higgsfield as image-to-video model ([0d9466c](https://github.com/hemi1986/coreslopper/commit/0d9466c94320efa55690bf55b67be20bb5e6b4ab))
* **models:** Happy Wan on Higgsfield as image-to-video model ([da1178a](https://github.com/hemi1986/coreslopper/commit/da1178a68cc2cec8907fbb89e1694e723c96937b))
* **models:** Ideogram 4.6 Dev as a local ComfyUI image model (ST-151) ([65b6682](https://github.com/hemi1986/coreslopper/commit/65b6682cbe9baa173448ba50fec03422995ebeb2))
* **models:** Ideogram 4.6 Dev as a local ComfyUI image model (ST-151) ([4475e59](https://github.com/hemi1986/coreslopper/commit/4475e59cefc1669a17e568b7808060c387fac6db))
* **models:** Ideogram 4.6 is the local image default (ST-152) ([61059a7](https://github.com/hemi1986/coreslopper/commit/61059a7589b7396263a59e999812582b65e47572))
* **models:** Ideogram 4.6 is the local image default (ST-152) ([168a3e8](https://github.com/hemi1986/coreslopper/commit/168a3e8ee26225fba1485e6a4708da6759ea8902))


### Bug Fixes

* **release:** upload to the distributor at least 5 days before the pitch ([b0ac688](https://github.com/hemi1986/coreslopper/commit/b0ac68872ec500433a7e239e676b631c3ff30ff6))
* **release:** upload to the distributor at least 5 days before the pitch ([d8f9e60](https://github.com/hemi1986/coreslopper/commit/d8f9e601b1cd631facbed2c4b5f9a232db76b105))


### Documentation

* **profile:** specify the kind profile as three tech tasks (ST-148, ST-149, ST-150) ([b71e3a3](https://github.com/hemi1986/coreslopper/commit/b71e3a3862ae98ee2534cd6e41ae6d0b32916720))
* **profile:** specify the kind profile as three tech tasks (ST-148, ST-149, ST-150) ([57020eb](https://github.com/hemi1986/coreslopper/commit/57020eb2a666b194c70382664cfde51cd375a003))

## [0.21.0](https://github.com/hemi1986/coreslopper/compare/v0.20.0...v0.21.0) (2026-12-06)


### Features

* **terminal:** import a run file's commits as git show entries (ST-147) ([a0bf91a](https://github.com/hemi1986/coreslopper/commit/a0bf91a6d8741bdb579fcf7387c726e73bce106b))
* **terminal:** import a run file's shell calls as a terminal recording (ST-146) ([52f6f3e](https://github.com/hemi1986/coreslopper/commit/52f6f3e02957bcd9c7337c4260806ec7a070e54c))


### Bug Fixes

* **terminal:** harden import-run after review (ST-146) ([482db24](https://github.com/hemi1986/coreslopper/commit/482db240a2efbb27116bc84fc2fcfbf321bc4786))
* **terminal:** harden the commit import after review (ST-147) ([894484b](https://github.com/hemi1986/coreslopper/commit/894484bd781f14ce21f467b6064a5e3dfc29bcb5))
* **terminal:** name the field of an unreadable shell call (ST-146) ([3243357](https://github.com/hemi1986/coreslopper/commit/32433573bfa46100b922f275e295f54744c74779))


### Documentation

* **stories:** import a kataster.run file as a terminal recording (ST-146, ST-147) ([fff58fc](https://github.com/hemi1986/coreslopper/commit/fff58fc3a714c697910fae40e685f1a5e1230736))
* **stories:** import a kataster.run file as a terminal recording (ST-146, ST-147) ([4ac187c](https://github.com/hemi1986/coreslopper/commit/4ac187c43db9793e285f2f2d02b5778a7484b35c))
* **terminal:** name commits in the import-run description (ST-147) ([bceed1b](https://github.com/hemi1986/coreslopper/commit/bceed1bbdcd002b73c23173f4182c7f285a037cf))

## [0.20.0](https://github.com/hemi1986/coreslopper/compare/v0.19.0...v0.20.0) (2026-12-06)


### Features

* **short-hooks:** a loop cut lasts whole bars and has no fade-out (ST-126) ([078b794](https://github.com/hemi1986/coreslopper/commit/078b7944e30cf59f53d68ce9abd3333824930d93))
* **short-hooks:** a Short is cut on a hook line and keeps a record of its cut (ST-125) ([aaab133](https://github.com/hemi1986/coreslopper/commit/aaab1335e54e724f38560ade35986a131d9502a5))
* **short-hooks:** a Short names the Short opener it starts on (ST-134) ([24510a5](https://github.com/hemi1986/coreslopper/commit/24510a51e17ad972195648dc7f3e82ce51452f32))
* **short-hooks:** a Short opener is checked by validation (ST-132) ([ea9e00f](https://github.com/hemi1986/coreslopper/commit/ea9e00f27d30f532ca1519ec49108920d7cbd2a9))
* **short-hooks:** a storyboard marks three Short openers (ST-133) ([9f8a2f4](https://github.com/hemi1986/coreslopper/commit/9f8a2f4d2bb12f432e086d54584139f2fba6ecde))
* **short-hooks:** measure events are the user's tasks on the board and nothing the autopilot posts (ST-137) ([ec353a3](https://github.com/hemi1986/coreslopper/commit/ec353a32929e0543164fd9e7e4ce7e5dcac19e15))
* **short-hooks:** publish-auth youtube asks for the analytics scope (ST-144) ([f7ef6ca](https://github.com/hemi1986/coreslopper/commit/f7ef6ca3f5aeb291c05bd6daf7ff0ef642cc4ee3))
* **short-hooks:** QA and the release skill handle Short variants (ST-143) ([68db559](https://github.com/hemi1986/coreslopper/commit/68db5593a7aef343da7e424b7cfb11e68a01db5f))
* **short-hooks:** QA fails a Short whose opening is SWIPE or whose hook is missing (ST-130) ([8981187](https://github.com/hemi1986/coreslopper/commit/89811879d7d01ee1f1292ee5db897dd1fc2cdd22))
* **short-hooks:** QA warns for a Short hook without the past result it applies (ST-141) ([3e65bd5](https://github.com/hemi1986/coreslopper/commit/3e65bd52c99e5c94e3723fe26426f9e7851d74a3))
* **short-hooks:** short-numbers pull fills the 7-day numbers of YouTube Shorts (ST-145) ([30d83f4](https://github.com/hemi1986/coreslopper/commit/30d83f46cb3c3bf2be003a5c65993c38cbd6ec52))
* **short-hooks:** the opening check judges a Short's first two seconds (ST-127) ([8e50530](https://github.com/hemi1986/coreslopper/commit/8e505306a80fb28cf060f298655563b4211f44d5))
* **short-hooks:** the opening judge agent sees only a Short's opening frames (ST-128) ([5c74127](https://github.com/hemi1986/coreslopper/commit/5c741279f322968e0b0d7948cb00486ecf88abcc))
* **short-hooks:** the release calendar plans two measure events per Short (ST-136) ([d538865](https://github.com/hemi1986/coreslopper/commit/d538865a4fb69c5f53dd3ef9eed8adb88993de5b))
* **short-hooks:** the storyboard skill builds Short openers and the art director judges their keyframes (ST-135) ([b7d1cec](https://github.com/hemi1986/coreslopper/commit/b7d1cecb2abdeac5339950930e3823591fc176d1))
* **short-hooks:** the upload data names a Short variant (ST-142) ([22852ec](https://github.com/hemi1986/coreslopper/commit/22852ec2853604d8e9b9bf954a0441eb99c60263))
* **short-hooks:** the upload data names each Short's hook (ST-129) ([9d66d71](https://github.com/hemi1986/coreslopper/commit/9d66d716b13ae2ee46faf23b2b9a5568ae4f8598))
* **short-hooks:** the user records a YouTube Short's numbers on its post card (ST-138) ([010dd80](https://github.com/hemi1986/coreslopper/commit/010dd80542b0155e8364d55f489eb20701a9250e))
* **short-hooks:** the user records TikTok and Instagram numbers and a note per Short (ST-139) ([665d804](https://github.com/hemi1986/coreslopper/commit/665d804352f41e1704deb774a679516808fef58b))
* **short-hooks:** the workspace keeps one generated Short learnings file (ST-140) ([bab8b85](https://github.com/hemi1986/coreslopper/commit/bab8b85badb00cb2baa686e9c4667cf33581f29d))


### Bug Fixes

* **short-hooks:** --mock writes nothing, unreadable files named, completing a pulled point keeps its hours (ST-145) ([51f3442](https://github.com/hemi1986/coreslopper/commit/51f3442ab86aeecee9478708e75b62e1fc11d5e6))
* **short-hooks:** a Short opener shows its hook line exactly (ST-132) ([21c46bf](https://github.com/hemi1986/coreslopper/commit/21c46bfee3b215e52fa649a34f625ea3e9214bb9))
* **short-hooks:** an opener whose start does not resolve stays in the warning (ST-134) ([4f800d9](https://github.com/hemi1986/coreslopper/commit/4f800d9ba7188899c45842c232236b0858569d39))
* **short-hooks:** answer a malformed measurement body with 400 and keep the shared body reader (ST-138) ([da510ff](https://github.com/hemi1986/coreslopper/commit/da510fff7c4e48da5015aca63d4b4f32dfb90ea7))
* **short-hooks:** bound a typed number's length, name an unreadable numbers file, own both languages in the page (ST-138) ([91789b5](https://github.com/hemi1986/coreslopper/commit/91789b57296c0bde33f63bcfde85ce5748a50b70))
* **short-hooks:** completing a pulled point keeps the real hours, the scenario test checks its Then (ST-145) ([cff3c19](https://github.com/hemi1986/coreslopper/commit/cff3c19dd4c04a150b89453c6a464f1126b5726b))
* **short-hooks:** keep the model-choice error as it was, type the hook test (ST-129) ([18f8e43](https://github.com/hemi1986/coreslopper/commit/18f8e43da82e5655bb65dc1912fbe04d294ef79f))
* **short-hooks:** keep timing.ts free of release.ts so the Remotion bundle builds (ST-133) ([266680f](https://github.com/hemi1986/coreslopper/commit/266680fa3d7dc662c2542a960ed0d15d80701cb8))
* **short-hooks:** move the page's post-save update into a tested function, hold the lock by type, one field list, keep a point's stamp for a note-only change (ST-139) ([875806c](https://github.com/hemi1986/coreslopper/commit/875806ca410fe06d106b8871304ea046a69e09ca))
* **short-hooks:** one YouTube access-token module, masked Google message, reader renamed (ST-145) ([4f71221](https://github.com/hemi1986/coreslopper/commit/4f71221a86cb04ebb721cdcdc2a11bceab72dbc5))
* **short-hooks:** read the measurement point from one helper and test the measure label in .ics and plan (ST-136) ([973eb40](https://github.com/hemi1986/coreslopper/commit/973eb40b48fda1eaa7c23fb2543647799254670e))
* **short-hooks:** Short variant review findings (ST-143) ([2fa8fd0](https://github.com/hemi1986/coreslopper/commit/2fa8fd0aa7f70c9d2c128858493ad776e214c173))
* **short-hooks:** task tests carry no story scenario titles (ST-130) ([a47598c](https://github.com/hemi1986/coreslopper/commit/a47598c15ef7a4b7538f7a8c9b79a1ea2b216705))
* **short-hooks:** test the loop refusals through cutShort, options object for shortWindow, schema union on loop (ST-126) ([b45deff](https://github.com/hemi1986/coreslopper/commit/b45deffcff4aad6617267f4589e66e02b2de3549))
* **short-hooks:** the card asks for Viewed on a pulled point (ST-145) ([0c284ec](https://github.com/hemi1986/coreslopper/commit/0c284ec60096e9c72cb67c5091e797c02d62a116))
* **short-hooks:** the hook-line rule is a pure core function (ST-129) ([1d20c5d](https://github.com/hemi1986/coreslopper/commit/1d20c5d5465627af26c03766bcb118dffbe78751))
* **short-hooks:** the judge reads neutral frame copies, own agent runner module, real ffmpeg test, doubt is SWIPE (ST-127) ([6a02d58](https://github.com/hemi1986/coreslopper/commit/6a02d58a916cb9520f4ba9fe8e9691e22be98242))
* **short-hooks:** the Short opener scenarios run through validateProject (ST-133) ([a805b0e](https://github.com/hemi1986/coreslopper/commit/a805b0e3d4229a3f680c45f830ea194cdcb15e57))
* **short-hooks:** validate the Short record, clear stale records before a cut, inject media tools and the clock (ST-125) ([856ede2](https://github.com/hemi1986/coreslopper/commit/856ede23003f7599c1b8706e6de971d533b931b5))


### Documentation

* **adr:** accept ADR 0066 ([d4321da](https://github.com/hemi1986/coreslopper/commit/d4321daa9f3413737e16815de56439a17fab550c))
* **adr:** accept ADR 0066 (Shorts open on hook lines) ([8e2ab01](https://github.com/hemi1986/coreslopper/commit/8e2ab013860682a4cede60db4714d44f3dbe7c56))
* **short-hooks:** enable the Analytics API in the Library step (ST-144) ([06beb85](https://github.com/hemi1986/coreslopper/commit/06beb85f2766a2e0762c355fcf242bfa400ed7de))
* **short-hooks:** EXT-YouTube names the analytics scope (ST-144) ([f9497bd](https://github.com/hemi1986/coreslopper/commit/f9497bd3d9f520131435d395eeaa65b203cd6709))
* **short-hooks:** Shorts open on hook lines, opening check, Short measurements ([73e08a3](https://github.com/hemi1986/coreslopper/commit/73e08a33cdd644f7eb55d43b5e14b282445d0e45))
* **short-hooks:** specify Shorts that open on hook lines, the opening check and Short measurements ([d1f2ce2](https://github.com/hemi1986/coreslopper/commit/d1f2ce26d06883b52c7db3cf525c0fc0cfeb1b95))
* **short-hooks:** the release skill picks hook windows and checks every opening (ST-131) ([871f626](https://github.com/hemi1986/coreslopper/commit/871f6269f8f2b28b4977b1df6ccf868a9c573cc3))
* **short-hooks:** the storyboard stage and the Short pick read the Short learnings (ST-141) ([0df5bcd](https://github.com/hemi1986/coreslopper/commit/0df5bcd97f9edba9dc1a0de797c265257d92996b))
* **short-hooks:** the user approved ST-125 to ST-145 as ready ([346aa71](https://github.com/hemi1986/coreslopper/commit/346aa712615523d0f874597d0003f04b20e0355d))
* **vision:** state the problem, user groups, goals, non-goals and success criteria ([89bc51b](https://github.com/hemi1986/coreslopper/commit/89bc51b8d77b37b9f556c8f2cbf4f9b4bb8e57f5))

## [0.19.0](https://github.com/hemi1986/coreslopper/compare/v0.18.1...v0.19.0) (2026-12-05)


### Features

* **local-motion-registry:** A changed data file makes the render stale (ST-111) ([495a1fc](https://github.com/hemi1986/coreslopper/commit/495a1fc5068754c95c1b2ab3026fabfc6641e68d))
* **local-motion-registry:** A local 3D component renders with software GL (ST-111) ([d7cf762](https://github.com/hemi1986/coreslopper/commit/d7cf76229361024535c69032f6f9f71163a1c99a))
* **local-motion-registry:** a local 3D overlay renders with software GL (ST-112) ([b48781b](https://github.com/hemi1986/coreslopper/commit/b48781b187f02c5afc13f63dedc7761190f4b683))
* **local-motion-registry:** A local component draws its data file and its project file (ST-111) ([d9ce375](https://github.com/hemi1986/coreslopper/commit/d9ce37517cdf2d5a076cab7146b2db3ab6556be2))
* **local-motion-registry:** A local component is a known motion component (ST-108) ([8241201](https://github.com/hemi1986/coreslopper/commit/82412016627026f86ac902d84738f91870fc797e))
* **local-motion-registry:** A local component that draws the text hides the text overlay (ST-112) ([ad7d8a3](https://github.com/hemi1986/coreslopper/commit/ad7d8a30b06547cb97ec46e77a7edf05aa36c055))
* **local-motion-registry:** A local component with a built-in name is refused (ST-108) ([2dde806](https://github.com/hemi1986/coreslopper/commit/2dde80624cc7dcd4c8ddb373cc648c1ce7a63351))
* **local-motion-registry:** A local component's props are checked by its schema (ST-109) ([cd99147](https://github.com/hemi1986/coreslopper/commit/cd991476651c35211156e3cf364f137d308a5032))
* **local-motion-registry:** A local media wrapper gets the media below it (ST-112) ([473ab02](https://github.com/hemi1986/coreslopper/commit/473ab02e74d83c660e8fb5575f99c8984101c2b6))
* **local-motion-registry:** A local overlay is checked by its own schema (ST-109) ([6f2993d](https://github.com/hemi1986/coreslopper/commit/6f2993d5651a1fa0d41d60c73e8ad3c3385a2199))
* **local-motion-registry:** A local overlay is drawn above a footage shot (ST-112) ([4c5d13a](https://github.com/hemi1986/coreslopper/commit/4c5d13aee1aa74949adee0925f1614ebce952c62))
* **local-motion-registry:** A manifest name without a component is refused (ST-108) ([7ff125a](https://github.com/hemi1986/coreslopper/commit/7ff125a0810d2131f45de7b1825d3a574eceeff2))
* **local-motion-registry:** A missing project file of a local component is refused (ST-110) ([2c68200](https://github.com/hemi1986/coreslopper/commit/2c6820019020788d7aaf0143a50fb2c8e22a6541))
* **local-motion-registry:** A project data file that does not fit its schema is refused (ST-110) ([623cdc0](https://github.com/hemi1986/coreslopper/commit/623cdc0234afab19491cf8ef7b7353b32e1dc953))
* **local-motion-registry:** A project without the data file validates (ST-110) ([8ded256](https://github.com/hemi1986/coreslopper/commit/8ded256941bc25524c6427b9d07c7e7f9851a51e))
* **local-motion-registry:** A runtime file below local/ is never installed (ST-113) ([4a4ceb3](https://github.com/hemi1986/coreslopper/commit/4a4ceb3714adda4af1121ef9521161eea4602799))
* **local-motion-registry:** A workspace with a local motion kit updates without a conflict (ST-113) ([189e679](https://github.com/hemi1986/coreslopper/commit/189e679c266ecf95eb0cb3add7e08b8060c4604c))
* **local-motion-registry:** check every local component of a shot and refuse a props schema that throws (ST-109) ([e849712](https://github.com/hemi1986/coreslopper/commit/e8497126a274da226fea7e43a3acac9910df4366))
* **local-motion-registry:** check the files of local overlays and data files, inside the project folder (ST-110) ([e852781](https://github.com/hemi1986/coreslopper/commit/e8527814aa5abbe3ec6781862e4944c7aecc25a5))
* **local-motion-registry:** init writes an example local motion kit, and nothing ships below local/ (ST-114) ([eb8207c](https://github.com/hemi1986/coreslopper/commit/eb8207cc7dd57686ee69958b03ef61ee1584c85c))
* **local-motion-registry:** refuse a data file declaration that clashes or leaves the project folder (ST-110) ([14f88fb](https://github.com/hemi1986/coreslopper/commit/14f88fb675836334a8044faca79366cccdede3ad))
* **local-motion-registry:** refuse a local motion kit that is not one, naming the file (ST-108) ([32585eb](https://github.com/hemi1986/coreslopper/commit/32585eb67c3090ea5243be481d304739d9458492))
* **local-motion-registry:** Upstream shot keys keep their meaning beside a local component (ST-109) ([89b8599](https://github.com/hemi1986/coreslopper/commit/89b859941ee03a2959beac3e5d5e9aeffb85dfd9))
* **local-motion-registry:** Without a local motion kit nothing changes (ST-108) ([6c7d44c](https://github.com/hemi1986/coreslopper/commit/6c7d44cb33b5e8b7a2e37a0b21b2f2ebf74a774b))
* **terminal-motion:** A camera shot is drawn as a full window in portrait (ST-123) ([d8d2b17](https://github.com/hemi1986/coreslopper/commit/d8d2b1768e9cdbe810e3cc739219dbf48daf1342))
* **terminal-motion:** A full Terminal shot types commands and shows their output with the recorded time (ST-123) ([3b58c36](https://github.com/hemi1986/coreslopper/commit/3b58c3642ffe6b725393d852a045c4a40eb9d0ff))
* **terminal-motion:** A malformed recording is refused (ST-122) ([f83f304](https://github.com/hemi1986/coreslopper/commit/f83f30403c7ef82211fdbef9326b7a35bb7fa01e))
* **terminal-motion:** A range outside the recording is refused (ST-122) ([0458190](https://github.com/hemi1986/coreslopper/commit/0458190ae4f459c63c62ff79ea1320597a2dce66))
* **terminal-motion:** A Terminal shot with a valid recording and range passes (ST-122) ([42a4b9a](https://github.com/hemi1986/coreslopper/commit/42a4b9a69b37259173c443434b30d5c438fb3538))
* **terminal-motion:** An inset leaves the media below it visible (ST-123) ([557bde0](https://github.com/hemi1986/coreslopper/commit/557bde0978e180e2502f28d93c04ae47fecca7c9))
* **terminal-motion:** An inset without media below and a range longer than its shot (ST-122) ([1660c7f](https://github.com/hemi1986/coreslopper/commit/1660c7f5d339396fbc63f100a46a4045a32b0efb))
* **terminal-motion:** Portrait shortens the prompt and wraps long lines (ST-123) ([c56ce1a](https://github.com/hemi1986/coreslopper/commit/c56ce1ad0874bd2f766ef7aeec79366742bf6d44))


### Bug Fixes

* local motion kit follow-ups from the marathon reviews ([df15a85](https://github.com/hemi1986/coreslopper/commit/df15a85990bd455b2b520b981627e6e6864b0cfa))
* **local-motion-registry:** a missing kit file has a value of its own, apart from export default null (ST-108) ([23220f6](https://github.com/hemi1986/coreslopper/commit/23220f6b2e4a03e629be8abd50b7534dc410d936))
* **local-motion-registry:** a rejecting asynchronous props schema no longer ends the process ([f862775](https://github.com/hemi1986/coreslopper/commit/f86277534d868076af64a114cf376e09c9bb68b9))
* **local-motion-registry:** compare local with built-in names without regard to case (ST-108) ([9bbccc7](https://github.com/hemi1986/coreslopper/commit/9bbccc74877ff45e41d4799ea07e1dcf2a3d827c))
* **local-motion-registry:** load the kit's manifest under Vitest (ST-114) ([bd66e38](https://github.com/hemi1986/coreslopper/commit/bd66e382ab9dcae4271b43915b7975372840c497))
* **local-motion-registry:** refuse a component module and a props schema without safeParse as a manifest (ST-108) ([6df5e30](https://github.com/hemi1986/coreslopper/commit/6df5e3015c437dfbc952cf0a04f76a75f9290940))
* **local-motion-registry:** refuse a local component name with surrounding whitespace (ST-108) ([403b0d1](https://github.com/hemi1986/coreslopper/commit/403b0d1d2401641aa9c99f84359b7eb0e06c0b73))
* **local-motion-registry:** the motion skill builds new components in local/motion ([95d3282](https://github.com/hemi1986/coreslopper/commit/95d3282c933f3e85c43711cfa42b2db525a72352))
* **render:** a text or a local value that spells a file is not made public ([702f334](https://github.com/hemi1986/coreslopper/commit/702f3347181482b4da805000ed1d43396e27615f))


### Documentation

* **local-motion-registry:** Docs and a fixture workspace for local motion kits (ST-115) ([49a4deb](https://github.com/hemi1986/coreslopper/commit/49a4debf43cd697cb1ae00f53355c7202d485485))
* **local-motion-registry:** list local/ as the workspace's own (ST-113) ([a409393](https://github.com/hemi1986/coreslopper/commit/a409393f060d577aadd09a8c6276714c4f9eab24))
* **local-motion-registry:** name motion.local for local components (ST-109) ([2f40789](https://github.com/hemi1986/coreslopper/commit/2f40789c979b2df34dc87565ce24f5175144e560))
* **local-motion-registry:** the renderer loads the local motion kit (ST-108) ([ee391c7](https://github.com/hemi1986/coreslopper/commit/ee391c718dd3a0633fe7897c1ca26e2eaf48469d))
* **terminal-motion:** stories for the Terminal motion component ([0dc56b6](https://github.com/hemi1986/coreslopper/commit/0dc56b6f0610fb9b6d0da4d828f7fbd69dcc60ad))
* **terminal-motion:** stories for the Terminal motion component ([d49a4b3](https://github.com/hemi1986/coreslopper/commit/d49a4b3fe3fd2d353ac444574c7da98cadc0ace2))
* **terminal-motion:** Terminal recordings in the docs and the storyboard agent's craft (ST-124) ([e6553d5](https://github.com/hemi1986/coreslopper/commit/e6553d55982031071fa30ba9b4b8e5aee0038314))

## [0.18.1](https://github.com/hemi1986/coreslopper/compare/v0.18.0...v0.18.1) (2026-11-30)


### Bug Fixes

* **cli:** voice-track and import-takes accept a music video's post-credits scene ([07a0f54](https://github.com/hemi1986/coreslopper/commit/07a0f5416c7a0947406812ebb8b3dc68ca6515a2))
* **cli:** voice-track finds a meme's or music video's reference voice in the project ([683c0a0](https://github.com/hemi1986/coreslopper/commit/683c0a0c387c2f11b77b7dce55e9a5b67745b7fb))
* music video post-credits scene – takes, voice path, no lyric text ([4d0d559](https://github.com/hemi1986/coreslopper/commit/4d0d5596084bc5232aa1c4c8221f98771a46468d))
* **remotion:** InkLyrics shows no text for a music video's post-credits scene ([cf75358](https://github.com/hemi1986/coreslopper/commit/cf753585df464041e280344d08b88502d4cfc743))


### Documentation

* **motion:** specify the local motion kit and one motion registry ([5e73261](https://github.com/hemi1986/coreslopper/commit/5e7326142b971eec35666f20bf37cc6a8ad64324))
* **motion:** specify the local motion kit and one motion registry ([ee730c7](https://github.com/hemi1986/coreslopper/commit/ee730c7e20e63ebac0e71d70b41327fb10809438))

## [0.18.0](https://github.com/hemi1986/coreslopper/compare/v0.17.0...v0.18.0) (2026-11-30)


### Features

* **music-video-outro:** a changed scene makes the render stale (ST-099) ([c8dd42a](https://github.com/hemi1986/coreslopper/commit/c8dd42a746a99f6397f2b3b6bf024c1b48ebe53f))
* **music-video-outro:** a post-credits scene adds its two stages (ST-097) ([1dff502](https://github.com/hemi1986/coreslopper/commit/1dff502022d832222dfd9898a5814dbfacb52243))
* **music-video-outro:** a scene of 10 seconds or more is the last chapter (ST-100) ([cfe1b3e](https://github.com/hemi1986/coreslopper/commit/cfe1b3e0e9add6a9f00e8a441db8237b35892998))
* **music-video-outro:** a scene over 30 seconds is refused (ST-097) ([4136269](https://github.com/hemi1986/coreslopper/commit/413626974c6447590a09c0db164b01a3ad87cc67))
* **music-video-outro:** a speaking character gets a stem for lip-sync (ST-098) ([b268484](https://github.com/hemi1986/coreslopper/commit/b2684844f8bd6da3e8aa8c4f49bc10d240676629))
* **music-video-outro:** a storyboard that ends with the song is refused (ST-099) ([286a364](https://github.com/hemi1986/coreslopper/commit/286a364e9604cc2ad72643d69f51e895736ebd4d))
* **music-video-outro:** a track over 30 seconds stops the pipeline (ST-098) ([6a25fee](https://github.com/hemi1986/coreslopper/commit/6a25fee6c0fb5c17d85d29693de4c3081495dab8))
* **music-video-outro:** explicit chapters without the post-credits scene get a warning (ST-106) ([631bc58](https://github.com/hemi1986/coreslopper/commit/631bc58786b1f859b4a4005fc959b2828ef26059))
* **music-video-outro:** removing the scene removes its stages (ST-097) ([0ece6dd](https://github.com/hemi1986/coreslopper/commit/0ece6dd60fd42c64a3a84361a387286d65779abe))
* **music-video-outro:** skills, board and docs for the post-credits scene (ST-101) ([5fae251](https://github.com/hemi1986/coreslopper/commit/5fae2517a833bf8ccd542336a4912ff1c21e50d2))
* **music-video-outro:** the post-credits track follows the song, as loud as the song (ST-098) ([7913256](https://github.com/hemi1986/coreslopper/commit/79132562e1032f9928c970f3ac2f49857db669a4))
* **music-video-outro:** the render plays the scene after the song (ST-099) ([3b1d10d](https://github.com/hemi1986/coreslopper/commit/3b1d10d38e82f891e0019f8bfa20cd5b6254c4e4))
* **music-video-outro:** the scene is locked once the release has started (ST-097) ([f7bf4ec](https://github.com/hemi1986/coreslopper/commit/f7bf4ecb7206746d5de352fa72e7a4c0dbb366d4))
* **music-video-outro:** the scene's track follows the song (ST-098) ([0424a2a](https://github.com/hemi1986/coreslopper/commit/0424a2a6e83b5bb8607476667ef56c1c3ea822fd))
* **music-video-outro:** the track is as loud as the song (ST-098) ([064e76e](https://github.com/hemi1986/coreslopper/commit/064e76eec7ac38318c1ef34bb01b413ece1696be))
* **music-video-outro:** validate checks the recorded post-credits scene; lyrics section ids and hand deletion (ST-097) ([f557a61](https://github.com/hemi1986/coreslopper/commit/f557a6177a31578b732175657855af02ebe6a996))
* **remotion:** prod kit – in-picture text overlays, ink lyrics, media on twos ([2b5d223](https://github.com/hemi1986/coreslopper/commit/2b5d22397cb9049dbb903d5ae266a86ee4307873))
* **remotion:** prod kit for in-picture text overlays, ink lyrics, and media on twos ([33f7ff5](https://github.com/hemi1986/coreslopper/commit/33f7ff5c29cfbbc665085f030bf00a2e2866f6cb))
* **spoken-text:** a script line's spoken text is text, in the project's language (ST-102) ([8107777](https://github.com/hemi1986/coreslopper/commit/81077779f7805c73b8396ce69527989c0a94206e))


### Bug Fixes

* **music-video-outro:** a mistyped timing override is named, not reported as a gap (ST-103) ([4f03516](https://github.com/hemi1986/coreslopper/commit/4f03516764f30150d8731f3c4d6a088f2fbc36ad))
* **music-video-outro:** a post-credits scene needs no text_en; boundedScript instead of shortScript (ST-097) ([3b8caa4](https://github.com/hemi1986/coreslopper/commit/3b8caa4bae76b54f25e89b47e5b9b76c09e92a8f))
* **music-video-outro:** a recorded scene without its track file is refused, not rendered silent (ST-105) ([6ee3598](https://github.com/hemi1986/coreslopper/commit/6ee3598a295dea82a0b668149572d73f830f7d10))
* **music-video-outro:** a render the inputs no longer allow is not a current master (ST-104) ([cd7fd78](https://github.com/hemi1986/coreslopper/commit/cd7fd78ccfc26594ad01db53f61cf31472e27c3a))
* **music-video-outro:** a scene line never takes the id of a song's lyric line (ST-098) ([0277898](https://github.com/hemi1986/coreslopper/commit/0277898d8a8567cbd0bffc0aba99d4b7365f9cf8))
* **music-video-outro:** an override that leaves the scene never locks the project, and the song never reaches into the scene (ST-098) ([a85fce5](https://github.com/hemi1986/coreslopper/commit/a85fce55b5ea864db9cbc7b14e957383a2d17a34))
* **music-video-outro:** only the accepted script.yaml is the post-credits scene; remove takes a broken one (ST-097) ([2e16c37](https://github.com/hemi1986/coreslopper/commit/2e16c37d9837932a00639027964ab4e58e1c1d6f))
* **music-video-outro:** render burns no subtitles into a music video (ST-097) ([1545221](https://github.com/hemi1986/coreslopper/commit/1545221b12cfaad686670f57df89f1e75953b78b))
* **music-video-outro:** scene overrides wait for the track, never move the scene into the song, and ids never clash (ST-098) ([532c40b](https://github.com/hemi1986/coreslopper/commit/532c40b80a8772d2beb5b41e65a1cbd85e798f56))
* **music-video-outro:** skipped stages stay skipped when the post-credits scene changes (ST-098) ([151eaa7](https://github.com/hemi1986/coreslopper/commit/151eaa745c3233a662241a279491ec7dd2fcd932))
* **music-video-outro:** the release status saves a scene deleted by hand before the release starts (ST-097) ([a8081e3](https://github.com/hemi1986/coreslopper/commit/a8081e3c347610fbe960b1cbabe072ddd715eee0))
* **spoken-text:** a dry run plans a recorded music video like the real run, and keys decide for a non-UTF-8 script (ST-102) ([bbd72c9](https://github.com/hemi1986/coreslopper/commit/bbd72c90b53f1302d500a8845ae8b5ba9d063404))
* **spoken-text:** carry a non-UTF-8 recorded scene over and migrate a recorded music video in one run (ST-102) ([7af9963](https://github.com/hemi1986/coreslopper/commit/7af9963aebefc9eccc9fe94e7159bda85eed95d0))
* **spoken-text:** carry a recorded post-credits scene over on every run and name what the migration leaves (ST-102) ([c73f21e](https://github.com/hemi1986/coreslopper/commit/c73f21e97b81203c6f6c4ac08f755cc7f34c96f2))
* **spoken-text:** keep a recorded post-credits scene and refuse files the rename cannot rewrite safely (ST-102) ([9859f89](https://github.com/hemi1986/coreslopper/commit/9859f8901ee9a6195c6d17e9785efe0493054e8b))


### Documentation

* **adr:** 0064 – a script line's spoken text is text, in the project's language ([fc13ad3](https://github.com/hemi1986/coreslopper/commit/fc13ad38337cf8801b121620562db6cfb3d935c0))
* **adr:** 0064 – spoken text is text, in the project's language ([ab127d0](https://github.com/hemi1986/coreslopper/commit/ab127d0a3e12fca002c2f66ec7f2264324bdd21f))
* **music-video-outro:** post-credits scene for music videos – model, ADR 0063, ST-097–ST-101 ([9689781](https://github.com/hemi1986/coreslopper/commit/9689781e704ffa5adefcb69f24bc32f56b5229b5))
* **music-video-outro:** post-credits scene for music videos (ST-097–ST-101) ([92fbf4b](https://github.com/hemi1986/coreslopper/commit/92fbf4b7146e35ccc5e2b2a52f4090d2905ac868))
* **music-video-outro:** the hook is a writer of state.json (ST-097) ([b523f3f](https://github.com/hemi1986/coreslopper/commit/b523f3f0aab7ea238713af633b026032e63ba1a9))
* **readme:** work on one project at a time ([7af2746](https://github.com/hemi1986/coreslopper/commit/7af2746e72ab968040ab7c8b90a982ca313a9323))
* **readme:** work on one project at a time ([2528431](https://github.com/hemi1986/coreslopper/commit/2528431371feab2ded4d7510bc8aa1259c1019bf))
* **spoken-text:** ST-102 – a script line's spoken text is text (ADR 0064) ([a512463](https://github.com/hemi1986/coreslopper/commit/a512463d2f9e3f11588d18208eb4a4b4564047ec))
* **spoken-text:** ST-102 – spoken text is text (ADR 0064) ([f856b66](https://github.com/hemi1986/coreslopper/commit/f856b66fa765ab35b7061996eb59add4db08594d))
* **ST-098:** the user's decisions on a silent scene and skipped stages ([c2d1f32](https://github.com/hemi1986/coreslopper/commit/c2d1f3273d4cb24479377e4556208906fc140a32))
* **ST-106:** tick the gate ([7179e01](https://github.com/hemi1986/coreslopper/commit/7179e01a33b43ac9def432f944c24afc77d9c44c))
* **stories:** post-credits follow-ups (ST-104–ST-106) ([d60f133](https://github.com/hemi1986/coreslopper/commit/d60f133c9d898fc9407136c99a0e36b8a1d4e4b3))
* **stories:** post-credits follow-ups ST-104–ST-106, ST-102 fix decided ([7a980a6](https://github.com/hemi1986/coreslopper/commit/7a980a68e7a0e97f11e619a40d7bb5f7d0a81085))

## [0.17.0](https://github.com/hemi1986/coreslopper/compare/v0.16.0...v0.17.0) (2026-11-29)


### Features

* **h3-full-hd:** bench MiniMax H3 in Full HD and up to 15 s on vast (ST-095) ([0031c48](https://github.com/hemi1986/coreslopper/commit/0031c4810bd31114034af64a2aa31e9533b5db75))
* **h3-full-hd:** bench MiniMax H3 in Full HD and up to 15 s on vast (ST-095) ([913f54b](https://github.com/hemi1986/coreslopper/commit/913f54bf59b7a326f6f641e0ad81230d5e4e2e7c))
* **h3-full-hd:** H3 Full HD on vast as its own catalog model (ST-096) ([6bc0810](https://github.com/hemi1986/coreslopper/commit/6bc0810f8d078e2442fe6cb036ff99cb8b8cf120))
* **h3-full-hd:** H3 Full HD on vast as its own catalog model (ST-096) ([c6ab2b5](https://github.com/hemi1986/coreslopper/commit/c6ab2b5558dd6cb09c18562198714d15e02332cc))
* **model-catalog:** a flat model catalog per purpose with several models per provider (ST-091) ([6c02992](https://github.com/hemi1986/coreslopper/commit/6c0299241abd3a1c4409f20f89bb4313bc8fbc1c))
* **model-catalog:** skills and the stage runner pick no models or workflows (ST-092) ([52e484f](https://github.com/hemi1986/coreslopper/commit/52e484f3cf7fb777c40aca86043bb4a0b066b39a))
* **model-catalog:** the shot card shows the model that made the clip (ST-093) ([9fcbd04](https://github.com/hemi1986/coreslopper/commit/9fcbd04595e7ad49e0665ebdf55cfac6c6800ba9))
* **models:** one model catalog by operation; the user picks provider and model ([1381138](https://github.com/hemi1986/coreslopper/commit/1381138d8b4f29113a6ddf799e39aac941426133))
* **models:** one model catalog by operation; the user picks provider and model ([8c07613](https://github.com/hemi1986/coreslopper/commit/8c076130163b1d4c68e44d6dcb7571b12c53559b))
* **motion-toolkit:** 3D layers get postprocessing effects and a particle component (ST-088) ([e695f6c](https://github.com/hemi1986/coreslopper/commit/e695f6c700f4152759ebfc4f3260b5ec23001d5a))
* **motion-toolkit:** Lottie animations and GSAP kinetic lyrics as motion components (ST-090) ([91f3f06](https://github.com/hemi1986/coreslopper/commit/91f3f06c30bcd2752bf6d63574af40055f6f71d2))
* **motion-toolkit:** Lottie animations and GSAP kinetic lyrics as motion components (ST-090) ([95b4226](https://github.com/hemi1986/coreslopper/commit/95b4226ea7d4c47dcd73d2e9784953cf012fefb2))
* **motion-toolkit:** the agent finds openly licensed images and sounds on Openverse and credits them (ST-089) ([5dcf5d3](https://github.com/hemi1986/coreslopper/commit/5dcf5d3837b205f91580a70a1d6b9cdf0d428a77))
* **motion-toolkit:** vendored motion craft and a style choice the motion agent follows (ST-087) ([aaf867e](https://github.com/hemi1986/coreslopper/commit/aaf867e4e1cdd67ac6014719e9329d256918cacd))
* **motion-toolkit:** vendored motion craft and a style choice the motion agent follows (ST-087) ([9a0ca35](https://github.com/hemi1986/coreslopper/commit/9a0ca35585e5f1042d74ebecdaa02bba8abdb2c7))


### Bug Fixes

* **gpu:** name the cheapest price exactly when rounding hides that it is over the cap ([1273b43](https://github.com/hemi1986/coreslopper/commit/1273b43247aab83d375686f02fb3473a63dd34d1))
* **gpu:** name the cheapest price exactly when rounding hides that it is over the cap ([4c3dd58](https://github.com/hemi1986/coreslopper/commit/4c3dd58a25e54cbeecebffe1674568082cc3eebf))
* **model-catalog:** the shot modal does not autoplay and hides prompts for motion shots (ST-094) ([8408255](https://github.com/hemi1986/coreslopper/commit/84082559301306e3a07aed25e02f39c707560bb4))
* **motion-toolkit:** advance postfx with frame time and dispose particle batches (ST-088) ([eb6b5d3](https://github.com/hemi1986/coreslopper/commit/eb6b5d372efb1bffd390c46deaf4b5194264957d))
* **motion-toolkit:** bound the particle rate, check rendered components and name every parameter error (ST-088) ([fb8ccf9](https://github.com/hemi1986/coreslopper/commit/fb8ccf9ec737487504283a4721dad829b3f5806b))
* **motion-toolkit:** carry the credits into every post that shows the video, one paragraph each (ST-089) ([c679a27](https://github.com/hemi1986/coreslopper/commit/c679a27b2529c4b3413dce5bb76a96de85a9e635))
* **motion-toolkit:** check Lottie files against an allow-list schema (ST-090) ([5a8a192](https://github.com/hemi1986/coreslopper/commit/5a8a192ee2c956cf4039e131eadfd4b4b4e5d80e))
* **motion-toolkit:** close the round-3 Lottie crash paths (ST-090) ([803a96c](https://github.com/hemi1986/coreslopper/commit/803a96cec73afb3966e88726265a8ec68b92de20))
* **motion-toolkit:** harden the Openverse download and write file and sidecar together (ST-089) ([771eaf7](https://github.com/hemi1986/coreslopper/commit/771eaf75aa79b7cd39c2188accef1dcf0a81a4d5))
* **motion-toolkit:** play default presets in an uncontested mixed shot and import renderedMotionComponents from one module (ST-090) ([005fe84](https://github.com/hemi1986/coreslopper/commit/005fe849f7fc748823f59dbc48eea3c4c160d9d6))
* **motion-toolkit:** refuse Lottie files with expressions, linked images or a broken header, play them with the light player, and give each mixed layer its own props (ST-090) ([63f6916](https://github.com/hemi1986/coreslopper/commit/63f69164e22793424dc08eb41a3c84220e91b546))
* **motion-toolkit:** release the Lottie load handle on unmount, name the motion file rewrite and state the GSAP terms (ST-090) ([a7e2aa4](https://github.com/hemi1986/coreslopper/commit/a7e2aa4d83922001696845759d10a0a1210f1a78))
* **motion-toolkit:** share one credit mapping with publish and fail a sidecar licence outside the filter (ST-089) ([5a93884](https://github.com/hemi1986/coreslopper/commit/5a93884c9ca4a9306f8762ee02090fe77ce383d8))
* **tests:** keep the shipped vast-workflows test off the repo-only runtime-files script ([269ecf5](https://github.com/hemi1986/coreslopper/commit/269ecf55151fbc8965b5d4865d5fac94cb3edc2b))
* **tests:** keep the shipped vast-workflows test off the repo-only runtime-files script ([4fa3f46](https://github.com/hemi1986/coreslopper/commit/4fa3f46e73f7586e40cbe451df33b92635bf4d46))


### Documentation

* describe the model catalog by operation, not roles and provider alternatives (ADR 0062) ([db9c94b](https://github.com/hemi1986/coreslopper/commit/db9c94b737acaf614621ca9144c016b89e260de8))
* describe the model catalog by operation, not roles and provider alternatives (ADR 0062) ([22580d4](https://github.com/hemi1986/coreslopper/commit/22580d4396661f71a66199601556c166dcbb637a))
* **glossary:** add Openverse Sidecar (ST-089) ([e2a42cd](https://github.com/hemi1986/coreslopper/commit/e2a42cdbb86742c44b6f8d410527fff0eaf1830e))
* **motion-toolkit:** say where a VfxParticles layer's props go (ST-088) ([3482253](https://github.com/hemi1986/coreslopper/commit/3482253a1c8363168225c44372cc157c1289bf1e))
* **motion-toolkit:** specify the motion toolkit (ST-087..ST-090) ([805cc0c](https://github.com/hemi1986/coreslopper/commit/805cc0ce1cddbb667e885b80da9b4ee84393874c))
* **ST-087:** tick the sandbox checks the user ran ([993e2bb](https://github.com/hemi1986/coreslopper/commit/993e2bbabc8eb8efe115cc92529bf366926980e0))
* **ST-095:** name the catalog, not roles, after ADR 0062 ([d55bddc](https://github.com/hemi1986/coreslopper/commit/d55bddca8b8f529fb175f6a25d404944b6bb0243))
* **stories:** model catalog and H3 Full HD stories (ST-091..ST-096) ([3f42d5e](https://github.com/hemi1986/coreslopper/commit/3f42d5eb74cdd438e0fed54d6506a98fbd949fe9))
* **stories:** model catalog and H3 Full HD stories (ST-091..ST-096) ([b1996f8](https://github.com/hemi1986/coreslopper/commit/b1996f88eb826090c4cc9320c259126fb4db28f5))

## [0.16.0](https://github.com/hemi1986/coreslopper/compare/v0.15.0...v0.16.0) (2026-11-29)


### Features

* **model-choice:** generation runs on the project's model choice, a shot may override it (ST-080) ([8215cc0](https://github.com/hemi1986/coreslopper/commit/8215cc01a39bf4b80142968bbeb732f70dd35d44))
* **model-choice:** pick provider and model for keyframes, clips and lip-sync in the wizard (ST-079) ([066dd4b](https://github.com/hemi1986/coreslopper/commit/066dd4b7577540900bd839c054570604be061c44))
* **model-choice:** the contact sheet shows each shot's provider and model (ST-081) ([8c283d9](https://github.com/hemi1986/coreslopper/commit/8c283d964a6c8c5f8f043f3fa3980912494d3b78))
* **shot-workbench:** a shot's card opens its keyframe, clip attempts and prompts (ST-083) ([7c3d032](https://github.com/hemi1986/coreslopper/commit/7c3d032da1b42be10f43df1ce6f128bee54c099d))
* **shot-workbench:** add a shot note with numbered marks and changes in the shot modal (ST-084) ([7160008](https://github.com/hemi1986/coreslopper/commit/71600083924783c0b5272e146f188d1db32b8ddd))
* **shot-workbench:** send the contact sheet's shot notes to the agent as one round (ST-085) ([e1be508](https://github.com/hemi1986/coreslopper/commit/e1be508de95f38f4cabca05c146273d85b361fe4))
* **shot-workbench:** the agent answers shot rounds, also in a running session (ST-086) ([1042932](https://github.com/hemi1986/coreslopper/commit/10429327e4b9f995ba5afc639bad1377e59d174e))
* **shot-workbench:** the contact sheet shows a still for motion and footage shots (ST-082) ([36e7302](https://github.com/hemi1986/coreslopper/commit/36e730288292b2e8d0b31b73e65fc8300c8823ca))


### Bug Fixes

* **contact-sheet:** ignore and remove a leftover error of a current still ([7c468b4](https://github.com/hemi1986/coreslopper/commit/7c468b4071766b422cf3156c8de18de9fe9ea7fa))
* **model-choice:** leave a review target that is not a shot id out of the queue item (ST-080) ([ecfc98d](https://github.com/hemi1986/coreslopper/commit/ecfc98deea0864473bd1f6ce745ced57a4331be5))
* **model-choice:** offer only providers with a catalog model in the wizard's model rows ([6f338b0](https://github.com/hemi1986/coreslopper/commit/6f338b0f4cf7bac4d2aa3ad29d16ac6c26ec0731))
* **model-choice:** refuse a batch item whose shot is not in the storyboard ([848d527](https://github.com/hemi1986/coreslopper/commit/848d527f49f3b7756a5df06f1d911347016634c1))
* **model-choice:** reject a model choice whose provider differs from the providers field ([801b82d](https://github.com/hemi1986/coreslopper/commit/801b82db9578c62b982423d2726cd94e7fb7218b))
* **model-choice:** warn that a models override has no effect under a model choice ([bf96768](https://github.com/hemi1986/coreslopper/commit/bf967685d5ffcb79141fcdfed4d4defbb779c2d4))
* **shot-notes:** trim a prompt change, limit it, and drop one equal to the shot's prompt ([ecc1b9d](https://github.com/hemi1986/coreslopper/commit/ecc1b9d7616c4ba0f972e459baebe68ff1a7abe4))
* **shot-round:** skip draft notes whose shot left the storyboard instead of refusing the send ([8fb46af](https://github.com/hemi1986/coreslopper/commit/8fb46af2acf45be721bf1c5502daec5b1cbaee64))
* **shot-workbench:** a provider named like an Object.prototype key offers no model, a 400 not a 500 (ST-084) ([614103a](https://github.com/hemi1986/coreslopper/commit/614103a7704443454064b7b9503a7936b0ac83bc))
* **shot-workbench:** check review-apply's storyboard before writing it atomically, keep round paths inside the project, and name the shot of a prompts field it cannot write (ST-086) ([1eaa491](https://github.com/hemi1986/coreslopper/commit/1eaa49178fff2f6c4b02cc09e6f02c80f4f882fb))
* **shot-workbench:** decode a shot's picture with a 30 s timeout, below the review lock's stale limit (ST-085) ([6cdb24d](https://github.com/hemi1986/coreslopper/commit/6cdb24d5e11e231dbc18a38343be1f97fe385121))
* **shot-workbench:** name a broken shot notes file relative to the project, and read it from its own module without an import cycle (ST-084) ([b34164c](https://github.com/hemi1986/coreslopper/commit/b34164cac272a9e3e4825c2d3ec85d9aaf2dde97))
* **shot-workbench:** pair same-seed attempts with manifest lines in order, guard a line's references, keep queue paths inside the project (ST-083) ([de3bca2](https://github.com/hemi1986/coreslopper/commit/de3bca283180cf662d0386fb0c6b2b8160eedf59))
* **shot-workbench:** refuse a shot note id that cannot name a file in the round folder (ST-085) ([8b84c4a](https://github.com/hemi1986/coreslopper/commit/8b84c4a3bc76ac1c59fc0bbf4193881e79eafe9e))
* **shot-workbench:** run the round hook from the workspace root, claim each round once under parallel steps, and print only plain names (ST-086) ([d1f0af7](https://github.com/hemi1986/coreslopper/commit/d1f0af756811ddcf03764c6fd6838fbbac7ee92f))
* **shot-workbench:** stills compare every asset of a shot, refuse assets outside, and show a short error (ST-082) ([96b2b60](https://github.com/hemi1986/coreslopper/commit/96b2b609a8fd733b595379dbe5d9b06aa937fccb))
* **shot-workbench:** the shot modal's backdrop uses a colour token (ST-083) ([a7cfd9a](https://github.com/hemi1986/coreslopper/commit/a7cfd9ada6773fb18414b472c059b34e20385c24))


### Documentation

* **domain:** quote an invariant that YAML read as a map (ST-079) ([4ccc8d1](https://github.com/hemi1986/coreslopper/commit/4ccc8d1e96cdd1ee05fb044cbf5b94c7dcfcda1b))
* **shot-workbench:** pass a mark's text to patch in single quotes (ST-086) ([72ac03b](https://github.com/hemi1986/coreslopper/commit/72ac03b9628c4a34b74aa481c252c9f8886a2596))
* **stories:** specify model choice and the shot workbench ([80cbd66](https://github.com/hemi1986/coreslopper/commit/80cbd669b3c5eb5fd6c0c0f7c80f17e717667f5a))

## [0.15.0](https://github.com/hemi1986/coreslopper/compare/v0.14.0...v0.15.0) (2026-11-29)


### Features

* **vast-gpu:** a GPU under the price cap is rented and becomes ready (ST-071) ([d837048](https://github.com/hemi1986/coreslopper/commit/d837048dfb8327385d5690c9893e53f08b818465))
* **vast-gpu:** A reference-to-video clip runs on the rented GPU at no project cost (ST-074) ([1e32352](https://github.com/hemi1986/coreslopper/commit/1e32352ad1e59be29ae7e312ad617d1b3e76b02b))
* **vast-gpu:** a rental left behind by a crash is shut down (ST-072) ([a4a714e](https://github.com/hemi1986/coreslopper/commit/a4a714e20e3799268c333eaa928744d734685b3f))
* **vast-gpu:** a vanished rental puts the item back and stops the run (ST-075) ([a6ad998](https://github.com/hemi1986/coreslopper/commit/a6ad998a581264e14514486028787ba583d7309c))
* **vast-gpu:** choose MiniMax H3 on vast.ai when creating a production (ST-078) ([2abcda4](https://github.com/hemi1986/coreslopper/commit/2abcda458f4bfa7bfd6675178a46c3e4d6c96a32))
* **vast-gpu:** gpu down in the CLI, the rental record from gpu up, failed and unknown-cost shutdowns (ST-072) ([dad659f](https://github.com/hemi1986/coreslopper/commit/dad659f6b72959dc0cade0fec15f2dd282414b35))
* **vast-gpu:** gpu up names the ready rental in .env, gpu down and the watchdog remove it; a vast batch outside a queue keeps the rental busy; the watchdog and doctor read providers with the schema (ST-074) ([c2a0f48](https://github.com/hemi1986/coreslopper/commit/c2a0f48a994667ba86296d158b36a3e3109af281))
* **vast-gpu:** gpu up records when the rental became ready; the watchdog counts idle time from it and from the last vast generation (ST-073) ([dc70ecf](https://github.com/hemi1986/coreslopper/commit/dc70ecf24f746e0328098a54f1446445dc18a8d1))
* **vast-gpu:** no ComfyUI restart for the vast GPU (ST-075) ([660b30a](https://github.com/hemi1986/coreslopper/commit/660b30a76f1eb99ff05d903f873aeac250d5546f))
* **vast-gpu:** no offer under the price cap rents nothing; an active rental is not rented twice; a rental not ready within 20 minutes is shut down (ST-071) ([0b048a6](https://github.com/hemi1986/coreslopper/commit/0b048a68b3937596a898e709eec36cde8f8ccbb4))
* **vast-gpu:** ship the tagged MiniMax H3 workflows for vast, lip-sync included, and the H3 prompt guide (ST-076) ([5c38e9b](https://github.com/hemi1986/coreslopper/commit/5c38e9b273dd40b1d313d77c8ec98692782a5a0d))
* **vast-gpu:** shutting down destroys the rental and records its cost (ST-072) ([206b444](https://github.com/hemi1986/coreslopper/commit/206b4443aeb96be7e1074dd21c5597a81da0be40))
* **vast-gpu:** the vast GPU chip and panel in the board (ST-077) ([246e18d](https://github.com/hemi1986/coreslopper/commit/246e18d3c6528c1aeb55d79aa51bdc9248806358))
* **vast-gpu:** the watchdog round runs the GPU check and records a shutdown under Activity (ST-073) ([3c5d0fd](https://github.com/hemi1986/coreslopper/commit/3c5d0fd83297f188757d87c874048e1707ed990e))
* **vast-gpu:** the watchdog shuts down an idle or overdue GPU rental, and keeps one with pending vast items (ST-073) ([dbdec7c](https://github.com/hemi1986/coreslopper/commit/dbdec7cc8cd2c61b911ccea3106a6205ac78474e))
* **vast-gpu:** without an active rental nothing is shut down (ST-072) ([23dce0b](https://github.com/hemi1986/coreslopper/commit/23dce0b4483804c9e5f29c2b845f21c04231b4c2))


### Bug Fixes

* **vast-gpu:** a rental that vanishes during the download puts the item back and stops the run; the 530 is read from the status, the cause is logged, the unused unreachableHint is gone (ST-075) ([c28e18a](https://github.com/hemi1986/coreslopper/commit/c28e18aba11cfdb9a53d90b45fcdea10708c6c44))
* **vast-gpu:** match the live vast.ai API – v1 instance list, offer fields, real readiness ([b4ffd9f](https://github.com/hemi1986/coreslopper/commit/b4ffd9f982f1fc4afa33d735def47a3419764976))
* **vast-gpu:** review round 1 – a missing key is a 400 refusal on every GPU route, a throwing progress callback changes nothing, a boot-overdue rental is flagged, running vast markers count as waiting, the board's rent refusal has no lock path, a partial shutdown names what went down (ST-077) ([c535fbd](https://github.com/hemi1986/coreslopper/commit/c535fbd11e5e2fe6c1867d2e27170b73f0022d1b))
* **vast-gpu:** review round 1 – one record per rental, a boot that gpu down ended, a durable record, 404 on destroy, the rental's own price, a corrupt record refuses the rent, an unrecorded shutdown reported once (ST-072) ([1c9847a](https://github.com/hemi1986/coreslopper/commit/1c9847ae0ad72599a9abb679a666b5f9a6db69bb))
* **vast-gpu:** review round 1 – the max runtime holds with a broken rental record or an invalid limit, no idle shutdown while booting, a fresh queue read before an idle shutdown, the closed record's reason, a warning for a rental without a start, invalid limits under Activity (ST-073) ([5569941](https://github.com/hemi1986/coreslopper/commit/5569941d16daf08013bd1ddb2976248d2d0e4c62))
* **vast-gpu:** review round 1 – the notice offers Rent GPU only while the GPU is off, Shut down for a boot-overdue rental, a partial shutdown shown, German panel strings (ST-077) ([e48be5c](https://github.com/hemi1986/coreslopper/commit/e48be5c0f848acc39e121eeb39099fb3a4bd952c))
* **vast-gpu:** review round 1 – token never over plain HTTP, uncertain rent, failed shutdown, rent lock, dead boot states, interrupts (ST-071) ([edd4bc0](https://github.com/hemi1986/coreslopper/commit/edd4bc0146b7c5c11b2401b58812e498d07bab23))
* **vast-gpu:** review round 2 – a 404 for a booting rental with an open record is a failed boot, shut down and recorded; destroyed is a boolean (ST-072) ([c39b5d5](https://github.com/hemi1986/coreslopper/commit/c39b5d5624894ac07a9ef9d5ba5994d9d4caa347))
* **vast-gpu:** review round 2 – Ctrl-C during the create, atomic lock takeover, repeated label lookup, tunnel rediscovery (ST-071) ([fa292af](https://github.com/hemi1986/coreslopper/commit/fa292af07cf4bb6afb9f5336e184300f141614e6))


### Documentation

* **vast-gpu:** discover a rented GPU on vast (ST-070..ST-078) ([4a1827b](https://github.com/hemi1986/coreslopper/commit/4a1827b4fa1267c0cf33a19384c270dbf8dd6ad0))
* **vast-gpu:** gpu up and gpu down, and the rental record gpu/rentals.json in the workspace map (ST-072) ([126db2b](https://github.com/hemi1986/coreslopper/commit/126db2be909507bee6e5b86fff3a71f1f7a6452f))
* **vast-gpu:** lip-sync on vast in ST-076, resolve HS-269..HS-271 (ST-070) ([65b1b91](https://github.com/hemi1986/coreslopper/commit/65b1b91a6ce1166456d8e1789c8bbb716e5788b6))
* **vast-gpu:** record ENABLE_HTTPS on the portal as unverified, a check for the first live rental (ST-071) ([05cc104](https://github.com/hemi1986/coreslopper/commit/05cc1049360185dc47571e7de104830e4f252ad1))
* **vast-gpu:** spike MiniMax H3 on a rented vast.ai GPU – access, workflows, lip-sync (ST-070) ([decd1e2](https://github.com/hemi1986/coreslopper/commit/decd1e21dd35bdaa6cd2d8a714b49b02e8630e76))
* **vast-gpu:** Spike: MiniMax H3 on a rented vast.ai GPU – access, workflows, lip-sync (ST-070) ([a695a57](https://github.com/hemi1986/coreslopper/commit/a695a57ab6bda3e25b555f243e8488f07d27aa31))

## [0.14.0](https://github.com/hemi1986/coreslopper/compare/v0.13.0...v0.14.0) (2026-11-28)


### Features

* **asset-library:** a wizard adds a library sound and sets its cue while it plays (ST-066) ([b1eb2ed](https://github.com/hemi1986/coreslopper/commit/b1eb2ed77d2058e50443945682ac3781ca22fc4f))
* **asset-library:** a wizard creates or imports library sets (ST-065) ([31aec48](https://github.com/hemi1986/coreslopper/commit/31aec48c6e3345bf01ab40d51362948d4263689f))
* **asset-library:** select several library entries in a list and delete them at once (ST-063) ([19e6259](https://github.com/hemi1986/coreslopper/commit/19e625917a71049d07c53b5ce06aaf75eda39b24))
* **asset-library:** select several library entries in a list and delete them at once (ST-063) ([e62a8e8](https://github.com/hemi1986/coreslopper/commit/e62a8e8f2603982f16096ba7c4cc731c0db4867c))
* **asset-library:** the board's Characters view is a searchable, filterable table (ST-060) ([78e040e](https://github.com/hemi1986/coreslopper/commit/78e040edd8f2f7dec4a7d5800dc6ea0d3a30eca5))
* **asset-library:** the board's Sets view is a searchable, filterable table (ST-061) ([ab94f2d](https://github.com/hemi1986/coreslopper/commit/ab94f2dbaaadafe691bdc2b759664175ef1f47e5))
* **asset-library:** the board's Sounds view is a searchable, filterable table with playback (ST-062) ([ec51013](https://github.com/hemi1986/coreslopper/commit/ec5101309a81f358ef5ff63e74ac9def4af93d7e))
* **asset-library:** the New chooser offers the library, and a wizard creates or imports characters (ST-064) ([71deae5](https://github.com/hemi1986/coreslopper/commit/71deae56e2c6ce1c6f1dd00185f9c63edf8d6c17))
* **demo-projects:** a demo cannot be approved (ST-068) ([21cd8cf](https://github.com/hemi1986/coreslopper/commit/21cd8cff5437cfaebd16ddca6776aea8caefbf87))
* **demo-projects:** a demo's release day is free for another release (ST-068) ([176e3b5](https://github.com/hemi1986/coreslopper/commit/176e3b51856ede508a43da83d027d0ad38b5f7ca))
* **demo-projects:** a public project is still approved and posted (ST-068) ([39b82ab](https://github.com/hemi1986/coreslopper/commit/39b82abe1ecb54e4fb190d2552bb05bd39945586))
* **demo-projects:** demo productions are marked and make no work (ST-067) ([a28f319](https://github.com/hemi1986/coreslopper/commit/a28f319217d51867abef94ffd80659e66c98b825))
* **demo-projects:** the autopilot leaves a demo alone (ST-068) ([1fb9490](https://github.com/hemi1986/coreslopper/commit/1fb949067f8f13589036a1809088cce2fd33e22d))
* **demo-projects:** the board hides demo productions unless Show demos is on (ST-069) ([7567eb2](https://github.com/hemi1986/coreslopper/commit/7567eb28ab3644ee001db2a7ee21e943de74b268))


### Bug Fixes

* **asset-library:** a retried upload sends only the files that did not land (ST-064) ([8e6c6c1](https://github.com/hemi1986/coreslopper/commit/8e6c6c10f7bd7883beba6fdee9cac0e4703fe902))
* **asset-library:** mark name and description as required in the character wizard (ST-064) ([ccbcfd4](https://github.com/hemi1986/coreslopper/commit/ccbcfd452213224e56457cb2f674d3d82d3cb943))
* **asset-library:** store the cue and trim the user set, refuse a non-number in the sound wizard (ST-066) ([2ecc7b2](https://github.com/hemi1986/coreslopper/commit/2ecc7b241584d3880e345fde9b355447e2cd9253))


### Documentation

* **asset-library:** specify the asset library stories (ST-060–ST-066) ([54fc88e](https://github.com/hemi1986/coreslopper/commit/54fc88e49c54687ba7cc07a18fc985e0b1c0c876))
* **demo-projects:** a demo production is not released (ST-068) ([102d39c](https://github.com/hemi1986/coreslopper/commit/102d39c9464063b0237e2a0ebe0ee26a65fe250a))
* **demo-projects:** specify demo productions (ST-067–ST-069) ([c32d505](https://github.com/hemi1986/coreslopper/commit/c32d5058e20807bb67957bc553b1b503edd2dba8))

## [0.13.0](https://github.com/hemi1986/coreslopper/compare/v0.12.0...v0.13.0) (2026-11-28)


### Features

* **board-redesign:** the board has a top navigation and uses the full width (ST-056) ([efd730c](https://github.com/hemi1986/coreslopper/commit/efd730cca49e1f1f935775746ba17dde83d675cc))
* **board-redesign:** the board's "Werkstatt" look (ST-059) ([036713c](https://github.com/hemi1986/coreslopper/commit/036713ccc0075450f6e568134fe5548ed68e7263))
* **board-redesign:** the board's project list with search, filters and series grouping (ST-057) ([e1e82c8](https://github.com/hemi1986/coreslopper/commit/e1e82c8385dd0f41f41d3d6df3849b5c2e4132f5))
* **platform-formats:** a caption over 120 characters breaks a rule (ST-044) ([6d6f7b5](https://github.com/hemi1986/coreslopper/commit/6d6f7b5e93ebeecb71b121180956b4b6192858d7))
* **platform-formats:** a missing TikTok text is a TODO (ST-048) ([872fdb3](https://github.com/hemi1986/coreslopper/commit/872fdb38629a97bd8898d2236d0b683e3f64cbf5))
* **platform-formats:** a short episode is planned on five platforms on the release day (ST-048) ([a8cb9ae](https://github.com/hemi1986/coreslopper/commit/a8cb9ae919c6c82854ceb51c4fffa7504f2d280e))
* **platform-formats:** a short episode's folder holds one video and its covers (ST-048) ([2d28451](https://github.com/hemi1986/coreslopper/commit/2d284516a321b318774748f650fada9032d528e1))
* **platform-formats:** a short episode's teaser is cut from its master (ST-048) ([a9bb1c4](https://github.com/hemi1986/coreslopper/commit/a9bb1c48d0ea017de34f1e34268f456a796c03b8))
* **platform-formats:** a short episode's YouTube post asks for the series playlist (ST-053) ([66b6e8f](https://github.com/hemi1986/coreslopper/commit/66b6e8f0ecd807639e6a4e8db1ec6e59a18dedd2))
* **platform-formats:** a story with a video carries its caption (ST-044) ([ba124e8](https://github.com/hemi1986/coreslopper/commit/ba124e8279769549aad0cd27ab75c792927bf707))
* **platform-formats:** a story with only an image has no caption (ST-044) ([1e4e841](https://github.com/hemi1986/coreslopper/commit/1e4e84163d340610b2308d3da94b859e78cf2b2d))
* **platform-formats:** a story without a caption is complete (ST-044) ([03e549d](https://github.com/hemi1986/coreslopper/commit/03e549d7ffee303d25ed9464e33e130f3ac8273d))
* **platform-formats:** one up-to-3-minutes rule for the release shape, the Reel and publish (ST-049) ([145d047](https://github.com/hemi1986/coreslopper/commit/145d04712b3bb521ff11b9761f743efbab60febf))
* **platform-formats:** QA expects the thumbnails and covers of the release shape (ST-050) ([f0ccd64](https://github.com/hemi1986/coreslopper/commit/f0ccd64efe910b31bfc11f29299b842469a12797))
* **platform-formats:** the board lists YouTube hashtags comma-separated without "#" (ST-043) ([96d3584](https://github.com/hemi1986/coreslopper/commit/96d358412a1c788795ceaa775f4ba6d8b28fc3e2))
* **platform-formats:** the main video goes to Instagram as a Reel only up to 3 minutes (ST-045) ([b87c732](https://github.com/hemi1986/coreslopper/commit/b87c7324454686f4281d647b282c0c5dcfea1c3d))
* **platform-formats:** the microsite data names the video's aspect (ST-054) ([99d0660](https://github.com/hemi1986/coreslopper/commit/99d06608c985c88554e99efc6ef127cefdcf449d))
* **platform-formats:** the release board names the release shape and shows only its platforms (ST-052) ([dffbc21](https://github.com/hemi1986/coreslopper/commit/dffbc21e9321879704fa6711f162c482ccc0e6dc))
* **platform-formats:** the release package records whether an episode is a short episode (ST-047) ([a68769b](https://github.com/hemi1986/coreslopper/commit/a68769bbf2c5b40a44501601e7f4aa6eedcfdc8e))
* **platform-formats:** the release shape is kept once the release has started (ST-051) ([9102fa1](https://github.com/hemi1986/coreslopper/commit/9102fa1b8fdb02d60b63f7ba2532024c9eb211a4))
* **platform-formats:** the story caption on the board and in the folder texts (ST-044) ([c6cc182](https://github.com/hemi1986/coreslopper/commit/c6cc182d8bb07c75a31252c6db3dc604f889624e))
* **platform-formats:** the vertical version is the one Short (ST-049) ([c64d93e](https://github.com/hemi1986/coreslopper/commit/c64d93e6d453e02e51636bdc486b45226526183d))
* **platform-formats:** the X post carries the main video by default (ST-046) ([b4586fb](https://github.com/hemi1986/coreslopper/commit/b4586fb44b0a01ebb2a6984e9141c7f0d8fc1eac))


### Bug Fixes

* **board-redesign:** a malformed percent sequence in the address is a 400 (ST-058) ([8fd1619](https://github.com/hemi1986/coreslopper/commit/8fd1619292246f40dc57b84c5548ccd90faee9e1))
* **board-redesign:** a pasted list address with a stray % opens, reset and count follow the search (ST-057) ([6acf488](https://github.com/hemi1986/coreslopper/commit/6acf488d0cff39e8d0d53ead52eb5e4aec5507ea))
* **board-redesign:** an address that is no URL is a 400 (ST-058) ([d6d9641](https://github.com/hemi1986/coreslopper/commit/d6d964100c4c05996d11833e36049b733c54946d))
* **board-redesign:** the board's contact sheet shows each shot's keyframe (ST-058) ([03b921b](https://github.com/hemi1986/coreslopper/commit/03b921b1e876d0a47b09ff8f53a0a7265513c002))
* **board-redesign:** the contact sheet names the project, not the storyboard, when the project is invalid (ST-058) ([e384fde](https://github.com/hemi1986/coreslopper/commit/e384fde114087ccaa4da413afdf27d5974ceeaae))
* **episode:** keep text_en on pause lines and subtitle it ([8301813](https://github.com/hemi1986/coreslopper/commit/8301813671acc9224d43d413f9603975e37e9e0f))
* **episode:** keep text_en on pause lines and subtitle it ([037d544](https://github.com/hemi1986/coreslopper/commit/037d5440b628eab98aa7ec71f6d8270cb15acd92))
* **platform-formats:** a board checklist tick is no done mark (ST-051) ([0aa5712](https://github.com/hemi1986/coreslopper/commit/0aa5712090f58d7895599cc8c944e98e6b80c46d))
* **platform-formats:** a series playlist takes only an http(s) URL and a one-line title (ST-053) ([9d29d69](https://github.com/hemi1986/coreslopper/commit/9d29d692830f5adfdb6a0c95f684884d3be0dde2))
* **platform-formats:** a short episode's texts name its missing master render (ST-048) ([bb8f01e](https://github.com/hemi1986/coreslopper/commit/bb8f01ed394a05e21745e8316324b657d2e057a6))
* **platform-formats:** a started release with an unreadable manifest changes nothing (ST-051) ([b046520](https://github.com/hemi1986/coreslopper/commit/b0465209927624c02e0e087a72ad4094e65535de))
* **platform-formats:** an X release post without a reply waits for no YouTube URL in the autopilot (ST-046) ([c50963d](https://github.com/hemi1986/coreslopper/commit/c50963d285e59d7e3e2cea8ba3b5fe9ea23e5e46))
* **platform-formats:** announcement story caption, unused-text warnings, short-episode publish (ST-055) ([78ab006](https://github.com/hemi1986/coreslopper/commit/78ab0063d78edb29499e60ffe355717fe9da8f24))
* **platform-formats:** one release form plans the vertical version alike in release, the calendar, the plan and publish (ST-049) ([2863a13](https://github.com/hemi1986/coreslopper/commit/2863a13947099355668ccc1afbbbc38055455f46))
* **platform-formats:** QA checks the vertical version up to 3 minutes as the one Short (ST-049) ([0549870](https://github.com/hemi1986/coreslopper/commit/0549870ec709497a4112bb449150b4408dd3be14))
* **platform-formats:** the board and the thumbnail help name no Instagram feed post (ST-055) ([da1b2e0](https://github.com/hemi1986/coreslopper/commit/da1b2e035a1d51d3cc6e1c9f1d2006b1b8cd4175))
* **platform-formats:** the board links a playlist URL whatever the case of its scheme (ST-053) ([496e681](https://github.com/hemi1986/coreslopper/commit/496e681d22f2b861363ec0cadd4942a36971da50))
* **platform-formats:** the release plan, the calendar and the text checks require the release shape (ST-048) ([2cdb591](https://github.com/hemi1986/coreslopper/commit/2cdb5913431515f446ce7cf8e35e2bda8dc5a54f))
* **platform-formats:** the X release post's calendar label fits a post without a reply (ST-046) ([cf90589](https://github.com/hemi1986/coreslopper/commit/cf905895f5607f2111982abe8f981d10f5222cf5))
* **subtitles:** wrap burned-in cues once, balanced ([90db59e](https://github.com/hemi1986/coreslopper/commit/90db59ee1bdf479adfcf2607dd4a4b9c15d28005))
* **subtitles:** wrap burned-in cues once, balanced ([0883a32](https://github.com/hemi1986/coreslopper/commit/0883a32562500e6cb5a82bbf21c90ade5e762554))


### Documentation

* **adr:** accept the proposed ADRs 0037–0048, 0051 and 0053 ([3c425b7](https://github.com/hemi1986/coreslopper/commit/3c425b79aa36d19ec861f1a5a3c60f6d60e84a9d))
* **adr:** accept the proposed ADRs 0037–0048, 0051 and 0053 ([89a2c29](https://github.com/hemi1986/coreslopper/commit/89a2c29eabc49136e70ebc226cb0d5eb2d0e0542))
* **adr:** record each ADR's status in frontmatter ([91d9336](https://github.com/hemi1986/coreslopper/commit/91d93366339126b5699d4bf377d38c7721499c68))
* **adr:** record each ADR's status in frontmatter ([17c2905](https://github.com/hemi1986/coreslopper/commit/17c2905d779975fb7d633ea44df73128283b66d5))
* **board-redesign:** the board page seam in the catalog, one German term for the release-day column (ST-057) ([1ba82d3](https://github.com/hemi1986/coreslopper/commit/1ba82d38e4c48a081751fbe01a234b16b54cc853))
* **board-redesign:** the contact sheet's read model, conventions and G-70 (ST-058) ([4ebdcd5](https://github.com/hemi1986/coreslopper/commit/4ebdcd5367f433b84d0399a89b52a4436cb324de))
* **board:** plan the board redesign ([a041a92](https://github.com/hemi1986/coreslopper/commit/a041a92bdb7c3383e68ac85eed02cfdd6feb4fb8))
* **board:** plan the board redesign – top navigation, project list, contact sheet keyframes ([da3cdb3](https://github.com/hemi1986/coreslopper/commit/da3cdb3fe2d04ef327961eeacf3848d3a6499410))
* **platform-formats:** the release checks list the unused-texts row (ST-055) ([b7f8a66](https://github.com/hemi1986/coreslopper/commit/b7f8a66c897fb77114467e744db49b8b298d0238))
* **platform-formats:** the release skill and the platform docs follow the release shapes (ST-055) ([07b4685](https://github.com/hemi1986/coreslopper/commit/07b46853bdefe3a081c5c86776726fb28f04ec9c))
* **platform-formats:** the story caption in the release skill and the platform notes (ST-044) ([01a41f0](https://github.com/hemi1986/coreslopper/commit/01a41f089042a1b374c8689af7fabebcca5d9cee))
* **platform-formats:** the video-qa completion criterion follows the release shape (ST-055) ([f3164ff](https://github.com/hemi1986/coreslopper/commit/f3164ff0440350f7ff3a52558c04f8b6058b312a))
* **platform-formats:** the X post's main video and optional reply in the release skill and the platform notes (ST-046) ([ddb3ced](https://github.com/hemi1986/coreslopper/commit/ddb3ced26a13409931127663266f834244c782fd))
* **platform-formats:** the X upload data's reply is optional in its schema comment (ST-046) ([8a5f410](https://github.com/hemi1986/coreslopper/commit/8a5f41093e5ce6acaf7f88b2db9d4cc0dc504766))
* **release:** plan release shapes and short episodes ([e967590](https://github.com/hemi1986/coreslopper/commit/e967590fddea2e8973710c8ff6fc56fbd41a4066))
* **release:** plan release shapes and short episodes ([c1e9554](https://github.com/hemi1986/coreslopper/commit/c1e955402f7a553cd4c96029360727a24e7b2472))
* **stories:** fold the marathon 2026-11-27-2 review leftovers into open stories ([843098f](https://github.com/hemi1986/coreslopper/commit/843098fdfc244bc677b95dbabc877a01a587ae8b))
* **stories:** fold the marathon 2026-11-27-2 review leftovers into open stories ([743d8d1](https://github.com/hemi1986/coreslopper/commit/743d8d18f5014da8421600c2b0374aaa48ed7565))

## [0.12.0](https://github.com/hemi1986/coreslopper/compare/v0.11.0...v0.12.0) (2026-11-26)


### Features

* **episode:** fill every scene with its ambience bed without gaps ([790adc0](https://github.com/hemi1986/coreslopper/commit/790adc0778bd801ef730f354030cc58cf0012775))
* **render:** mix per-shot sound cues under a true-peak limiter ([5e08c50](https://github.com/hemi1986/coreslopper/commit/5e08c5096d399a45dcd548ab5047c9ef9b378f96))
* shot sound cues, gap-free ambience beds, true-peak-safe Shorts ([6edb887](https://github.com/hemi1986/coreslopper/commit/6edb8871348cc236404b11dd72d2328bff8e76a4))


### Bug Fixes

* **release:** keep Shorts and the teaser under the true-peak target ([edd25df](https://github.com/hemi1986/coreslopper/commit/edd25dff3a938b31a6cbe046aa5ba1f4bdb65b94))

## [0.11.0](https://github.com/hemi1986/coreslopper/compare/v0.10.1...v0.11.0) (2026-11-26)


### Features

* **release:** persist one release post plan in the manifest ([35b446b](https://github.com/hemi1986/coreslopper/commit/35b446bb504446f15fb878582888f45378697343))


### Bug Fixes

* **budget:** check canon batches against the uncommitted series budget ([a68115c](https://github.com/hemi1986/coreslopper/commit/a68115c4d1fae97ed9467e22426f16b4f5150bc1))


### Documentation

* **adr:** accept the architecture review's ADRs (candidate 08) ([07db100](https://github.com/hemi1986/coreslopper/commit/07db100d33f366962cf473c83f90f607107929e5))
* **adr:** note candidate 06 closes the spend and estimate gaps ([79c6bbe](https://github.com/hemi1986/coreslopper/commit/79c6bbe315370459143ac0dd7b79c8eb8b8601ef))
* **adr:** record the one library lifecycle (candidate 02) ([8190b55](https://github.com/hemi1986/coreslopper/commit/8190b557b67f4b69ca9b1ef033c9b4cb81b2a898))
* **library:** record the one-library-lifecycle design (ADR 0056) ([25468a0](https://github.com/hemi1986/coreslopper/commit/25468a00302c0848bc8639a5a9401c3da88a97f7))
* **review:** close candidate 02 (34096dd) ([ba9abcf](https://github.com/hemi1986/coreslopper/commit/ba9abcf0620ca51ad5a26a6bc803c841144e4330))
* **review:** mark candidate 01 done (4bf6985) ([dfc664a](https://github.com/hemi1986/coreslopper/commit/dfc664a31c682e752e2d1536e08df212484eceab))
* **review:** mark candidate 02 design recorded (583f22a) ([ea1a3bb](https://github.com/hemi1986/coreslopper/commit/ea1a3bbe30f87853ed4c896237fe300e91eab848))
* **review:** mark candidate 03 done (119f693) ([dc17bba](https://github.com/hemi1986/coreslopper/commit/dc17bbab86ba2d4e1269187733e4f64936900604))
* **review:** mark candidate 04 done (fbc42d0) ([92af7fb](https://github.com/hemi1986/coreslopper/commit/92af7fbaa989b08958282b895678df8603928754))
* **review:** mark candidate 05 done (9950c69) ([db8b880](https://github.com/hemi1986/coreslopper/commit/db8b8806a163dbb6d25e1b2453bc7293e7b80d9e))
* **review:** mark candidate 08 done (candidate 08) ([514d06a](https://github.com/hemi1986/coreslopper/commit/514d06a34cf50d5e6c591c4595d8352c0363df4e))
* **review:** record candidate 02 cut 3 (e132af5) ([ba6baf9](https://github.com/hemi1986/coreslopper/commit/ba6baf9bd2bc29712b304741162e0126a68796b9))
* **review:** record candidate 02 cut 4 (060dfbe) ([da49d1a](https://github.com/hemi1986/coreslopper/commit/da49d1a79bd0f4ae8f29c957935c14c916155e42))
* **review:** record candidate 02 cut 5 (d3a53d1) ([3220eb7](https://github.com/hemi1986/coreslopper/commit/3220eb7aaf552011411c4a68ff3cd772d4632663))
* **review:** record candidate 02 cuts 0-2 (07140b0) ([3cfb7b3](https://github.com/hemi1986/coreslopper/commit/3cfb7b3aad81136dc55c4efa3873b5c4424d4734))
* **review:** record candidate 06 (1fa9424) ([2a1408c](https://github.com/hemi1986/coreslopper/commit/2a1408c99efb1c6b7098577c95b9cb9d0346fb77))
* **review:** record candidate 07 (8e617df) ([26d9578](https://github.com/hemi1986/coreslopper/commit/26d9578d4d5a244ece93379d2b1f2970545f76a7))

## [0.10.1](https://github.com/hemi1986/coreslopper/compare/v0.10.0...v0.10.1) (2026-11-25)


### Documentation

* use conventional commits for story work ([d6407ce](https://github.com/hemi1986/coreslopper/commit/d6407ce8c2e679e82f2134adefe2b9d5592158c8))

## [0.10.0](https://github.com/hemi1986/coreslopper/compare/v0.9.0...v0.10.0) (2026-11-25)

Forty-two stories since v0.9.0: memes and the sound library, the set library, pose tracks, internal projects, and the
production fixes around them.


### Features

**Memes and the sound library**

* a meme project kind with its own stages ([#86](https://github.com/hemi1986/coreslopper/pull/86)); the board's wizard creates a meme ([#94](https://github.com/hemi1986/coreslopper/pull/94)), and the new `new-meme` skill grills the pitch into a script ([#98](https://github.com/hemi1986/coreslopper/pull/98))
* a meme's script is validated against the library ([#95](https://github.com/hemi1986/coreslopper/pull/95)); its voice track takes library sounds ([#99](https://github.com/hemi1986/coreslopper/pull/99)); a shot lands on a sound's cue ([#105](https://github.com/hemi1986/coreslopper/pull/105)); the render carries German subtitles ([#106](https://github.com/hemi1986/coreslopper/pull/106)); it has a release folder ([#101](https://github.com/hemi1986/coreslopper/pull/101))
* the sound library: add ([#82](https://github.com/hemi1986/coreslopper/pull/82)), edit the description ([#83](https://github.com/hemi1986/coreslopper/pull/83)), remove ([#104](https://github.com/hemi1986/coreslopper/pull/104)), list ([#85](https://github.com/hemi1986/coreslopper/pull/85)), check after hand edits ([#103](https://github.com/hemi1986/coreslopper/pull/103)), validate a hand-edited entry ([#84](https://github.com/hemi1986/coreslopper/pull/84))
* a sound of unknown licence is a TODO in the release check ([#102](https://github.com/hemi1986/coreslopper/pull/102)); the board's Sounds view ([#124](https://github.com/hemi1986/coreslopper/pull/124)); docs for maintaining the library ([#126](https://github.com/hemi1986/coreslopper/pull/126))

**The set library (ADR 0052)**

* set entries and their validation ([#108](https://github.com/hemi1986/coreslopper/pull/108)); add a set by hand ([#109](https://github.com/hemi1986/coreslopper/pull/109)); add a reference or a plate ([#110](https://github.com/hemi1986/coreslopper/pull/110))
* take a production's sets into the library ([#112](https://github.com/hemi1986/coreslopper/pull/112)); the sets of a finished set bible import themselves ([#113](https://github.com/hemi1986/coreslopper/pull/113))
* use a library set in a music video or series canon ([#114](https://github.com/hemi1986/coreslopper/pull/114)); update it ([#115](https://github.com/hemi1986/coreslopper/pull/115)), remove a file ([#116](https://github.com/hemi1986/coreslopper/pull/116)), delete it ([#117](https://github.com/hemi1986/coreslopper/pull/117))
* the board's Sets view ([#118](https://github.com/hemi1986/coreslopper/pull/118)); the wizard's "Sets from the library" step ([#119](https://github.com/hemi1986/coreslopper/pull/119)); the setup skills offer library sets ([#120](https://github.com/hemi1986/coreslopper/pull/120))

**Pose tracks (ADR 0054)**

* `pose-extract` writes pose tracks from reference clips ([#96](https://github.com/hemi1986/coreslopper/pull/96))

**Internal projects**

* an internal project gets no release package ([#90](https://github.com/hemi1986/coreslopper/pull/90)) and ends after QA ([#92](https://github.com/hemi1986/coreslopper/pull/92))
* its calendar books no slots ([#121](https://github.com/hemi1986/coreslopper/pull/121)), the autopilot leaves it alone ([#122](https://github.com/hemi1986/coreslopper/pull/122)), and it cannot be approved ([#123](https://github.com/hemi1986/coreslopper/pull/123))

**Production, board, and wizard**

* ComfyUI projects lip-sync locally by default (ADR 0053) ([#89](https://github.com/hemi1986/coreslopper/pull/89)); ComfyUI restarts only when it is stuck ([#93](https://github.com/hemi1986/coreslopper/pull/93))
* the episode track levels speech takes to one loudness ([#88](https://github.com/hemi1986/coreslopper/pull/88)); `clip-audio` takes an effect's sound from its clips, `frame --at`, and patch keeps the aspect ([#75](https://github.com/hemi1986/coreslopper/pull/75))
* the board shows when it loads and when a button is working ([#80](https://github.com/hemi1986/coreslopper/pull/80)); the wizard's last step links to the new project or series ([#77](https://github.com/hemi1986/coreslopper/pull/77))
* an episode's announcement images say "new episode", not "new song" ([#107](https://github.com/hemi1986/coreslopper/pull/107))


### Bug Fixes

* **bench:** check only the shipped example cases in the tracked-cases test ([33adfd7](https://github.com/hemi1986/coreslopper/commit/33adfd7cc6096cba5470e84c5517e6671c4e0b4c))
* **generate:** take the Pika aspect from the master format, not the project kind ([#81](https://github.com/hemi1986/coreslopper/pull/81))
* **transcribe:** decode audio with librosa instead of PyAV ([#87](https://github.com/hemi1986/coreslopper/pull/87))


### Documentation

* accept ADR 0052 (the set library) ([#79](https://github.com/hemi1986/coreslopper/pull/79)) and ADR 0054 (pose tracks from reference clips) ([#97](https://github.com/hemi1986/coreslopper/pull/97))
* discover memes and the sound library ([#78](https://github.com/hemi1986/coreslopper/pull/78)); discover the set library and the board's loading feedback ([#79](https://github.com/hemi1986/coreslopper/pull/79)); the internal-project stories from the workspace's upstream features ([#91](https://github.com/hemi1986/coreslopper/pull/91))
* describe the Kataster workflow and fix drifted texts (G-157, G-171, G-186) ([#74](https://github.com/hemi1986/coreslopper/pull/74))
* research: can a meme use TikTok's trending audio? No publish path attaches one – the sound stays a manual step in the app, for a personal non-commercial account ([#125](https://github.com/hemi1986/coreslopper/pull/125))

## [0.9.0](https://github.com/hemi1986/coreslopper/compare/v0.8.0...v0.9.0) (2026-11-22)


### ⚠ BREAKING CHANGES

* **bench:** a new workspace gets only the two example cases. An existing workspace keeps the cases it has.
* retire the desktop review player

### Features

* **ai-clips:** Pika H3 reference-to-video as the default for clips without lip-sync ([f5600f3](https://github.com/hemi1986/coreslopper/commit/f5600f3125453b78701443d4921e2d3bb23dcf32))
* **bench:** run image-to-video cases as reference-to-video (as: referenceToVideo) ([83e262d](https://github.com/hemi1986/coreslopper/commit/83e262d91b8d12daeeb467328da588c23369c2a4))
* **bench:** ship generic example cases and keep the workspace's bench at update ([65a3cf7](https://github.com/hemi1986/coreslopper/commit/65a3cf7b7c35cb119e41a78454536e14796f5cd8))
* **board:** add a favicon ([2ffd00b](https://github.com/hemi1986/coreslopper/commit/2ffd00bb36e403dac71a348aac1d1302be7e3828))
* **board:** board guide with screenshots, and formatted docs on the board ([e4962db](https://github.com/hemi1986/coreslopper/commit/e4962dba0de71e807495229e02f9f29ea99353b0))
* **board:** open the board guide from the navigation ([ddfeb04](https://github.com/hemi1986/coreslopper/commit/ddfeb047a0f1faadf74e4e2c3e7d453f2b63a968))
* **board:** production view of every project and series, the board as the workspace's hub ([07aef79](https://github.com/hemi1986/coreslopper/commit/07aef796525d2e21e78003ceea7c287e52285cdd))
* **board:** refresh by hand instead of polling ([2f6c731](https://github.com/hemi1986/coreslopper/commit/2f6c7313056ed6a57d0f1a681c074042c860cdb5))
* **board:** show project documents formatted on the board ([2597751](https://github.com/hemi1986/coreslopper/commit/2597751c4d5876dff171fd39164d9552850711a1))
* **board:** watchdog round, render progress, and the board container ([e7c2599](https://github.com/hemi1986/coreslopper/commit/e7c2599cab0686096692470c2d604e7d3de61240))
* **board:** web review player and review rounds the agent answers ([42b6e99](https://github.com/hemi1986/coreslopper/commit/42b6e99d62367432cfc2e5a99ec76d20ce6a6ad2))
* **board:** wizard for new music videos, series, and episodes, with user references ([a2fc0a7](https://github.com/hemi1986/coreslopper/commit/a2fc0a7e6dce274aed5d0d097449edc2e34f4ead))
* **comfyui:** Pika H3 Flex FL2VA, Pika frame count, required tags, model locks in config ([7347be5](https://github.com/hemi1986/coreslopper/commit/7347be54fda57999b29623542f7f3ccfa9ad85e3))
* **comfyui:** Pika H3 Flex FL2VA, Pika frame count, required tags, model locks in config ([ff93c33](https://github.com/hemi1986/coreslopper/commit/ff93c33437a1d2145671abd91562f94228f26aff))
* generation queue, patch, and runner commands for mechanical steps ([8017b96](https://github.com/hemi1986/coreslopper/commit/8017b9685bfdf135becd1e5cad01c4f48768419e))
* generation queue, patch, and runner commands for mechanical steps ([73063bc](https://github.com/hemi1986/coreslopper/commit/73063bc237362d81a739761cadd67d25a6e3294c))
* **lipsync:** Pika H3 lip-sync with an anchored vocal as the first local choice ([cb849c7](https://github.com/hemi1986/coreslopper/commit/cb849c7fd60f76ed4625de9db1d53a2ee279e77f))
* **lipsync:** Pika H3 lip-sync with an anchored vocal as the first local choice ([6bfc386](https://github.com/hemi1986/coreslopper/commit/6bfc3862b5e661e00c41c19f0d1e7696d8fe2d13))
* **publish:** social post adapter contract for the release autopilot ([3532a64](https://github.com/hemi1986/coreslopper/commit/3532a641e8a93d64350846ab47819112e64a0d42))
* **publish:** X, LinkedIn, and Instagram post adapters; YouTube status, description, and comment calls; TikTok direct post ([ba29b3c](https://github.com/hemi1986/coreslopper/commit/ba29b3c56b1b053abd9deedff5799c3e138fc27f))
* **release-board:** optional channel motto top right; tasks say done, posts say posted ([c022d9d](https://github.com/hemi1986/coreslopper/commit/c022d9dbf5a0d6cc2fa99d743e42868787de43dd))
* **release:** announcement, story, and feed images with the release date, the teaser, and the 4:5 thumbnail format ([4af5277](https://github.com/hemi1986/coreslopper/commit/4af5277547ac6d8ef12b64065c9a5b1dfc32d6dc))
* **release:** channel release defaults, autopilot doctor checks, schedule and channel templates ([2fa41ca](https://github.com/hemi1986/coreslopper/commit/2fa41ca8895b20cf115db3f3ba1af0cdb5959d40))
* **release:** release autopilot — one approval, then the calendar posts by API ([e5cabdd](https://github.com/hemi1986/coreslopper/commit/e5cabdd754f83576d24f9ff472523c73ef779c22))
* **release:** release board, cross-project release calendar, X/LinkedIn/microsite texts ([eac7dba](https://github.com/hemi1986/coreslopper/commit/eac7dbabc538fab310250affe6a7068372751589))
* **release:** release board, cross-project release calendar, X/LinkedIn/microsite texts ([bea73af](https://github.com/hemi1986/coreslopper/commit/bea73af9b9610e45932ecc4bcd3d63bfc4ef1792))
* **release:** release-backfill skill, feed format for Instagram and LinkedIn, board language ([769f4cc](https://github.com/hemi1986/coreslopper/commit/769f4ccfe8dc07bf48b5a50c1e51d38ede6cf7dd))
* **release:** the release autopilot — approval on the board, release-run, release-timer, publish-auth for X, LinkedIn, Instagram ([ac7ca26](https://github.com/hemi1986/coreslopper/commit/ac7ca267256256c94ec21fa6888a7600c62f48f9))
* retire the desktop review player ([33bea50](https://github.com/hemi1986/coreslopper/commit/33bea503ba9b51f781cf99fd7cbe615220596c02))
* review-image command and per-image art-director review loop ([ad4d298](https://github.com/hemi1986/coreslopper/commit/ad4d298682dfe13bf38cf192eabbd0ce27f6c802))
* review-image command and per-image art-director review loop ([e4eaf95](https://github.com/hemi1986/coreslopper/commit/e4eaf959b4c1a7ed4f437e1998df8f03ab9cfa54))


### Bug Fixes

* **audio-analysis:** default to the project's vocal stem ([bc4dddf](https://github.com/hemi1986/coreslopper/commit/bc4dddfad2f9bd14a4abc2d3d73877cbc40b255a))
* **autopilot:** missing credentials need the user only once a post is due ([c776275](https://github.com/hemi1986/coreslopper/commit/c7762756cdf8223c8bb7573718508f8619e4a570))
* **autopilot:** review findings — board writes only from its own page, approval per release day, locks, TikTok tokens and direct posts, timer PATH ([e44dde1](https://github.com/hemi1986/coreslopper/commit/e44dde1f11113fad9dfa52c2baaa0765469e7b86))
* close the low gaps the user hits ([7c2aa90](https://github.com/hemi1986/coreslopper/commit/7c2aa905c426111b1934cea6d45c52fa09e3e801))
* close the low gaps the user hits ([5c70cd5](https://github.com/hemi1986/coreslopper/commit/5c70cd525e5719caaee835aa10d6e069728fb632))
* land --scrim and --text-offset ([#41](https://github.com/hemi1986/coreslopper/issues/41)) on main ([c81e8b1](https://github.com/hemi1986/coreslopper/commit/c81e8b13c42b8a525b2360ab65434d21cf45a360))
* land the board ([#58](https://github.com/hemi1986/coreslopper/issues/58)–[#61](https://github.com/hemi1986/coreslopper/issues/61)) on main ([dcaa7fb](https://github.com/hemi1986/coreslopper/commit/dcaa7fbdc5044580918d1e5179aff10bbd64b4a4))
* land the runner commands ([#53](https://github.com/hemi1986/coreslopper/issues/53)) on main ([1280f8f](https://github.com/hemi1986/coreslopper/commit/1280f8f4c3a43f724a1eded5eea7fb3232d20ddb))
* **pipeline:** rebuild a missing release folder instead of a dead end ([745787e](https://github.com/hemi1986/coreslopper/commit/745787e01f49f61414d7945ee16c1ee0201550b4))
* **publish:** lock the publish log and .env for every write ([af8706e](https://github.com/hemi1986/coreslopper/commit/af8706e2b6b56df9f8737f79ea36a77361b64399))
* **publish:** never post twice on YouTube and TikTok, and show what a withdrawal cannot stop ([371c737](https://github.com/hemi1986/coreslopper/commit/371c7374f1c955d6ab9264179e8ef5763045b6f4))
* **release:** keep a stale format's earlier copy on the board's refresh ([4efd346](https://github.com/hemi1986/coreslopper/commit/4efd346da6506b7c7e586d8aa2128566e558cbfd))
* the medium gaps the user hits ([f3e39e1](https://github.com/hemi1986/coreslopper/commit/f3e39e197e38b3edfc150fbadd7cd3e85ab37a3b))


### Documentation

* adopt every slice of coreslopper ([e09bb39](https://github.com/hemi1986/coreslopper/commit/e09bb396242716cf365d01143fb8c5dbe5d40972))
* adopt the bibles and character library slice ([e5a39c3](https://github.com/hemi1986/coreslopper/commit/e5a39c328e92b45cfd8b16324bbcd6babb362559))
* adopt the board shell slice ([e1b633e](https://github.com/hemi1986/coreslopper/commit/e1b633e74f926d66d5d059fb4f7fad1c20c2ab0c))
* adopt the generation queue and verdicts slice ([5e06927](https://github.com/hemi1986/coreslopper/commit/5e0692729ff85f03386e08677f02ff89c59743ee))
* adopt the generation slice ([2ec8a70](https://github.com/hemi1986/coreslopper/commit/2ec8a7006d7bbe39a2272c49e8ee2ecab367c92d))
* adopt the human review slice ([7c7b81e](https://github.com/hemi1986/coreslopper/commit/7c7b81edc25cf62e1dcf4c7608bd6d2636e6c3d6))
* adopt the model bench slice ([3f855fa](https://github.com/hemi1986/coreslopper/commit/3f855faf5eb591c3b27ddbe71f9381d6ea45b44a))
* adopt the project and stage pipeline slice ([5128f52](https://github.com/hemi1986/coreslopper/commit/5128f52d5a164968c7b497c24dee061859ca9d3c))
* adopt the publish slice ([e6fddce](https://github.com/hemi1986/coreslopper/commit/e6fddcec160485517fb60d278a88ed5c4fa6776b))
* adopt the release slice ([7ba5b88](https://github.com/hemi1986/coreslopper/commit/7ba5b8864ebf7f2b4601dfe55cb1f72fe9212aa7))
* adopt the render slice ([5fdf981](https://github.com/hemi1986/coreslopper/commit/5fdf98192494be02968b498e090b0e9111877cd1))
* adopt the series slice ([f6aea03](https://github.com/hemi1986/coreslopper/commit/f6aea03bee10511670043fd0021f49a8649e5c68))
* adopt the storyboard slice ([512350f](https://github.com/hemi1986/coreslopper/commit/512350fc8c000aae08b8482a15e9ea4817b60283))
* adopt the timing slice ([2ba1480](https://github.com/hemi1986/coreslopper/commit/2ba1480f2e06c6c2e150d82750dd775927be6ef4))
* adopt the workspace slice ([6023e3c](https://github.com/hemi1986/coreslopper/commit/6023e3cb7cdfb80e770178e613103995a95606cc))
* **adr:** accept ADR 0050 ([4d7dde6](https://github.com/hemi1986/coreslopper/commit/4d7dde6259f33b12a0fb73fea83712f581e8b589))
* **board:** add a board guide with screenshots, in English and German ([b968248](https://github.com/hemi1986/coreslopper/commit/b968248c1a821609f41020a47b7c80cae18927b6))
* **domain:** defer the upstream locale defaults (G-156) ([45ef841](https://github.com/hemi1986/coreslopper/commit/45ef841346833db791c2a58acb4bac655d9b939b))
* **release:** release board, calendar, and backfill in README, publishing, architecture, onboarding ([225f0ee](https://github.com/hemi1986/coreslopper/commit/225f0ee978663139f7514d567eaf37643e56faa8))
* **skills:** video-qa and release-backfill reviewed with writing-for-agents ([1def34e](https://github.com/hemi1986/coreslopper/commit/1def34e50a2e30bb2b3975d21a1f2777ceaceacc))
* the release autopilot — ADR 0029, publishing setup for X, LinkedIn, Instagram, glossary, skills, README ([967ff38](https://github.com/hemi1986/coreslopper/commit/967ff3876cb77bc0947fc9a451132b7470770220))

## [0.8.0](https://github.com/hemi1986/coreslopper/compare/v0.7.0...v0.8.0) (2026-11-19)


### Features

* **comfyui:** Pika H3 Flex reference-to-video (referenceToVideo) ([919d705](https://github.com/hemi1986/coreslopper/commit/919d7051ac7e0539f41e9825bd6a17b59dd2add4))
* **comfyui:** Pika H3 Flex reference-to-video (referenceToVideo) ([40a30d8](https://github.com/hemi1986/coreslopper/commit/40a30d858d666f56fb9c70af8d3d9677c65e973f))
* **comfyui:** quality workflows, Wan 2.2 backend, and SeedVR2 restore pass ([83e6d77](https://github.com/hemi1986/coreslopper/commit/83e6d778ca106d0fc440054912326f2066c46c2a))
* **comfyui:** quality workflows, Wan 2.2 backend, and SeedVR2 restore pass ([447f6c6](https://github.com/hemi1986/coreslopper/commit/447f6c69c35fdbaa0a0f356de168cc469650812d))
* **core:** plates, prop references, and character states ([b1c9eae](https://github.com/hemi1986/coreslopper/commit/b1c9eae2f20a4a7137c617f815ba15de971bdb76))
* **episode:** sfx lines may carry text_en for on-screen text subtitles ([566adea](https://github.com/hemi1986/coreslopper/commit/566adeaf6a95a4a5d194de8f0076617f562b27ed))
* **lipsync:** Higgsfield and Topview lip-sync, lead-only lip-sync audio ([ce5de81](https://github.com/hemi1986/coreslopper/commit/ce5de81e8b00c322eb58cdb2889c208ea7275ae4))
* plates, prop references, and character states; episode audio and subtitle fixes ([5be8435](https://github.com/hemi1986/coreslopper/commit/5be84355725be834572ed348a29bef9db5cc3f14))
* **release:** 3:4 TikTok covers and comma-separated YouTube hashtags ([dc5ac77](https://github.com/hemi1986/coreslopper/commit/dc5ac779705765f224822ad3dd131edb97e14368))


### Bug Fixes

* **episode-track:** reach the loudness target with a measured gain and limiter ([d15e27c](https://github.com/hemi1986/coreslopper/commit/d15e27c0963572af6b26e3defa047fccc8210f3c))
* **qa:** failed calls in the manifest warn instead of failing; isolate release tests ([7d8c434](https://github.com/hemi1986/coreslopper/commit/7d8c434d04428667bde8bc5c6b7798ef88efd7aa))
* **qa:** failed manifest calls warn instead of failing; isolate release tests ([47f4390](https://github.com/hemi1986/coreslopper/commit/47f43901525cd52c0ca6b0b1160829d60b256382))
* **release:** drop the song-credit footer line from episode texts ([f358463](https://github.com/hemi1986/coreslopper/commit/f358463e870a2b84820f1834eadc2d454e01b2f9))
* **release:** lay out TikTok texts like TikTok Studio; no DEMO tag on thumbnails ([ae5c024](https://github.com/hemi1986/coreslopper/commit/ae5c024cc359eabe7d05084648241ee9d2436dc1))
* **release:** TikTok Studio texts and 3:4 covers, comma-separated YouTube hashtags, no DEMO tag ([e90400d](https://github.com/hemi1986/coreslopper/commit/e90400de59fe52cec47b1b4322a2665e67afceef))
* **remotion:** remove the bottom accent bar from MusicVideo ([9155c17](https://github.com/hemi1986/coreslopper/commit/9155c1703e00f712d7bd71bb375c94201353594c))
* **remotion:** remove the bottom accent bar from MusicVideo ([c655718](https://github.com/hemi1986/coreslopper/commit/c6557186dab82cb07aa5ef387ecb1dcbc5cc2250))
* **review-player:** retry the audio stream and fall back to silent playback ([87c822f](https://github.com/hemi1986/coreslopper/commit/87c822fe897c49ad1e1b0dd0d66bed89d662501e))


### Documentation

* explain series and episodes in the README ([fec19dc](https://github.com/hemi1986/coreslopper/commit/fec19dc142608fc928bc0a6860d615eed2e8b840))
* explain series and episodes in the README ([0e7a357](https://github.com/hemi1986/coreslopper/commit/0e7a3573fe1e17dbf250323b4419d94306e0e75f))
* plates, props, and character states in skills, glossary, and ADR 0025 ([c07f4bd](https://github.com/hemi1986/coreslopper/commit/c07f4bd1b29c8e38e1d72cd02876f9501be8c1d2))
* **release:** separate review rules for 9:16 Short thumbnails and 3:4 TikTok covers ([796ba81](https://github.com/hemi1986/coreslopper/commit/796ba81d7759a034730a9a14d2bf7e1129861075))

## [0.7.0](https://github.com/hemi1986/coreslopper/compare/v0.6.0...v0.7.0) (2026-11-16)


### Features

* publish command and one release folder for the whole release package ([4aaa705](https://github.com/hemi1986/coreslopper/commit/4aaa70536423015be288193ae64eacbdc3036f58))
* **publish:** upload the release package to YouTube and TikTok ([887769d](https://github.com/hemi1986/coreslopper/commit/887769da49c0b6b86597f24541655b6a0a3e54ba))
* **release:** collect the whole release package in renders/release/ ([f9e48c8](https://github.com/hemi1986/coreslopper/commit/f9e48c85d57d122f0ae487c32fcc4d5fdd647650))
* **remotion:** render Suno lyrics without parentheses ([b3d9d38](https://github.com/hemi1986/coreslopper/commit/b3d9d3899165dbf9cf6ac0fb46b29a8aad4c4d62))
* **remotion:** render Suno lyrics without parentheses ([e04ce0f](https://github.com/hemi1986/coreslopper/commit/e04ce0f3964c67b5a42113ce21a699a2e132cea6))
* review player for frame-accurate notes on renders ([901a654](https://github.com/hemi1986/coreslopper/commit/901a65495d853cd77ada654ac1a3cea16f59f5d7))
* review player for frame-accurate notes on renders ([4194d21](https://github.com/hemi1986/coreslopper/commit/4194d21ab4e14def8833a953b010bee91e0bf51e))


### Documentation

* review player usage in the README ([82d0ec4](https://github.com/hemi1986/coreslopper/commit/82d0ec4e491552a150d71c032052a9b2f08da2d2))

## [0.6.0](https://github.com/hemi1986/coreslopper/compare/v0.5.0...v0.6.0) (2026-11-15)


### ⚠ BREAKING CHANGES

* **providers:** ltx-av is no longer a default workflow. The ComfyUI params size_scale and audio_offset and the cs_use_audio tag are removed; a workflow with cs_audio now fits lipSync only.

### Features

* /video-next by project kind and /series-status ([05e48b1](https://github.com/hemi1986/coreslopper/commit/05e48b15ab35f7b862708ae7e99b91d02ba7dc7c))
* **cli:** voice-track, import-takes, and episode-track for episodes ([c07f44c](https://github.com/hemi1986/coreslopper/commit/c07f44cf84b1f5502965bf144416e56df3e5c688))
* **core:** episode schemas, kind-aware state, canon loader, demo episode ([2ad85b5](https://github.com/hemi1986/coreslopper/commit/2ad85b5b6e4e333efeafc5f29172b981a2cdadb5))
* episode lip-sync from speaker stems, display rules, and limits ([7010ef8](https://github.com/hemi1986/coreslopper/commit/7010ef89bf1b21e9fcf251a0cf7520521e870167))
* episode projects for series (ADR 0016) ([67d18d5](https://github.com/hemi1986/coreslopper/commit/67d18d506b8255abdceb0047f640f75bd397fed6))
* master-format render, ChatWindow, subtitles, and episode QA ([d111de2](https://github.com/hemi1986/coreslopper/commit/d111de2a0433f9588030dc6dd8ab82e0be26cdcd))
* model bench for comparing models, workflows, and servers ([bb7c3dc](https://github.com/hemi1986/coreslopper/commit/bb7c3dc8eddc7ed2ac7728ca22ee62fdab337699))
* model bench for comparing models, workflows, and servers ([99b981a](https://github.com/hemi1986/coreslopper/commit/99b981a78d1d864d40ab65bfab8ba42da6fbf3c8))
* **providers:** add Topview as a cloud provider for stills and clips ([59ecb7b](https://github.com/hemi1986/coreslopper/commit/59ecb7b7652f3b131707c7421d007d38aab1ab01))
* **providers:** add Topview as a cloud provider for stills and clips ([07a4d80](https://github.com/hemi1986/coreslopper/commit/07a4d8026618b0e9b262e6082dd3a7291def2e2f))
* **providers:** lip-sync on an LTX FLF2V graph, other clips on the official LTX templates ([7e810b4](https://github.com/hemi1986/coreslopper/commit/7e810b407992f4f602d87cfd56e5ffe522a60472))
* **providers:** use Wan 3.0 at 1080P for Topview quality and first/last-frame clips ([a669cd0](https://github.com/hemi1986/coreslopper/commit/a669cd026864abebbcfc36d5e0bf253db5d10ea2))
* **qa-export:** release package with shorts and upload texts ([2bfb15e](https://github.com/hemi1986/coreslopper/commit/2bfb15e6a1cd1d7a49b1243c77a7844c798c5c20))
* **qa-export:** release package with thumbnails, shorts, and upload texts ([172f4ed](https://github.com/hemi1986/coreslopper/commit/172f4ede55e7a5a2338e8c58b953d711e5936005))
* **qa-export:** three thumbnails per video ([7027d42](https://github.com/hemi1986/coreslopper/commit/7027d426c0760c5556890a4d2cebe994dbf4abec))
* series budget, canon state and manifest, and new-series ([628dc4a](https://github.com/hemi1986/coreslopper/commit/628dc4a94abfc02661437ec0e96da3962e54b340))


### Bug Fixes

* **cli:** pass the probed lip-sync length to local generations ([eb2b49a](https://github.com/hemi1986/coreslopper/commit/eb2b49a83face05dcfd5d029acd561226a27e21f))
* **cli:** pass the probed lip-sync length to local generations ([30acae6](https://github.com/hemi1986/coreslopper/commit/30acae6f27b960acf589f318e2ffb0375f823144))


### Documentation

* accept ADR 0016 and add the episode-projects plan ([f9b8581](https://github.com/hemi1986/coreslopper/commit/f9b85810d2323974df5d854036b448d81eb374f5))
* ADR 0016 and glossary for episode projects ([945957e](https://github.com/hemi1986/coreslopper/commit/945957ebae81125f4896ccf72f53be7dfc842596))
* remove the finished episode-projects plan ([bdc1ae4](https://github.com/hemi1986/coreslopper/commit/bdc1ae44e869482715f283e55dd193b24d072988))

## [0.5.0](https://github.com/hemi1986/coreslopper/compare/v0.4.1...v0.5.0) (2026-11-10)


### ⚠ BREAKING CHANGES

* **providers:** the comfyui alternative of the video.image_to_video.* and video.premium.veo roles now uses the ltx-av workflow instead of ltx-i2v. Set models.<role>.model to ltx-i2v in project.yaml to keep the old workflow.

### Features

* **providers:** clone voices and run ACE-Step music on ComfyUI ([bc13eb9](https://github.com/hemi1986/coreslopper/commit/bc13eb9ba2ac9bef82015ace9c22dda81bf64ed4))
* **providers:** clone voices and run ACE-Step music on ComfyUI ([6b98a00](https://github.com/hemi1986/coreslopper/commit/6b98a00877f74eab0cf05c028552e658ea7f357a))
* **providers:** run stills, edits, lip-sync, and audio on ComfyUI ([0c34c20](https://github.com/hemi1986/coreslopper/commit/0c34c20195b2cc6464445017467ae255687f2ebe))
* **storyboard:** per-shot focus point for cropped formats ([4e18241](https://github.com/hemi1986/coreslopper/commit/4e18241c23702bca8da187a09cd285ae87338d03))
* **storyboard:** per-shot focus point for cropped formats ([26c7751](https://github.com/hemi1986/coreslopper/commit/26c7751fd2f75bd4a32479ffc203ef543fefdd18))


### Bug Fixes

* **providers:** honour requested clip length; add generate --provider ([c3e29f9](https://github.com/hemi1986/coreslopper/commit/c3e29f9c549ae93a6398bf7259793d8d2f28b41c))
* **providers:** honour requested clip length; add generate --provider ([2587264](https://github.com/hemi1986/coreslopper/commit/25872643e71ea4e307166d2a10f6ae29a581c18a))
* **remotion:** apply shot focus only to formats narrower than 16:9 ([f0110aa](https://github.com/hemi1986/coreslopper/commit/f0110aae352ab02b32ab3a5685203b6a1a3761ef))
* **remotion:** gate shot focus on the composition aspect ([9674243](https://github.com/hemi1986/coreslopper/commit/96742431b8c00faa92543b1372ebaba2d161716f))


### Documentation

* remove outdated PLAN.md ([5dcaf7c](https://github.com/hemi1986/coreslopper/commit/5dcaf7cc2b6e7100c8c0a4a549b14b86e79f7d59))
* remove outdated PLAN.md ([6d4c505](https://github.com/hemi1986/coreslopper/commit/6d4c5051500d74c5d2134b9066c2e1c4609c0755))

## [0.4.1](https://github.com/hemi1986/coreslopper/compare/v0.4.0...v0.4.1) (2026-11-09)


### Documentation

* **skills:** add composition rules and generation pitfalls ([0cc2e27](https://github.com/hemi1986/coreslopper/commit/0cc2e27ac0cc61c1d7255f11a3b5de98e115893c))
* **skills:** add composition rules and generation pitfalls ([157f931](https://github.com/hemi1986/coreslopper/commit/157f931558000b645060808260eff59c8eea88da))

## [0.4.0](https://github.com/hemi1986/coreslopper/compare/v0.3.0...v0.4.0) (2026-11-09)


### Features

* project brand kits with font weights and palette roles ([c4f7bd1](https://github.com/hemi1986/coreslopper/commit/c4f7bd1b23d4b2767d3f1711db7053a043d3a302))
* project brand kits with font weights and palette roles ([02afa75](https://github.com/hemi1986/coreslopper/commit/02afa7518621c91ba2623085ca5804f1020567c0))


### Bug Fixes

* keep render memory bounded and allow an external media directory ([b133e35](https://github.com/hemi1986/coreslopper/commit/b133e355df3b6cd79212b2750bdb30c93eae6de0))
* upload fal video and lip-sync inputs instead of sending data URIs ([2b69642](https://github.com/hemi1986/coreslopper/commit/2b6964281910a9741de40b82084363cea7636234))
* upload fal video and lip-sync inputs instead of sending data URIs ([d1edc16](https://github.com/hemi1986/coreslopper/commit/d1edc1618f9fcbe6fe62485111e05056b9e34a65))
* use the staged public dir for the QA determinism check ([d580b72](https://github.com/hemi1986/coreslopper/commit/d580b72ad04eab77e60c828aab018b27e5022382))

## [0.3.0](https://github.com/hemi1986/coreslopper/compare/v0.2.2...v0.3.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* the lyrics and song stages, the --song, --song-provider, and --no-suno flags, and the Suno MCP server are removed. Projects always import a finished song; run /new-video <slug> to finish setup.

### Features

* render video clips locally with ComfyUI workflows ([08cb8bf](https://github.com/hemi1986/coreslopper/commit/08cb8bf8a9389bebcc34cbb04d525d2f419f180c))
* render video clips locally with ComfyUI workflows ([67cc632](https://github.com/hemi1986/coreslopper/commit/67cc632b26657fbad7fdf3eaada7082c192a676a))
* start every project from an existing song with a guided new-video skill ([1ebeb7e](https://github.com/hemi1986/coreslopper/commit/1ebeb7e28aae90fe7a8bd56b097647c3378942fd))


### Bug Fixes

* send Kling v4 start frame as start_image_url ([0b463b9](https://github.com/hemi1986/coreslopper/commit/0b463b9beb75b7e269fc5fe75aef186366fa1cdf))

## [0.2.2](https://github.com/hemi1986/coreslopper/compare/v0.2.1...v0.2.2) (2026-11-08)


### Bug Fixes

* keep upstream release automation out of workspaces ([e7f3fa2](https://github.com/hemi1986/coreslopper/commit/e7f3fa2e087c3be4545a57d63aaab50702d3cf5e))
* keep upstream release automation out of workspaces ([f692c72](https://github.com/hemi1986/coreslopper/commit/f692c7264106dcd29319c1e949018cda22fa98b1))

## [0.2.1](https://github.com/hemi1986/coreslopper/compare/v0.2.0...v0.2.1) (2026-11-08)


### Bug Fixes

* **cli:** accept a bare project slug in workspace commands ([58084e6](https://github.com/hemi1986/coreslopper/commit/58084e68a053abc42f95c9c3d0866611bccf2d68))


### Documentation

* restructure README around the user's path ([1a877ab](https://github.com/hemi1986/coreslopper/commit/1a877ab6a371f6dc3ab23a999cee1b0714617b09))
* restructure README around the user's path ([c11e0ec](https://github.com/hemi1986/coreslopper/commit/c11e0ec174b4c950a8cfe8c77556689f39938f80))

## [0.2.0](https://github.com/hemi1986/coreslopper/compare/v0.1.0...v0.2.0) (2026-11-08)


### Features

* add `coreslopper update` to merge a newer workflow into a workspace ([3eddb5c](https://github.com/hemi1986/coreslopper/commit/3eddb5caa64a534a9bf21ca13d45d24c747976e3))
* add `coreslopper update` to merge a newer workflow into a workspace ([1d10ffd](https://github.com/hemi1986/coreslopper/commit/1d10ffda2a6639d1a5b2a489564a54c9b2422cda))

## 0.1.0 (2026-11-08)


### Features

* add example brand kit and brand schema ([08ea9d5](https://github.com/hemi1986/coreslopper/commit/08ea9d579fd48e6ff4a4f13e85d4437b3d3b33f5))
* add Higgsfield provider and setup quickstarts ([6ced780](https://github.com/hemi1986/coreslopper/commit/6ced780ce9effddfb0272e11eff51939610da2f9))
* add lip-sync clips for storyboard shots ([3403cf6](https://github.com/hemi1986/coreslopper/commit/3403cf6efde67025dafc7ecdee583c31668027ad))
* add lip-sync shots and lyrics-first alignment ([d6534a9](https://github.com/hemi1986/coreslopper/commit/d6534a954bf6088f01732a525f629da4426a95d9))
* add npx onboarding and workspace bootstrap ([2393370](https://github.com/hemi1986/coreslopper/commit/2393370392eacb25d9045fb5b700281a4e88b062))
* add timing hooks, media helpers, stage reset, and MCP docs ([0b9ef19](https://github.com/hemi1986/coreslopper/commit/0b9ef1917aced6a0647f3dc8baa07222997e2f1a))
* initial coreslopper workflow and motion-only demo ([a088d10](https://github.com/hemi1986/coreslopper/commit/a088d10e63f3312ef94f8acaa29eb8acc4dfeed4))
* local ffmpeg bootstrap and media command polish ([ab347af](https://github.com/hemi1986/coreslopper/commit/ab347af580ecd4357bc0e4df8390b3d34735bb1c))


### Bug Fixes

* **audio-analysis:** align lyrics first and keep Unicode text ([ac35d0d](https://github.com/hemi1986/coreslopper/commit/ac35d0d33336e61a9bcc68c515f3a85088a8198f))
* keep character reference media out of git ([bb253f0](https://github.com/hemi1986/coreslopper/commit/bb253f091e7bcc7e761dce64ea90e6aaf6bed367))


### Documentation

* mark workflow as work in progress ([cd5c1e8](https://github.com/hemi1986/coreslopper/commit/cd5c1e8275ebec06f772eb59a313bf3fc7b97b32))
