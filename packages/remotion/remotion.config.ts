import { Config } from '@remotion/cli/config';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { webpackOverrideFor } from './webpack-override';

/** The workspace around the working directory: the Studio may be started from its root or from this package. */
function workspaceRoot(start: string): string {
  if (existsSync(join(start, 'packages/remotion/webpack-override.ts')) || dirname(start) === start) return start;
  return workspaceRoot(dirname(start));
}

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.setCodec('h264');
Config.overrideWebpackConfig(webpackOverrideFor(workspaceRoot(process.cwd())));
