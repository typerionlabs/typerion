import {expect, it} from 'vitest';

import {createDraftHolds} from '#/lib/draftText.ts';

/*
 * Tests.
 */

it('counts each open draft until its hold is released, once however often it is released', () => {
  const holds = createDraftHolds();
  const releaseGrid = holds.take();
  const releaseName = holds.take();
  expect(holds.count()).toBe(2);
  releaseGrid();
  releaseGrid();
  expect(holds.count()).toBe(1);
  releaseName();
  expect(holds.count()).toBe(0);
});
