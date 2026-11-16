import {globSync, readFileSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {expect, test} from 'vitest';

/*
 * Constants.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Every file a package's browser suites load, tests and fixtures alike. */
const SUITE_SOURCES = 'packages/*/src/**/*.{ts,tsx}';

/** The CDP switch that, once a page turns it on, leaves that page without a fine pointer for good. */
const TOUCH_SWITCH = 'setTouchEmulationEnabled';

/*
 * Tests.
 */

test('no suite switches a page to touch partway, since a touch suite runs in a browser that starts as one', () => {
  // A failed browser test leaves a folder of screenshots named for its file, which is no source.
  const switching = globSync(SUITE_SOURCES, {cwd: REPO_ROOT}).filter(
    path =>
      statSync(`${REPO_ROOT}${path}`).isFile() &&
      readFileSync(`${REPO_ROOT}${path}`, 'utf8').includes(TOUCH_SWITCH)
  );

  expect(switching).toEqual([]);
});
