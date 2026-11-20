import {expect, test, vi} from 'vitest';

import {createAnnouncerLoader} from '#/lib/runAnnouncerLoad.ts';
import {createRunStore} from '#/runStore.ts';

/*
 * Tests.
 */

test('an announcer that cannot load means silence, with no error and no unhandled rejection', async () => {
  const withAnnouncer = createAnnouncerLoader(() => Promise.reject(new Error('The chunk is gone.')));
  const use = vi.fn();

  expect(() => withAnnouncer(createRunStore(), use)).not.toThrow();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(use).not.toHaveBeenCalled();
});
