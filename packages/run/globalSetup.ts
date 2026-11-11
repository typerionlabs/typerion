import {fileURLToPath} from 'node:url';

import {build} from 'vite-plus';

/*
 * Constants.
 */

const VITE_CONFIG = fileURLToPath(new URL('./vite.config.ts', import.meta.url));

/*
 * Script.
 */

/**
 * Builds `dist/cli.js` once before the suites run it, so they check the bundle that ships.
 * @sideEffect Writes `dist/`.
 */
export default async function setup(): Promise<void> {
  await build({configFile: VITE_CONFIG, logLevel: 'warn'});
}
