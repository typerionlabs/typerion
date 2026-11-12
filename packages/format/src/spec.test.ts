import {readFile} from 'node:fs/promises';

import {expect, test} from 'vitest';

import {FORMAT_SPEC} from '#/spec.ts';

/*
 * Constants.
 */

const SPEC_FILE = new URL('../SPEC.md', import.meta.url);

/*
 * Tests.
 */

test('the specification export is SPEC.md as it stands', async () => {
  expect(FORMAT_SPEC).toBe(await readFile(SPEC_FILE, 'utf8'));
});
