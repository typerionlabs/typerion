import {expect, test} from 'vite-plus/test';

import {computeRecordedPictureRange, RECORDED_PICTURE_WIDTHS} from '#/recordedPictureWidths.ts';

/*
 * Tests.
 */

test('each capture shows in its own width range, so a box never draws two captures over each other', () => {
  const ranges = RECORDED_PICTURE_WIDTHS.map(computeRecordedPictureRange);
  for (const [index, width] of RECORDED_PICTURE_WIDTHS.entries()) {
    expect(ranges[index]!.minWidth).toBeLessThanOrEqual(width);
    expect(ranges[index]!.maxWidth).toBeGreaterThanOrEqual(width);
  }
  for (const [index, range] of ranges.slice(1).entries()) {
    expect(range.minWidth).toBeGreaterThan(ranges[index]!.maxWidth);
  }
});
