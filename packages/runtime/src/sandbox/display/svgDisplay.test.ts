import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {showSvg} from '#/sandbox/display/svgDisplay.ts';
import type {FigurePicking} from '#/sandbox/display/vegaDisplay.ts';
import {createDotFigure} from '#/sandbox/plotFigure.fixture.ts';
import {readPlotFigure, readPlotPick} from '#/sandbox/plotFigure.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import type {ChartMark} from '#/schemas/displays.ts';

/*
 * Constants.
 */

const MARKUP =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" aria-label="Rain by high"><circle cx="20" cy="30" r="3"/><circle cx="70" cy="60" r="3"/></svg>';

const MARKS: readonly ChartMark[] = [
  {x: 70, y: 60, lines: ['high: 9', 'rain_mm: 8']},
  {x: 20, y: 30, lines: ['high: 2', 'rain_mm: 1']}
];

const DOTS = [
  {high: 2, rain: 1},
  {high: 3, rain: 2},
  {high: 4, rain: 1},
  {high: 9, rain: 8},
  {high: 0, rain: 0}
] as const;

const AXIS_CASES = [
  {name: 'scaled xy', channels: ['x', 'y'], omitted: undefined, marks: 'kept'},
  {name: 'x without a y scale', channels: ['x'], omitted: 'y', marks: 'kept'},
  {name: 'y without an x scale', channels: ['y'], omitted: 'x', marks: 'kept'},
  {name: 'xy past the marks text cap', channels: ['x', 'y'], omitted: undefined, marks: 'over-limit'}
] as const;

/*
 * Tests.
 */

