import {describe, expect, test, vi} from 'vite-plus/test';

import {attachPlotlyGestures} from '#/sandbox/display/plotlyGestures.ts';
import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';

function touch(plot: HTMLElement, x: number, y: number, identifier = 0): Touch {
  return new Touch({identifier, target: plot, clientX: x, clientY: y});
}

function dispatchTouch(
  plot: HTMLElement,
  type: string,
  touches: Touch[],
  changedTouches = touches
): TouchEvent {
  const event = new TouchEvent(type, {bubbles: true, cancelable: true, touches, changedTouches});
  plot.dispatchEvent(event);
  return event;
}

async function chart() {
  const data = [{type: 'scatter', mode: 'markers', x: [1, 9], y: [1, 9]}];
  const library = await loadPlotly(data, '4.1.1');
  const element = document.createElement('div');
  document.body.append(element);
  const plot = await library.react(
    element,
    data,
    {
      width: 400,
      height: 300,
      margin: {l: 40, r: 40, t: 40, b: 40},
      dragmode: false,
      xaxis: {range: [0, 10]},
      yaxis: {range: [0, 10]}
    },
    {displayModeBar: false, responsive: false}
  );
  return {plot, library};
}

describe('Plotly cooperative gestures', () => {
  test('modified wheel zooms the real axes while a plain wheel stays with the page', async () => {
    const {plot, library} = await chart();
    const hint = vi.fn();
    const release = attachPlotlyGestures(plot, library.relayout, 'select', hint);
    try {
      const subplot = plot._fullLayout._plots?.xy;
      if (subplot === undefined) {
        throw new Error('Plotly did not draw its cartesian subplot.');
      }
      const rect = plot.getBoundingClientRect();
      const plain = new WheelEvent('wheel', {bubbles: true, cancelable: true, deltaY: 10});
      plot.dispatchEvent(plain);
      expect(plain.defaultPrevented).toBe(false);
      expect(hint).toHaveBeenCalledOnce();
      const zoom = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: -Math.log(2) / 0.01,
        clientX: rect.left + subplot.xaxis._offset + subplot.xaxis._length / 2,
        clientY: rect.top + subplot.yaxis._offset + subplot.yaxis._length / 2
      });
      plot.dispatchEvent(zoom);
      expect(zoom.defaultPrevented).toBe(true);
      await vi.waitFor(() => {
        const axis = plot._fullLayout.xaxis as {readonly range: readonly number[]};
        expect(axis.range[0]).toBeCloseTo(2.5);
        expect(axis.range[1]).toBeCloseTo(7.5);
      });
      release();
      plot.dispatchEvent(plain);
      expect(hint).toHaveBeenCalledOnce();
    } finally {
      release();
      library.purge(plot);
      plot.remove();
    }
  });

  test('two fingers zoom the real subplot while one finger can scroll', async () => {
    const {plot, library} = await chart();
    const hint = vi.fn();
    const release = attachPlotlyGestures(plot, library.relayout, 'lasso', hint);
    try {
      const subplot = plot._fullLayout._plots?.xy;
      if (subplot === undefined) {
        throw new Error('Plotly did not draw its cartesian subplot.');
      }
      const rect = plot.getBoundingClientRect();
      const x = rect.left + subplot.xaxis._offset;
      const y = rect.top + subplot.yaxis._offset + subplot.yaxis._length / 2;
      const width = subplot.xaxis._length;
      const a = touch(plot, x + width * 0.2, y);
      dispatchTouch(plot, 'touchstart', [a]);
      const move = dispatchTouch(plot, 'touchmove', [touch(plot, x + width * 0.3, y)]);
      expect(move.defaultPrevented).toBe(false);
      expect(hint).toHaveBeenCalledWith('Use two fingers to move the chart');
      const b = touch(plot, x + width * 0.8, y, 1);
      expect(dispatchTouch(plot, 'touchstart', [a, b]).defaultPrevented).toBe(true);
      const moved = dispatchTouch(plot, 'touchmove', [
        touch(plot, x + width * 0.1, y),
        touch(plot, x + width * 0.9, y, 1)
      ]);
      expect(moved.defaultPrevented).toBe(true);
      await vi.waitFor(() => {
        const axis = plot._fullLayout.xaxis as {readonly range: readonly number[]};
        expect(axis.range[0]).toBeCloseTo(1.25);
        expect(axis.range[1]).toBeCloseTo(8.75);
      });
    } finally {
      release();
      library.purge(plot);
      plot.remove();
    }
  });

  test('release during a pending long press does not start a mouse gesture later', async () => {
    const {plot, library} = await chart();
    const gate = createGate();
    const started = createGate();
    const reset = createGate();
    const relayout = async (
      element: HTMLElement,
      update: Readonly<Record<string, unknown>>
    ): Promise<unknown> => {
      const result = await library.relayout(element, update);
      if (update.dragmode === 'select') {
        started.resolve();
        await gate.promise;
      }
      if (update.dragmode === false) {
        reset.resolve();
      }
      return result;
    };
    const down = vi.fn();
    document.addEventListener('mousedown', down);
    const release = attachPlotlyGestures(plot, relayout, 'select', () => {});
    try {
      const subplot = plot._fullLayout._plots?.xy;
      if (subplot === undefined) {
        throw new Error('Plotly did not draw its cartesian subplot.');
      }
      const rect = plot.getBoundingClientRect();
      const point = touch(
        plot,
        rect.left + subplot.xaxis._offset + subplot.xaxis._length / 2,
        rect.top + subplot.yaxis._offset + subplot.yaxis._length / 2
      );
      dispatchTouch(plot, 'touchstart', [point]);
      await started.promise;
      release();
      await reset.promise;
      gate.resolve();
      await gate.promise;
      await Promise.resolve();
      await Promise.resolve();
      expect(down).not.toHaveBeenCalled();
      expect(plot._fullLayout.dragmode).toBe(false);
    } finally {
      gate.resolve();
      release();
      document.removeEventListener('mousedown', down);
      library.purge(plot);
      plot.remove();
    }
  });
});

function createGate(): {readonly promise: Promise<void>; readonly resolve: () => void} {
  let finish: (() => void) | undefined;
  const promise = new Promise<void>(resolve => {
    finish = resolve;
  });
  return {
    promise,
    resolve: () => {
      if (finish === undefined) {
        throw new Error('The promise gate has no resolver.');
      }
      finish();
    }
  };
}
