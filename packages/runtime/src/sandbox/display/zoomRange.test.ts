import {expect, test} from 'vite-plus/test';

import {computeZoomedRange} from '#/sandbox/display/zoomRange.ts';

test('a zoom keeps its anchor in place, and a shift moves by the new width', () => {
  expect(computeZoomedRange([0, 8], 0.25, 2, 0)).toEqual([1, 5]);
  expect(computeZoomedRange([0, 8], 0.5, 1, 0.1)).toEqual([0.8, 8.8]);
});
