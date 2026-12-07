import {describe, expect, it} from 'vite-plus/test';

import {
  computeCardBox,
  computeCardFrame,
  computeFillFrame,
  findFullBleedBox
} from '#/record/previewFraming.ts';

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
const CARD = {width: 1200, height: 630};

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
    expect(computeCardFrame(box, ROOM, 'whole')).toEqual({scale: 0.5, crop: box});
  });

  it('enlarges a small figure to fit the available room', () => {
    const box = {x: 0, y: 0, width: 100, height: 50};
    expect(computeCardFrame(box, ROOM, 'whole')).toEqual({scale: 10, crop: box});
  });

  it('keeps a tall code cell full width and crops only its end', () => {
    expect(computeCardFrame({x: 0, y: 0, width: 400, height: 1000}, ROOM, 'top')).toEqual({
      scale: 2.5,
      crop: {x: 0, y: 0, width: 400, height: 200}
    });
  });
});

describe('findFullBleedBox', () => {
  it('finds a picture that paints its own box edge to edge', () => {
    const image = paint(200, 120, [{x: 20, y: 10, width: 160, height: 100}]);
    expect(findFullBleedBox(image, WHITE)).toEqual({x: 20, y: 10, width: 160, height: 100});
  });

  it('finds the painted picture inside a thin recorded frame without keeping its inset', () => {
    const image = paint(400, 250, [
      {x: 1, y: 1, width: 398, height: 1},
      {x: 1, y: 248, width: 398, height: 1},
      {x: 1, y: 1, width: 1, height: 248},
      {x: 398, y: 1, width: 1, height: 248},
      {x: 5, y: 4, width: 390, height: 242}
    ]);
    expect(findFullBleedBox(image, WHITE)).toEqual({x: 5, y: 4, width: 390, height: 242});
  });

  it('finds none for a drawing whose marks leave its own box mostly surface', () => {
    const image = paint(200, 120, [
      {x: 20, y: 10, width: 160, height: 4},
      {x: 20, y: 10, width: 4, height: 100}
    ]);
    expect(findFullBleedBox(image, WHITE)).toBeUndefined();
  });

  it.each([
    {gapHeight: 10, shouldFill: true},
    {gapHeight: 12, shouldFill: false}
  ])(
    'allows only small surface-colored patches inside a painted picture: $gapHeight',
    ({gapHeight, shouldFill}) => {
      const gapTop = (100 - gapHeight) / 2;
      const gapBottom = gapTop + gapHeight;
      const image = paint(200, 100, [
        {x: 0, y: 0, width: 200, height: gapTop},
        {x: 0, y: gapBottom, width: 200, height: 100 - gapBottom},
        {x: 0, y: gapTop, width: 50, height: gapHeight},
        {x: 150, y: gapTop, width: 50, height: gapHeight}
      ]);
      expect(findFullBleedBox(image, WHITE) !== undefined).toBe(shouldFill);
    }
  );
});

describe('computeFillFrame', () => {
  it('crops a slightly narrow picture to the card, keeping its middle', () => {
    expect(computeFillFrame({x: 0, y: 0, width: 1600, height: 1000}, CARD)).toEqual({
      scale: 0.75,
      crop: {x: 0, y: 80, width: 1600, height: 840}
    });
  });

  it('fills at the inclusive crop limit but not beyond it', () => {
    expect(computeFillFrame({x: 0, y: 0, width: 80, height: 100}, {width: 100, height: 100})).toEqual({
      scale: 1.25,
      crop: {x: 0, y: 10, width: 80, height: 80}
    });
    expect(computeFillFrame({x: 0, y: 0, width: 79, height: 100}, {width: 100, height: 100})).toBeUndefined();
  });

  it('centers a wide picture without losing its vertical extent', () => {
    expect(computeFillFrame({x: 10, y: 20, width: 120, height: 100}, {width: 100, height: 100})).toEqual({
      scale: 1,
      crop: {x: 20, y: 20, width: 100, height: 100}
    });
  });

  it.each([
    ['an orbit', 1260, 1000],
    ['spinning circles', 890, 1000]
  ])('leaves %s fitted, since filling would crop too much of it', (_, width, height) => {
    expect(computeFillFrame({x: 0, y: 0, width, height}, CARD)).toBeUndefined();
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
