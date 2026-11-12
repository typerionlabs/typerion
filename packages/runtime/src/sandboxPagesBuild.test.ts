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

test('its build writes the sandbox pages through the task cache alone, which a cache hit trusts', async () => {
  const {scripts} = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {scripts: Record<string, string>};
  const {default: config} = (await import(VITE_CONFIG.href)) as {default: UserConfig};

  expect(scripts.build).toBe('vp run pages');
  expect(config.run?.tasks).toMatchObject({pages: {command: 'vp build'}});
});
