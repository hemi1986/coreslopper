# Code review – ST-123: The render plays a terminal recording in each format's own layout
Base: marathon/2026-12-05-3 · Commits: 6 · Date: 2026-12-05

Scope of this pass (speed review, as asked): the diff, with a bug-focused read of the playback model
(`packages/remotion/src/lib/terminal.ts`), the render inputs and the staging walk in `packages/cli/src/render.ts`.
Tests, typecheck and verify were not run again (verify reported green). `check-language.ts`: OK.

Checked without a finding:
- **Data path / staleness**: `buildVideoProps` adds `terminalRecordings` only when a Terminal shot exists, so a
  render record of a project without one keeps its inputs hash. `renderInputsHash` stringifies the whole props, so an
  edited recording makes the render stale. The segment cache key works the same way. `release`, `qa` and the
  contact sheet all build their props through `buildVideoProps`, so no caller is left without the recording.
- **Staging walk**: leaving `terminalRecordings` out of the walk is correct and needed. Before this change, an output
  line that named a file at the workspace root (`package.json`) staged the folder `.`. The symlink then landed on the
  staging dir itself (EEXIST) and would also have linked the whole root. The render test's `package.json` output
  covers this case.
- **Playback model**: the lead-in, typing, the bare cursor before an output, the prompt after the range, the scrollback
  cap, wrapping (a cursor in a full row takes the next row) and the stamp (`[hh:mm:ss]`, or bare in portrait) match
  the story and the CMD-RenderFormat rule. `clockOf` gets the local clock from every form `z.iso.datetime({ local,
  offset })` accepts, including a time without seconds. The camera transform keeps the anchor row at
  `TERMINAL_CAMERA_ANCHOR` at any scale. The time comes only from `useCurrentFrame`, with no `Date` in the renderer.
- **Security**: recording text reaches React only as text children, so it is escaped. A missing recording throws a
  named error, as the placeholder did before.
- **Boundaries**: `remotion` takes runtime values only from `@coreslopper/core/browser`. The component is registered
  under its manifest name (ADR 0065).

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Design / correctness | packages/core/src/terminal.ts:136, packages/remotion/src/lib/terminal.ts:45 | "The lines of an entry" is defined twice, and the two definitions disagree. `terminalPlayback` times an output by `text.split('\n').length`. `linesOf` drops the trailing newline that every YAML block scalar ends with and normalises `\r\n`. As a result, every block-scalar output stays "running" one line longer (1/24 s with no cursor and no new row) than the rows show. `terminalOverrunWarning` also counts one line too many per output. A command's trailing newline costs one extra character of typing time (1/18 s). | Duplicated Code, with divergence | Export one `terminalLines(text)` from core (browser-safe) and use it in `terminalPlayback`, `terminalOverrunWarning` and `terminalRows`. Count typed characters on the same normalised text. |
| 2 | minor | Performance | packages/remotion/src/lib/terminal.ts:214-233, packages/remotion/src/components/Terminal.tsx:149,174 | A camera frame calls `terminalRows` for about 30 distinct earlier frames: the 1 s long-output window at step 3, its 1 s look-back, and the 0.8 s ease at step 2. The memo lives for one frame only. Each call replays the playback, flattens up to 200 scrollback entries and wraps every row. On a long-output camera shot in a 12-minute explainer this multiplies the per-frame cost about 30 times. | Codebase design: the camera's input is a row count, but each sample computes the whole screen | Give the camera a cheap row count: build the playback and the wrapped row count per step once per shot (`useMemo` on recording, props and view), and compute `rowCountAt(frame)` from that. Alternatively, cache `terminalRows` by frame at module level. |
| 3 | minor | Test / robustness | packages/cli/src/render.ts:299,314 | The staging walk leaves out its free text by a literal key (`terminalRecordings: _text`) in a parameter type of its own. Renaming the `VideoProps` key would not fail the type check and would bring back the EEXIST crash described above. Only the opt-in render test (`CORESLOPPER_RENDER_TESTS=1`) covers it, so CI would not notice. | Fragile coupling; the scenario's safety net is opt-in only | Type the parameter as `Pick<VideoProps, 'localFiles' \| 'terminalRecordings'>`, so a rename breaks the build. Optionally, also skip a referenced file whose folder is `.` in the walk, so no free text can link the staging root. |

**Verdict: ready to merge**
Most important: the line count of an entry is defined twice and differs by the trailing newline (#1). The effect is small but systematic, and it also skews the overrun warning.
