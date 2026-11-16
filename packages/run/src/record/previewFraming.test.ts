import {describe, expect, it} from 'vite-plus/test';

import {computeCardBox, computeCardFrame} from '#/record/previewFraming.ts';

/*
 * Types.
 */

type Box = Parameters<typeof computeCardFrame>[0];
type RawImage = Parameters<typeof computeCardBox>[0];

/*
 * Constants.
 */

const WHITE = {red: 255, green: 255, blue: 255};
const PIXEL_CHANNELS = 4;
const COLOR_CHANNELS = 3;
const OPAQUE = 255;
const MARGIN = 24;
const ROOM = {width: 1000, height: 500};

/*
 * Tests.
 */

describe('computeCardBox', () => {
  it('omits small edge-cut fragments without cutting the drawing', () => {
    const image = paint(200, 120, [
      {x: 40, y: 20, width: 80, height: 60},
      {x: 194, y: 10, width: 6, height: 100},
      {x: 40, y: 114, width: 80, height: 6}
    ]);
    expect(computeCardBox(image, WHITE, 0)).toEqual({x: 40, y: 20, width: 80, height: 60});
  });

  it('keeps an edge legend that holds a substantial part of the drawing', () => {
    const image = paint(200, 120, [
      {x: 20, y: 20, width: 80, height: 60},
      {x: 150, y: 20, width: 50, height: 60}
    ]);
    expect(computeCardBox(image, WHITE, 0)).toEqual({x: 20, y: 20, width: 180, height: 60});
  });

  it('keeps a separated whole axis title even when it holds little ink', () => {
    const image = paint(200, 120, [
      {x: 40, y: 20, width: 80, height: 60},
      {x: 70, y: 100, width: 20, height: 6}
    ]);
    expect(computeCardBox(image, WHITE, 0)).toEqual({x: 40, y: 20, width: 80, height: 86});
  });

  it('adds the drawing margin but stops before a nearby clipped fragment', () => {
    const image = paint(160, 120, [
      {x: 40, y: 20, width: 80, height: 60},
      {x: 140, y: 10, width: 20, height: 10}
    ]);
    expect(computeCardBox(image, WHITE, MARGIN)).toEqual({x: 40, y: 20, width: 124, height: 108});
  });

  it('shows an empty figure with its full margin', () => {
    expect(computeCardBox(paint(20, 20, []), WHITE, MARGIN)).toEqual({
      x: 0,
      y: 0,
      width: 68,
      height: 68
    });
  });

  it('ignores transparent edge pixels rather than treating their RGB as ink', () => {
    const image = paint(100, 100, [{x: 40, y: 40, width: 20, height: 20}]);
    for (let y = 0; y < image.height; y += 1) {
      const at = y * image.width * PIXEL_CHANNELS;
      image.data.fill(0, at, at + 2 * PIXEL_CHANNELS);
    }
    expect(computeCardBox(image, WHITE, 0)).toEqual({x: 40, y: 40, width: 20, height: 20});
  });
});

describe('computeCardFrame', () => {
  it('fits a tall drawing whole rather than cropping its end', () => {
    const box = {x: 10, y: 20, width: 400, height: 1000};
    expect(computeCardFrame(box, ROOM, 2, 'whole')).toEqual({scale: 0.5, crop: box});
  });

  it('caps upscaling so a small figure stays sharp', () => {
    const box = {x: 0, y: 0, width: 100, height: 50};
    expect(computeCardFrame(box, ROOM, 2, 'whole')).toEqual({scale: 2, crop: box});
  });

  it('keeps a tall code cell full width and crops only its end', () => {
    expect(computeCardFrame({x: 0, y: 0, width: 400, height: 1000}, ROOM, 4, 'top')).toEqual({
      scale: 2.5,
      crop: {x: 0, y: 0, width: 400, height: 200}
    });
  });
});

/*
 * Helpers.
 */

function paint(width: number, height: number, boxes: readonly Box[]): RawImage {
  const data = new Uint8ClampedArray(width * height * PIXEL_CHANNELS).fill(OPAQUE);
  for (const box of boxes) {
    for (let y = box.y; y < box.y + box.height; y += 1) {
      for (let x = box.x; x < box.x + box.width; x += 1) {
        const at = (y * width + x) * PIXEL_CHANNELS;
        data.fill(0, at, at + COLOR_CHANNELS);
      }
    }
  }
  return {width, height, data};
}
