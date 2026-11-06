import {describe, expect, test} from 'vite-plus/test';

import {holdPlotFrame} from '#/sandbox/display/vegaFrame.ts';

/*
 * Tests.
 */

describe('holdPlotFrame', () => {
  test("holds a single view's bounds to its plot and a margin, and draws each mark only within them", () => {
    const held = holdPlotFrame({
      marks: [
        {type: 'symbol', name: 'point'},
        {type: 'line', clip: true}
      ]
    });
    const [margin, point, line] = held.marks as Record<string, unknown>[];

    expect(margin).toMatchObject({type: 'rect', role: 'plot-margin', interactive: false});
    expect(point).toMatchObject({
      type: 'symbol',
      clip: {path: {signal: expect.stringContaining('width + 8')}}
    });
    // A mark already clipped to the plot stays so.
    expect(line).toEqual({type: 'line', clip: true});
  });

  test("holds each view of a concat or facet by its own size, and leaves a facet's headers be", () => {
    const header = {type: 'group', role: 'column-header', marks: [{type: 'text'}]};
    const cell = {
      type: 'group',
      style: 'cell',
      encode: {update: {width: {signal: 'child_width'}, height: {signal: 'child_height'}}},
      marks: [{type: 'symbol'}]
    };
    const held = holdPlotFrame({marks: [header, cell]});
    const [heldHeader, heldCell] = held.marks as Record<string, unknown>[];
    const [margin, point] = (heldCell?.marks ?? []) as Record<string, unknown>[];

    expect(heldHeader).toEqual(header);
    expect(margin).toMatchObject({
      role: 'plot-margin',
      encode: {update: {x2: {signal: '(child_width) + 8'}}}
    });
    expect(point).toMatchObject({clip: {path: {signal: expect.stringContaining('(child_height) + 8')}}});
  });
});
