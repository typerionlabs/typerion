import {describe, expect, test, vi} from 'vite-plus/test';

import {attachHover, checkIsFrameShortcut} from '#/sandbox/display/chartHover.ts';
import {attachPointPicking} from '#/sandbox/display/pointPicking.ts';
import type {VegaView} from '#/sandbox/display/vegaLibrary.ts';
import {readVegaMarks} from '#/sandbox/display/vegaMarks.ts';

describe('Vega point picking', () => {
  test.each([
    {
      mode: 'one',
      axis: {kind: 'point', channel: 'point', title: 'Point'},
      pick: {kind: 'point', point: {series: 0, index: 1}}
    },
    {
      mode: 'many',
      axis: {kind: 'points', channel: 'points', title: 'Points'},
      pick: {kind: 'points', points: [{series: 0, index: 1}]}
    }
  ] as const)('picks the visible SVG shape in $mode mode when source marks overlap', ({mode, axis, pick}) => {
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;width:40px;height:40px';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '40');
    svg.setAttribute('height', '40');
    const shapes = [0, 1].map(() => {
      const shape = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      shape.setAttribute('cx', '10');
      shape.setAttribute('cy', '10');
      shape.setAttribute('r', '8');
      shape.setAttribute('fill', 'black');
      svg.append(shape);
      return shape;
    });
    root.append(svg);
    document.body.append(root);
    const items = shapes.map((shape, index) => ({
      x: 10,
      y: 10,
      _svg: shape,
      datum: {__row: index, value: index}
    }));
    const view: VegaView = {
      scenegraph: () => ({
        root: {marktype: 'group', items: [{items: [{marktype: 'symbol', role: 'mark', items}]}]}
      }),
      origin: () => [0, 0]
    };
    const readMarks = () => readVegaMarks(view, new DOMRect(0, 0, 40, 40), '__row');
    const hover = attachHover(root, readMarks, 'library', 'Chart');
    const onPick = vi.fn();
    const picking = attachPointPicking(root, readMarks, hover, onPick, mode, [axis]);
    try {
      expect(document.elementFromPoint(10, 10)).toBe(shapes[1]);
      root.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: 10,
          clientY: 10
        })
      );
      window.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: 10,
          clientY: 10
        })
      );
      expect(onPick).toHaveBeenCalledWith([pick]);
      if (mode === 'one') {
        expect(root.querySelector<HTMLElement>('[data-point-ring]')?.hidden).toBe(false);
        expect(svg.querySelector('[data-mark-picked]')).toBeNull();
      }
    } finally {
      picking.dispose();
      hover.dispose();
      root.remove();
    }
  });

  test('passes the notebook run shortcut through without changing the keyboard pick', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const marks = [{x: 10, y: 10, lines: ['First'], point: {series: 0, index: 0}}];
    const hover = attachHover(root, () => marks, 'library', 'Chart');
    const onPick = vi.fn();
    const picking = attachPointPicking(root, () => marks, hover, onPick, 'many', [
      {kind: 'points', channel: 'points', title: 'Points'}
    ]);
    try {
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      const shortcut = [true, false]
        .map(
          metaKey =>
            new KeyboardEvent('keydown', {
              key: 'Enter',
              shiftKey: true,
              metaKey,
              ctrlKey: !metaKey,
              cancelable: true
            })
        )
        .find(checkIsFrameShortcut);
      expect(shortcut).toBeDefined();
      if (shortcut === undefined) {
        throw new Error('No platform run shortcut found.');
      }
      root.dispatchEvent(shortcut);
      expect(shortcut.defaultPrevented).toBe(false);
      expect(onPick).not.toHaveBeenCalled();
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, cancelable: true}));
      expect(onPick).toHaveBeenCalledWith([{kind: 'points', points: [{series: 0, index: 0}]}]);
    } finally {
      picking.dispose();
      hover.dispose();
      root.remove();
    }
  });
});
