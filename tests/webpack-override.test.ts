// The webpack override of the render bundle and Remotion Studio: `lottie-web` resolves to its light player (no
// expression engine, ST-090), and core's NodeNext `./x.js` imports resolve to the TypeScript sources.
import { describe, expect, it } from 'vitest';
import { webpackOverrideFor } from '../packages/remotion/webpack-override.ts';

const webpackOverride = webpackOverrideFor(process.cwd());

type Config = Parameters<typeof webpackOverride>[0];

describe('webpackOverride', () => {
  it('adds the light Lottie player beside the aliases of an alias map, and the .js extension alias', async () => {
    const { resolve } = await webpackOverride({ resolve: { alias: { react: '/react' }, extensions: ['.ts'] } } as Config);
    expect(resolve?.alias).toMatchObject({ react: '/react', 'lottie-web$': 'lottie-web/build/player/lottie_light.js' });
    expect(resolve?.extensionAlias).toEqual({ '.js': ['.ts', '.tsx', '.js'] });
    expect(resolve?.extensions).toEqual(['.ts']);
  });

  it('appends the light Lottie player to an alias list', async () => {
    const first = { name: 'react', alias: '/react' };
    const { resolve } = await webpackOverride({ resolve: { alias: [first] } } as Config);
    expect(resolve?.alias).toEqual(
      expect.arrayContaining([first, { name: 'lottie-web', alias: 'lottie-web/build/player/lottie_light.js', onlyModule: true }]),
    );
  });
});
