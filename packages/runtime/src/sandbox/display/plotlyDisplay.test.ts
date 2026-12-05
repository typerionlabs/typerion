import {PALETTE} from '@typerionlabs/ui/palette';
import {describe, expect, test, vi} from 'vite-plus/test';
import {userEvent} from 'vitest/browser';

import {showPlotly} from '#/sandbox/display/plotlyDisplay.ts';
import type {FigureInteractions} from '#/sandbox/display/vegaDisplay.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import {SEQUENTIAL_COLORS} from '#/theme.ts';

/*
 * Constants.
 */

const INTERACTIONS: FigureInteractions = {
  onDrawing: () => undefined,
  picking: undefined,
  zoom: {onReady: () => undefined, onZoom: () => undefined}
};

/*
 * Tests.
 */

describe('Plotly display', () => {
  test.each(['light', 'dark'] as const)(
    'heatmaps inherit page inks and sequential colors in %s without replacing explicit colors',
    async theme => {
      const root = createRoot();
      root.style.color = PALETTE[theme].text;
      const drawing = await showPlotly(
        root,
        {
          kind: 'plotly',
          plotlyVersion: '4.1.1',
          figureJson: JSON.stringify({
            data: [
              {
                type: 'heatmap',
                z: [
                  [1, 2],
                  [3, 4]
                ],
                showscale: false
              },
              {
                type: 'heatmap',
                z: [
                  [4, 3],
                  [2, 1]
                ],
                colorscale: [
                  [0, 'white'],
                  [1, 'black']
                ],
                showscale: false
              }
            ],
            layout: {height: 300, title: {text: 'Heat'}}
          })
        },
        theme,
        () => true,
        INTERACTIONS
      );
      if (drawing === undefined) {
        throw new Error('The heatmaps did not draw.');
      }
      try {
        const graph = root.querySelector('.js-plotly-plot') as unknown as {
          _fullData: {colorscale: [number, string][]}[];
          _fullLayout: {paper_bgcolor: string; plot_bgcolor: string};
        };
        expect(graph._fullData[0].colorscale.map(([, color]) => color)).toEqual(SEQUENTIAL_COLORS);
        expect(graph._fullData[1].colorscale).toEqual([
          [0, 'white'],
          [1, 'black']
        ]);
        expect(graph._fullLayout.paper_bgcolor).toBe('transparent');
        expect(graph._fullLayout.plot_bgcolor).toBe('transparent');
        const title = root.querySelector('.gtitle');
        if (title === null) {
          throw new Error('The heatmap lost its title.');
        }
        const normalized = document.createElement('span');
        normalized.style.color = PALETTE[theme].text;
        root.append(normalized);
        expect(getComputedStyle(title).fill).toBe(getComputedStyle(normalized).color);
      } finally {
        drawing.release();
        root.remove();
      }
    }
  );

  test('axis picks keep native legend toggling and isolation while Escape clears their range', async () => {
    const root = createRoot();
    const onPick = vi.fn();
    const drawing = await showPlotly(
      root,
      {
        kind: 'plotly',
        plotlyVersion: '4.1.1',
        figureJson: JSON.stringify({
          data: [
            {name: 'First', x: [0, 100], y: [0, 100]},
            {name: 'Second', x: [0, 100], y: [100, 0]}
          ],
          layout: {height: 300}
        })
      },
      'light',
      () => true,
      {
        ...INTERACTIONS,
        picking: {
          binding: {
            controlId: 0,
            bindingId: 'range',
            channels: ['x'],
            axes: [{channel: 'x', kind: 'number', title: 'Distance', extent: [0, 100]}]
          },
          readPick: () => [{kind: 'range', range: [20, 60]}],
          onPick,
          onReady: show => show([{kind: 'range', range: [20, 60]}])
        }
      }
    );
    if (drawing === undefined) {
      throw new Error('The axis chart did not draw.');
    }
    try {
      await userEvent.click(root);
      onPick.mockClear();
      await userEvent.keyboard('{Escape}');
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'all'}]);
      const graph = root.querySelector('.js-plotly-plot') as unknown as {
        readonly data: readonly {readonly visible?: boolean | 'legendonly'}[];
      };
      const readVisibility = (): readonly (boolean | 'legendonly')[] =>
        graph.data.map(trace => trace.visible ?? true);
      await userEvent.click(root.querySelector('.legendtoggle')!);
      await vi.waitFor(() => expect(readVisibility()).toEqual(['legendonly', true]));
      await userEvent.click(root.querySelector('.legendtoggle')!);
      await vi.waitFor(() => expect(readVisibility()).toEqual([true, true]));
      await userEvent.dblClick(root.querySelector('.legendtoggle')!);
      await vi.waitFor(() => expect(readVisibility()).toEqual([true, 'legendonly']));
      drawing.release();
      onPick.mockClear();
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      expect(onPick).not.toHaveBeenCalled();
    } finally {
      drawing.release();
      root.remove();
    }
  });

  test('releasing one graph leaves another graph and its keyboard details usable', async () => {
    const firstRoot = createRoot();
    const secondRoot = createRoot();
    const first = await showPlotly(firstRoot, pie('Earlier', 2), 'light', () => true, INTERACTIONS);
    const second = await showPlotly(secondRoot, pie('Current', 7), 'light', () => true, INTERACTIONS);
    if (first === undefined || second === undefined) {
      throw new Error('A current graph was not drawn.');
    }
    try {
      first.release();
      expect(firstRoot.querySelector('.pielayer')).toBeNull();
      expect(secondRoot.querySelectorAll('.pielayer .slice')).toHaveLength(1);
      secondRoot.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(secondRoot.querySelector('[data-hover-said]')?.textContent).toContain('Label: Current');
      expect(secondRoot.querySelector('[data-hover-said]')?.textContent).toContain('Value: 7');
    } finally {
      first.release();
      second.release();
      firstRoot.remove();
      secondRoot.remove();
    }
  });

  test('native authored templates control colors, marker defaults and named annotations', async () => {
    const root = createRoot();
    const display = {
      kind: 'plotly' as const,
      plotlyVersion: '4.1.1',
      figureJson: JSON.stringify({
        data: [
          {type: 'scatter', mode: 'markers', x: [1, 2], y: [2, 3]},
          {type: 'scatter', mode: 'markers', x: [3, 4], y: [1, 2]}
        ],
        layout: {
          height: 300,
          template: {
            data: {scatter: [{marker: {opacity: 0.4}}]},
            layout: {
              colorway: ['navy', 'gold'],
              xaxis: {title: {text: 'Travel distance'}},
              annotations: [
                {name: 'authored-note', text: 'Authored template', x: 0.5, y: 0.5, showarrow: false}
              ]
            }
          }
        }
      })
    };
    const drawing = await showPlotly(root, display, 'light', () => true, INTERACTIONS);
    if (drawing === undefined) {
      throw new Error('The authored template was not drawn.');
    }
    try {
      const points = [...root.querySelectorAll('.scatterlayer path.point')];
      expect(points.map(point => getComputedStyle(point).fill)).toEqual([
        'rgb(0, 0, 128)',
        'rgb(0, 0, 128)',
        'rgb(255, 215, 0)',
        'rgb(255, 215, 0)'
      ]);
      expect(points.map(point => getComputedStyle(point).opacity)).toEqual(['0.4', '0.4', '0.4', '0.4']);
      const notes = root.querySelectorAll('.annotation-text');
      expect(notes).toHaveLength(1);
      expect(notes[0]?.textContent).toBe('Authored template');
      expect(notes[0]?.getBoundingClientRect().width).toBeGreaterThan(0);
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(root.querySelector('[data-hover-said]')?.textContent).toContain('Travel distance: 1');
    } finally {
      drawing.release();
      root.remove();
    }
  });

  test('R layout inks cannot recolor authored traces or template trace defaults', async () => {
    const root = createRoot();
    root.style.color = 'rgb(20, 40, 60)';
    const black = 'rgba(0,0,0,1)';
    const drawing = await showPlotly(
      root,
      {
        kind: 'plotly',
        plotlyVersion: '4.1.1',
        inkColors: {ink: black, grid: 'rgba(0,0,0,0.1)'},
        figureJson: JSON.stringify({
          data: [
            {type: 'scatter', mode: 'markers', x: [1, 2], y: [2, 3], marker: {color: black}},
            {type: 'scatter', mode: 'markers', x: [3, 4], y: [1, 2]},
            {type: 'bar', x: [5], y: [2]}
          ],
          layout: {
            height: 300,
            title: {text: 'Scoped ink'},
            font: {color: black},
            colorway: [black],
            template: {data: {scatter: [{marker: {color: black}}]}}
          }
        })
      },
      'light',
      () => true,
      INTERACTIONS
    );
    if (drawing === undefined) {
      throw new Error('The native ink case was not drawn.');
    }
    try {
      const points = [...root.querySelectorAll('.scatterlayer path.point')];
      expect(points.map(point => getComputedStyle(point).fill)).toEqual([
        'rgb(0, 0, 0)',
        'rgb(0, 0, 0)',
        'rgb(0, 0, 0)',
        'rgb(0, 0, 0)'
      ]);
      const bar = root.querySelector('.barlayer path');
      if (bar === null) {
        throw new Error('The native palette-colored bar was not drawn.');
      }
      expect(getComputedStyle(bar).fill).toBe('rgb(0, 0, 0)');
      const title = root.querySelector('.gtitle');
      if (title === null) {
        throw new Error('The native chart title was not drawn.');
      }
      expect(getComputedStyle(title).fill).toBe('rgb(20, 40, 60)');
    } finally {
      drawing.release();
      root.remove();
    }
  });

  test('pointer and keyboard picking name original flat rows across real traces', async () => {
    const root = createRoot();
    const onPick = vi.fn();
    const drawing = await showPlotly(
      root,
      {
        kind: 'plotly',
        plotlyVersion: '4.1.1',
        figureJson: JSON.stringify({
          data: [
            {type: 'scatter', mode: 'markers', x: ['2025-01-01', '2025-01-02'], y: [1, 2]},
            {type: 'scatter', mode: 'markers', x: ['2025-01-03', '2025-01-04'], y: [3, 4]}
          ],
          layout: {height: 300, dragmode: 'lasso'}
        })
      },
      'light',
      () => true,
      {
        ...INTERACTIONS,
        picking: {
          binding: {
            controlId: 0,
            bindingId: 'binding',
            channels: ['point'],
            axes: [{kind: 'point', channel: 'point', title: 'Point'}]
          },
          readPick: () => [{kind: 'all'}],
          onPick,
          onReady: () => {}
        }
      }
    );
    if (drawing === undefined) {
      throw new Error('The native graph was not drawn.');
    }
    try {
      await clickPlotlyMark(root, 2);
      expect(onPick).toHaveBeenCalledWith([{kind: 'point', point: {series: 0, index: 2}}]);
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}));
      onPick.mockClear();
      for (const _ of [0, 1, 2]) {
        root.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      }
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', cancelable: true}));
      expect(onPick).toHaveBeenCalledWith([{kind: 'point', point: {series: 0, index: 2}}]);
      drawing.release();
      onPick.mockClear();
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', cancelable: true}));
      expect(onPick).not.toHaveBeenCalled();
    } finally {
      drawing.release();
      root.remove();
    }
  });

  test('rejects a layout array instead of drawing an empty chart', async () => {
    const display = {...pie('Invalid', 2), figureJson: '{"data":[],"layout":[]}'};
    await expect(
      showPlotly(document.createElement('div'), display, 'light', () => true, INTERACTIONS)
    ).rejects.toThrow(TypeError);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Adds the display's actual available width to the test document. */
function createRoot(): HTMLElement {
  const root = document.createElement('div');
  root.style.width = '400px';
  document.body.append(root);
  return root;
}

function pie(label: string, value: number): Extract<FigureValue, {readonly kind: 'plotly'}> {
  return {
    kind: 'plotly',
    plotlyVersion: '4.1.1',
    figureJson: JSON.stringify({
      data: [{type: 'pie', labels: [label], values: [value]}],
      layout: {height: 300}
    })
  };
}

/** @sideEffect Clicks the real drag surface at a mark's drawn position. */
async function clickPlotlyMark(root: HTMLElement, index: number): Promise<void> {
  const mark = root.querySelectorAll('.scatterlayer .point')[index];
  const drag = root.querySelector('.nsewdrag');
  if (mark === undefined || drag === null) {
    throw new Error('The real Plotly graph lost its mark or drag surface.');
  }
  const pointBox = mark.getBoundingClientRect();
  const dragBox = drag.getBoundingClientRect();
  await userEvent.click(drag, {
    position: {
      x: pointBox.left + pointBox.width / 2 - dragBox.left,
      y: pointBox.top + pointBox.height / 2 - dragBox.top
    }
  });
}
