import {expect, test} from 'vitest';

import {computeFolderSandboxLabel} from '#/lib/folderStore.ts';

/*
 * Tests.
 */

test('a folder notebook’s sandbox is a host name of its own, the same for the same path', () => {
  const label = computeFolderSandboxLabel('notes/stars.typerion.md');
  expect(label).toMatch(/^file-[a-z2-7]{13}$/);
  expect(computeFolderSandboxLabel('notes/stars.typerion.md')).toBe(label);
  expect(computeFolderSandboxLabel('notes/stars-2.typerion.md')).not.toBe(label);
});
