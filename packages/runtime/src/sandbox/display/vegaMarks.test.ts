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

  test.each([
    {
      name: 'scale',
      matrix: {a: 0.5, b: 0, c: 0, d: 0.5, e: 100, f: 200},
      x: 112.5,
      y: 220,
      box: {left: 110, right: 115, top: 210, bottom: 220}
    },
    {
      name: 'skew and reflection',
      matrix: {a: -1, b: 1, c: 1, d: 1, e: 100, f: 200},
      x: 115,
      y: 265,
      box: {left: 90, right: 120, top: 240, bottom: 270}
    }
  ])('maps point and bar geometry through a native SVG screen transform: $name', ({matrix, x, y, box}) => {
    const view = createView([
      {
        marktype: 'rect',
        role: 'mark',
        items: [{x: 20, y: 40, width: 10, height: -20, datum: {row: 2, value: 1}}]
      }
    ]);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const transform = Object.assign(svg.createSVGMatrix(), matrix);
    const [mark] = readVegaMarks(view, new DOMRect(100, 200, 200, 150), 'row', transform);
    expect(mark).toMatchObject({
      x,
      y,
      box,
      point: {series: 0, index: 2}
    });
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

  test('uses only valid retained source-row indices as point references', () => {
    const view = createView([
      {
        marktype: 'symbol',
        role: 'mark',
        items: [
          {x: 1, y: 2, datum: {__row: 3, value: 10}},
          {x: 4, y: 5, datum: {__row: -1, value: 20}},
          {x: 6, y: 7, datum: {value: 30}}
        ]
      }
    ]);
    const marks = readVegaMarks(view, new DOMRect(), '__row');
    expect(marks[0]?.point).toEqual({series: 0, index: 3});
    expect(marks[1]?.point).toBeUndefined();
    expect(marks[2]?.point).toBeUndefined();
  });
  test('keeps a pickable mark even when its datum has no hover fields', () => {
    const view = createView([{marktype: 'symbol', role: 'mark', items: [{x: 1, y: 2, datum: {__row: 3}}]}]);
    expect(readVegaMarks(view, new DOMRect(), '__row')).toEqual([
      expect.objectContaining({point: {series: 0, index: 3}, lines: []})
    ]);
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
