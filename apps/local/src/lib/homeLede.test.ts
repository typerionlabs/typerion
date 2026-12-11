import {expect, test} from 'vitest';

import {computeHomeLede} from '#/lib/homeLede.ts';

/*
 * Tests.
 */

test("a folder's home page says notebooks save to the folder, never that drafts stay in the browser", () => {
  expect(computeHomeLede('folder')).toContain('Notebooks save to this folder.');
  expect(computeHomeLede('folder')).not.toContain('browser');
  expect(computeHomeLede('browser')).toContain('Drafts stay in this browser.');
});