describe('showSvg', () => {
  const roots: HTMLElement[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      root.remove();
    }
  });

  test('draws an SVG without marks as a picture, with no focus stop', () => {
    const root = createRoot(roots);

    const release = showSvg(root, {kind: 'svg', markup: MARKUP});

    expect(release).toBeUndefined();
    expect(root.querySelector('svg')).not.toBeNull();
    expect(root.hasAttribute('tabindex')).toBe(false);
  });

  test('says under a chart, in its reading order, why its marks show no details, keeping its name', () => {
    const root = createRoot(roots);
    const reason = "This chart's details can't be shown: its marks hold more than 2 MB of text.";

    showSvg(root, {kind: 'svg', markup: MARKUP, marksError: reason});

    const note = root.querySelector('[data-marks-error]');
    expect(note?.textContent).toBe(reason);
    expect(note?.previousElementSibling?.localName).toBe('svg');
    expect(note?.getAttribute('role')).toBeNull();
    expect(root.querySelector('svg')?.getAttribute('aria-label')).toBe('Rain by high');
    expect(root.hasAttribute('aria-label')).toBe(false);
    expect(root.hasAttribute('tabindex')).toBe(false);
  });

  test("steps a chart's marks left to right by keyboard, each named as every chart's hover names it", () => {
    const root = createRoot(roots);

    const release = showSvg(root, {kind: 'svg', markup: MARKUP, marks: MARKS});
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));

    expect(root.tabIndex).toBe(0);
    expect(root.querySelector('[data-hover-said]')?.textContent).toBe('High: 2, Rain mm: 1. 1 of 2.');
    release?.();
    expect(root.hasAttribute('tabindex')).toBe(false);
  });

  test("picks the stepped mark by its place in the figure's marks", () => {
    const root = createRoot(roots);
    const onPick = vi.fn();
    const picking = {
      binding: {
        controlId: 0,
        bindingId: 'kinds',
        channels: ['points'],
        axes: [{kind: 'points', channel: 'points', title: 'Kinds'}]
      },
      readPick: (): readonly ChartPickPart[] => [{kind: 'points', points: []}],
      onPick,
      onReady: () => undefined
    } satisfies FigurePicking;

    const release = showSvg(
      root,
      {kind: 'svg', markup: MARKUP, marks: MARKS, pick: picking.binding},
      picking
    );
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', cancelable: true}));

    expect(onPick).toHaveBeenCalledWith([{kind: 'points', points: [{series: 0, index: 1}]}]);
    release?.();
  });

  test('a single native shape pick reports its row index', () => {
    const root = createRoot(roots);
    const onPick = vi.fn();
    const picking: FigurePicking = {
      binding: {
        controlId: 0,
        bindingId: 'country',
        channels: ['point'],
        axes: [{kind: 'point', channel: 'point', title: 'Country'}]
      },
      readPick: () => [{kind: 'all'}],
      onPick,
      onReady: () => undefined
    };
    const release = showSvg(root, {kind: 'svg', markup: MARKUP, marks: MARKS}, picking);
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Home'}));
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', cancelable: true}));
    expect(onPick).toHaveBeenCalledWith([{kind: 'point', point: {series: 0, index: 1}}]);
    release?.();
  });

  test('refuses a pick along axes that came without a map of where they lie', () => {
    const root = createRoot(roots);
    const binding = {
      controlId: 0,
      bindingId: 'dots',
      channels: ['x'],
      axes: [{kind: 'number', channel: 'x', title: 'High', extent: [0, 10]}]
    } as const;
    const picking: FigurePicking = {
      binding,
      readPick: () => [{kind: 'all'}],
      onPick: () => undefined,
      onReady: () => undefined
    };

    expect(() => showSvg(root, {kind: 'svg', markup: MARKUP, marks: MARKS, pick: binding}, picking)).toThrow(
      'An SVG chart picks along its axes only with a map of where they lie.'
    );
    expect(root.hasAttribute('tabindex')).toBe(false);
  });

  test.each(AXIS_CASES)('$name selects three of five dots', ({channels, omitted, marks}) => {
    const root = createRoot(roots);
    root.style.cssText = 'position:fixed;left:60px;top:40px;width:320px;height:200px';
    const drawnFigure = createDotFigure(DOTS);
    const scale = drawnFigure.scale.bind(drawnFigure);
    const figure = Object.assign(drawnFigure, {
      scale: (name: string) => (name === omitted ? undefined : scale(name))
    });
    figure.setAttribute('style', 'display:block;width:320px;height:200px');
    const {map, axes} = readPlotPick(figure, channels);
    const plot = readPlotFigure(figure, 'sans-serif');
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const binding = {controlId: 0, bindingId: 'dots', channels, axes};
    const release = showSvg(
      root,
      {
        kind: 'svg',
        markup: plot.markup,
        marks: marks === 'kept' ? plot.marks : undefined,
        marksError:
          marks === 'over-limit'
            ? "This chart's details can't be shown: its marks hold more than 2 MB of text."
            : undefined,
        pick: binding,
        pickMap: map
      },
      {binding, readPick: () => channels.map(() => ({kind: 'all'})), onPick, onReady: () => undefined}
    );
    try {
      const drawn = [...root.querySelectorAll('circle')]
        .slice(0, 3)
        .map(mark => mark.getBoundingClientRect());
      const start = {
        clientX: Math.min(...drawn.map(mark => mark.left)) - 2,
        clientY: Math.min(...drawn.map(mark => mark.top)) - 2
      };
      const end = {
        clientX: Math.max(...drawn.map(mark => mark.right)) + 2,
        clientY: Math.max(...drawn.map(mark => mark.bottom)) + 2
      };
      const pointer = {pointerId: 1, pointerType: 'mouse', button: 0, bubbles: true};
      root.dispatchEvent(new PointerEvent('pointerdown', {...pointer, ...start}));
      window.dispatchEvent(new PointerEvent('pointermove', {...pointer, ...end}));
      window.dispatchEvent(new PointerEvent('pointerup', {...pointer, ...end}));

      const picked = onPick.mock.calls[0]?.[0];
      expect(picked?.map(part => part.kind)).toEqual(channels.map(() => 'range'));
      const selected = DOTS.filter(dot =>
        channels.every((channel, index) => {
          const part = picked?.[index];
          const value = channel === 'x' ? dot.high : dot.rain;
          return part?.kind === 'range' && value >= part.range[0] && value <= part.range[1];
        })
      );
      expect(selected).toEqual(DOTS.slice(0, 3));
      root.focus();
      expect(document.activeElement).toBe(root);
      root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      expect(onPick).toHaveBeenLastCalledWith(channels.map(() => ({kind: 'all'})));
    } finally {
      release?.();
    }
    expect(root.hasAttribute('tabindex')).toBe(false);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Adds a display root to the page, which `roots` holds for removal. */
function createRoot(roots: HTMLElement[]): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:0;top:0;width:100px;height:100px';
  document.body.append(root);
  roots.push(root);
  return root;
}
