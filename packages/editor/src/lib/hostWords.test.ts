import {expect, test} from 'vitest';

import {chooseHostWords} from '#/lib/hostWords.ts';

/*
 * Tests.
 */

test("a host's words win, and none or an empty string keeps the default", () => {
  expect(chooseHostWords('Delete this draft?', 'Delete this notebook?')).toBe('Delete this draft?');
  expect(chooseHostWords(undefined, 'Delete this notebook?')).toBe('Delete this notebook?');
  expect(chooseHostWords('', 'Delete this notebook?')).toBe('Delete this notebook?');
});
