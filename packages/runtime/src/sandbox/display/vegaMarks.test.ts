import {describe, expect, test} from 'vite-plus/test';

import type {VegaView} from '#/sandbox/display/vegaLibrary.ts';
import {readVegaMarks} from '#/sandbox/display/vegaMarks.ts';

/*
 * Tests.
 */

describe('readVegaMarks', () => {
  test('places a bar by its group, the chart and its rectangle, with its own details', () => {
    const marks = readVegaMarks(
      createView([
        {
          marktype: 'group',
          items: [
            {
              x: 10,
              y: 20,
              items: [
                {
                  marktype: 'rect',
                  role: 'mark',
                  items: [{x: 0, y: 30, width: 8, height: -10, datum: {}, tooltip: {Day: 'Mon', Rain: 3}}]
                }
              ]
            }
          ]
        }
      ]),
      new DOMRect(100, 200, 400, 300)
    );

    expect(marks).toEqual([
      {x: 114, y: 250, lines: ['Day: Mon', 'Rain: 3'], box: {left: 110, top: 240, right: 118, bottom: 250}}
    ]);
  });

  test('reads a horizontal area as one violin, saying the span it covers', () => {
    const items = [10, 20, 30].map((y, index) => ({
      x: 50 - index * 5,
      x2: 50 + index * 5,
      y,
      orient: 'horizontal',
      datum: {},
      tooltip: {Kind: 'a', Value: 3 - index}
    }));

    const marks = readVegaMarks(createView([{marktype: 'area', role: 'mark', items}]), new DOMRect());

    expect(marks).toEqual([expect.objectContaining({lines: ['Kind: a', 'Value: 1 – 3'], y: 30})]);
  });
});

/*
 * Helpers.
 */

function createView(marks: readonly unknown[]): VegaView {
  return {
    scenegraph: () => ({root: {marktype: 'group', items: [{x: 0, y: 0, items: marks}]}}),
    origin: () => [0, 0]
  };
}
