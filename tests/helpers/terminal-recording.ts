// The terminal recording of the fixture project `tests/fixtures/terminal-project/` (18 entries). The tests of a
// Terminal shot lay it over a copy of the demo project.
import { readFileSync } from 'node:fs';
import { parseTerminalRecording } from '@coreslopper/core';
import { parse } from 'yaml';

/** The path a shot names the recording by. */
export const FIXTURE_FILE = 'terminal/notes-app.yaml';

/** The file as committed. */
export const FIXTURE_SOURCE = readFileSync(new URL(`../fixtures/terminal-project/${FIXTURE_FILE}`, import.meta.url), 'utf8');

export const FIXTURE_RECORDING = parseTerminalRecording(parse(FIXTURE_SOURCE), FIXTURE_FILE);
