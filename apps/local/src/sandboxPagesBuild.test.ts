import {readFileSync} from 'node:fs';

import type {UserConfig} from 'vite-plus';
import {expect, test} from 'vitest';

/*
 * Constants.
 */

const PACKAGE_JSON = new URL('../package.json', import.meta.url);

/** Outside `src`, so it's loaded by its URL. */
const VITE_CONFIG = new URL('../vite.config.ts', import.meta.url);

/*
 * Tests.
 */

test("its dev server and its suites build the runtime's sandbox pages first, through the cached task", async () => {
  const {scripts} = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {scripts: Record<string, string>};
  const {default: config} = (await import(VITE_CONFIG.href)) as {default: UserConfig};

  expect([scripts.dev, scripts.test]).toEqual(['vp run dev-server', 'vp run suites']);
  expect(config.run?.tasks).toMatchObject({
    'dev-server': {dependsOn: ['@typerionlabs/runtime#build']},
    suites: {dependsOn: ['@typerionlabs/runtime#build']}
  });
});
