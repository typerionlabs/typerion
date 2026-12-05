import {describe, expect, test, vi} from 'vite-plus/test';

import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';
import {attachPlotlyPicking} from '#/sandbox/display/plotlyPicking.ts';
import {createPlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';

/*
 * Tests.
 */

describe('Plotly picking', () => {
  test('category chips keep native legend entries and traces at matching strength', async () => {
    const data = [
      {type: 'scatter', mode: 'markers', name: 'clear', x: [1], y: [1]},
      {type: 'scatter', mode: 'markers', name: 'snow', x: [2], y: [2]}
    ];
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(
      element,
      data,
      {width: 400, height: 240, showlegend: true},
      {displayModeBar: false, responsive: false}
    );
    const report = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachPlotlyPicking(
      plot,
      library,
      {
        controlId: 0,
        bindingId: 'kinds',
        channels: ['color'],
        axes: [
          {kind: 'category', channel: 'color', title: 'Kind', categories: ['clear', 'snow'], isOrdered: false}
        ]
      },
      '#ff0000',
      report,
      undefined
    );
    const readLegend = (): readonly string[] =>
      [...plot.querySelectorAll('.legend .traces')].map(entry => getComputedStyle(entry).opacity);
    const finalDrawing = vi.fn();
    const finishDrawing = (): void => {
      if (getComputedStyle(plot.querySelectorAll('.scatterlayer .trace')[1]!).opacity === '0.35') {
        finalDrawing();
      }
    };
    plot.on('plotly_relayout', finishDrawing);
    try {
      picking.show([{kind: 'categories', categories: ['snow']}]);
      await vi.waitFor(() => expect(readLegend()).toEqual(['0.35', '1']));
      expect(getComputedStyle(plot.querySelector('.scatterlayer .trace')!).opacity).toBe('0.35');
      await library.relayout(plot, {width: 420});
      expect(readLegend()).toEqual(['0.35', '1']);
      picking.show([{kind: 'all'}]);
      await vi.waitFor(() => expect(readLegend()).toEqual(['1', '1']));
      expect(getComputedStyle(plot.querySelector('.scatterlayer .trace')!).opacity).toBe('1');
      const snow = plot.querySelectorAll('.legendtoggle')[1]!;
      const box = snow.getBoundingClientRect();
      mouse(snow, 'mousedown', box.x + box.width / 2, box.y + box.height / 2, 1);
      mouse(snow, 'mouseup', box.x + box.width / 2, box.y + box.height / 2, 0);
      await vi.waitFor(() =>
        expect(report).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['snow']}])
      );
      await vi.waitFor(() => expect(readLegend()).toEqual(['0.35', '1']));
      expect(plot.querySelectorAll('.scatterlayer .trace')).toHaveLength(2);
      picking.show([{kind: 'categories', categories: ['clear', 'snow']}]);
      await vi.waitFor(() => expect(readLegend()).toEqual(['1', '1']));
      const nextSnow = plot.querySelectorAll('.legendtoggle')[1]!;
      mouse(nextSnow, 'mousedown', box.x + box.width / 2, box.y + box.height / 2, 1);
      mouse(nextSnow, 'mouseup', box.x + box.width / 2, box.y + box.height / 2, 0);
      await vi.waitFor(() =>
        expect(report).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['clear']}])
      );
      await vi.waitFor(() => expect(finalDrawing).toHaveBeenCalled());
    } finally {
      plot.removeListener('plotly_relayout', finishDrawing);
      picking.dispose();
      library.purge(plot);
      plot.remove();
    }
  });

  test('a real box gesture reports a range and draws the page selection', async () => {
    const data = [{type: 'scatter', mode: 'markers', x: [1, 3, 6, 9], y: [1, 3, 6, 9]}];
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
        dragmode: 'select',
        xaxis: {range: [0, 10]},
        yaxis: {range: [0, 10]}
      },
      {displayModeBar: false, responsive: false}
    );
    const report = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachPlotlyPicking(
      plot,
      library,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'x', extent: [0, 10]}]
      },
      '#ff0000',
      report,
      undefined
    );
    const observeRelayout = vi.fn();
    plot.on('plotly_relayout', observeRelayout);
    try {
      const subplot = plot._fullLayout._plots?.xy;
      const drag = plot.querySelector('.nsewdrag');
      if (subplot === undefined || drag === null) {
        throw new Error('Plotly did not draw its cartesian drag layer.');
      }
      const rect = plot.getBoundingClientRect();
      const x = (fraction: number) => rect.left + subplot.xaxis._offset + fraction * subplot.xaxis._length;
      const y = (fraction: number) => rect.top + subplot.yaxis._offset + fraction * subplot.yaxis._length;
      mouse(drag, 'mousedown', x(0.2), y(0.9), 1);
      mouse(document, 'mousemove', x(0.7), y(0.1), 1);
      mouse(document, 'mouseup', x(0.7), y(0.1), 0);
      await vi.waitFor(() => expect(report).toHaveBeenCalled());
      const part = report.mock.calls.at(-1)?.[0][0];
      expect(part?.kind).toBe('range');
      if (part?.kind !== 'range') {
        throw new Error('The native selection did not produce a range.');
      }
      expect(part.range[0]).toBeCloseTo(2, 0);
      expect(part.range[1]).toBeCloseTo(7, 0);

      picking.show([{kind: 'range', range: [3, 6]}]);
      await vi.waitFor(() => {
        const selections = plot._fullLayout.selections;
        expect(Array.isArray(selections)).toBe(true);
        if (!Array.isArray(selections)) {
          throw new Error('Plotly has not drawn the selection.');
        }
        expect(selections).toEqual(expect.arrayContaining([expect.objectContaining({x0: 3, x1: 6})]));
      });

      picking.show([{kind: 'range', range: [1, 4]}]);
      picking.show([{kind: 'range', range: [2, 8]}]);
      await vi.waitFor(() => {
        expect(plot._fullLayout.selections).toEqual(
          expect.arrayContaining([expect.objectContaining({x0: 2, x1: 8})])
        );
      });
      picking.dispose();
      observeRelayout.mockClear();
      await library.relayout(plot, {'xaxis.range': [0, 9]});
      expect(observeRelayout).toHaveBeenCalled();
    } finally {
      picking.dispose();
      plot.removeListener('plotly_relayout', observeRelayout);
      library.purge(plot);
      plot.remove();
    }
  });

  test('a real category box selects the marks it crosses', async () => {
    const data = [{type: 'scatter', mode: 'markers', x: ['a', 'b', 'c'], y: [1, 2, 3]}];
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
        dragmode: 'select',
        xaxis: {type: 'category', range: [-0.5, 2.5]},
        yaxis: {range: [0, 4]}
      },
      {displayModeBar: false, responsive: false}
    );
    const report = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachPlotlyPicking(
      plot,
      library,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['x'],
        axes: [{kind: 'category', channel: 'x', title: 'x', categories: ['a', 'b', 'c'], isOrdered: true}]
      },
      '#ff0000',
      report,
      undefined
    );
    try {
      const subplot = plot._fullLayout._plots?.xy;
      const drag = plot.querySelector('.nsewdrag');
      if (subplot === undefined || drag === null) {
        throw new Error('Plotly did not draw its cartesian drag layer.');
      }
      const rect = plot.getBoundingClientRect();
      const x = (fraction: number) => rect.left + subplot.xaxis._offset + fraction * subplot.xaxis._length;
      const y = (fraction: number) => rect.top + subplot.yaxis._offset + fraction * subplot.yaxis._length;
      mouse(drag, 'mousedown', x(0.02), y(0.95), 1);
      mouse(document, 'mousemove', x(0.65), y(0.05), 1);
      mouse(document, 'mouseup', x(0.65), y(0.05), 0);
      await vi.waitFor(() =>
        expect(report).toHaveBeenCalledWith([{kind: 'categories', categories: ['a', 'b']}])
      );
    } finally {
      picking.dispose();
      library.purge(plot);
      plot.remove();
    }
  });

  test('a real multi-trace lasso reports flat rows and restores native indices', async () => {
    const data = [
      {type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2]},
      {type: 'scatter', mode: 'markers', x: [7, 8], y: [7, 8]}
    ];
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
        dragmode: 'lasso',
        xaxis: {range: [0, 10]},
        yaxis: {range: [0, 10]}
      },
      {displayModeBar: false, responsive: false}
    );
    const report = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachPlotlyPicking(
      plot,
      library,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['points'],
        axes: [{kind: 'points', channel: 'points', title: 'Points'}]
      },
      '#ff0000',
      report,
      createPlotlyPointIdentity(data)
    );
    try {
      const subplot = plot._fullLayout._plots?.xy;
      const drag = plot.querySelector('.nsewdrag');
      if (subplot === undefined || drag === null) {
        throw new Error('Plotly did not draw its cartesian drag layer.');
      }
      const rect = plot.getBoundingClientRect();
      const x = (fraction: number) => rect.left + subplot.xaxis._offset + fraction * subplot.xaxis._length;
      const y = (fraction: number) => rect.top + subplot.yaxis._offset + fraction * subplot.yaxis._length;
      mouse(drag, 'mousedown', x(0.6), y(0.4), 1);
      mouse(document, 'mousemove', x(0.9), y(0.4), 1);
      mouse(document, 'mousemove', x(0.9), y(0.1), 1);
      mouse(document, 'mousemove', x(0.6), y(0.1), 1);
      mouse(document, 'mouseup', x(0.6), y(0.4), 0);
      await vi.waitFor(() =>
        expect(report).toHaveBeenCalledWith([
          {
            kind: 'points',
            points: [
              {series: 0, index: 2},
              {series: 0, index: 3}
            ]
          }
        ])
      );
      picking.show([
        {
          kind: 'points',
          points: [
            {series: 0, index: 1},
            {series: 0, index: 3}
          ]
        }
      ]);
      await vi.waitFor(() => {
        const [first, second] = plot.data;
        expect(
          first && typeof first === 'object' && 'selectedpoints' in first && first.selectedpoints
        ).toEqual([1]);
        expect(
          second && typeof second === 'object' && 'selectedpoints' in second && second.selectedpoints
        ).toEqual([1]);
      });
      picking.dispose();
      report.mockClear();
      mouse(drag, 'mousedown', x(0.6), y(0.4), 1);
      mouse(document, 'mousemove', x(0.9), y(0.4), 1);
      mouse(document, 'mousemove', x(0.9), y(0.1), 1);
      mouse(document, 'mousemove', x(0.6), y(0.1), 1);
      mouse(document, 'mouseup', x(0.6), y(0.4), 0);
      expect(report).not.toHaveBeenCalled();
    } finally {
      picking.dispose();
      library.purge(plot);
      plot.remove();
    }
  });
});

/*
 * Helpers.
 */

function mouse(target: EventTarget, type: string, x: number, y: number, buttons: number): void {
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
      view: window
    })
  );
}
