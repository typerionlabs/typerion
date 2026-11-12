import {readFileSync} from 'node:fs';

import {SHARE_HINTS} from '@typerionlabs/format/cells';
import {expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const RUN_CELL = readFileSync(new URL('./runCell.R', import.meta.url), 'utf8');

/** `share_hints <- c(...)`, the sentences the run adds to a read of a name another cell keeps. */
const SHARE_HINTS_PATTERN = /share_hints <- c\(([^)]*)\)/;

const HINT_PATTERN = /(\w+) = "([^"]*)"/g;

/*
 * Tests.
 */

test("tells an R cell how to share a name in the check's own words", () => {
  const block = SHARE_HINTS_PATTERN.exec(RUN_CELL)?.[1] ?? '';

  expect(
    Object.fromEntries([...block.matchAll(HINT_PATTERN)].map(([, language, hint]) => [language, hint]))
  ).toEqual(SHARE_HINTS);
});
