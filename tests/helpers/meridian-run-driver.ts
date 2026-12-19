// Runs `runMeridianCommand` in its own process so that a test can signal it the way a terminal or `kill` does (ST-252).
// argv: <workspace> <Meridian's arguments…>
import { runMeridianCommand } from '../../packages/cli/src/meridian.ts';

const [root, ...args] = process.argv.slice(2);
process.exitCode = await runMeridianCommand(root!, args, { env: { ...process.env } });
