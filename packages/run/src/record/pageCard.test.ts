import {expect, test} from 'vite-plus/test';

import {readPaintedColor} from '#/record/pageCard.ts';

/*
 * Tests.
 */

test('a card takes the color a background paints, and looks past one that paints nothing', () => {
  expect(readPaintedColor('rgb(243, 244, 248)')).toEqual({red: 243, green: 244, blue: 248});
  expect(readPaintedColor('rgba(12, 14, 20, 0.5)')).toEqual({red: 12, green: 14, blue: 20});
  expect(readPaintedColor('rgba(0, 0, 0, 0)')).toBeUndefined();
  expect(readPaintedColor('transparent')).toBeUndefined();
});
