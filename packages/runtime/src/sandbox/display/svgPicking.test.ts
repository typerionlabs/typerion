import {describe, expect, test, vi} from 'vite-plus/test';

import {attachSvgPicking, computeSvgAxisMap} from '#/sandbox/display/svgPicking.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import type {SvgPickMap} from '#/schemas/displays.ts';

/*
 * Constants.
 */

/** A plot inside Plot's default margins on a 640 by 400 figure, its x axis running 0 to 10. */
const MAP: SvgPickMap = {
  box: {left: 40, top: 20, width: 580, height: 350},
  x: {kind: 'continuous', domain: [0, 10], range: [40, 620], scale: 'linear'}
};

/*
 * Tests.
 */

describe('computeSvgAxisMap', () => {
  test("takes a linear axis's values to the plot's own pixels and back", () => {
    const axis = computeSvgAxisMap(
      {kind: 'continuous', domain: [0, 10], range: [40, 620], scale: 'linear'},
      at => at - 40
    );

    expect(axis.kind === 'continuous' && axis.toPixel(5)).toBe(290);
    expect(axis.kind === 'continuous' && axis.fromPixel(290)).toBe(5);
  });

  test('spaces a log axis by its powers of ten', () => {
    const axis = computeSvgAxisMap(
      {kind: 'continuous', domain: [1, 100], range: [0, 200], scale: 'log'},
      at => at
    );

    expect(axis.kind === 'continuous' && axis.toPixel(10)).toBeCloseTo(100);
    expect(axis.kind === 'continuous' && axis.fromPixel(100)).toBeCloseTo(10);
  });

  test("keeps each band's start before its end on an axis drawn the other way", () => {
    const axis = computeSvgAxisMap(
      {kind: 'bands', bands: [{category: 'wet', start: 300, end: 200}]},
      at => 400 - at
    );

    expect(axis).toEqual({kind: 'bands', bands: [{category: 'wet', start: 100, end: 200}]});
  });
});

describe('attachSvgPicking', () => {
  test('picks the range a mouse drags across, read through the SVG as the page lays it out', () => {
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:400px';
    root.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400" style="display:block"></svg>';
    document.body.append(root);
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachSvgPicking(
      root,
      MAP,
      {
        controlId: 0,
        bindingId: 'dots',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'High', extent: [0, 10]}]
      },
      onPick,
      () => undefined
    );
    try {
      const at = (clientX: number) => ({
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX,
        clientY: 200
      });
      root.dispatchEvent(new PointerEvent('pointerdown', {...at(156), bubbles: true}));
      window.dispatchEvent(new PointerEvent('pointermove', at(214)));
      window.dispatchEvent(new PointerEvent('pointermove', at(272)));
      window.dispatchEvent(new PointerEvent('pointerup', at(272)));

      const part = onPick.mock.calls[0]?.[0][0];
      expect(part?.kind).toBe('range');
      expect(part?.kind === 'range' && part.range[0]).toBeCloseTo(2);
      expect(part?.kind === 'range' && part.range[1]).toBeCloseTo(4);
    } finally {
      picking.dispose();
      root.remove();
    }
  });
});
