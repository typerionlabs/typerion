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

const SERIES_MAP = {
  box: {left: 20, top: 20, width: 220, height: 100},
  legend: {
    categories: ['Dry', 'Wet'],
    colors: ['#336699', '#996633'],
    extent: 'box'
  }
} as const satisfies SvgPickMap;

const SERIES_PICK = {
  controlId: 0,
  bindingId: 'weather',
  channels: ['color'],
  axes: [
    {
      kind: 'category',
      channel: 'color',
      title: 'Kind',
      categories: ['Wet', 'Dry'],
      colors: ['#996633', '#336699'],
      isOrdered: false
    }
  ]
} as const;

const SERIES_MARKUP = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240" style="display:block">
  <rect data-series="wet" x="30" y="30" width="60" height="80" fill="#996633"/>
  <rect data-series="dry" x="130" y="30" width="60" height="80" fill="#336699"/>
  <text x="35" y="60">Wet</text>
  <rect data-key="dry" x="30" y="150" width="20" height="30" fill="#336699"/>
  <text data-legend="dry" x="60" y="170">Dry</text>
  <circle data-key="wet" cx="250" cy="165" r="5" fill="#996633"/>
  <text data-legend="wet" x="270" y="170">Wet</text>
</svg>`;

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

  test('a click picks the whole bin rather than a zero-width numeric selection', () => {
    const root = createSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400" style="display:block"></svg>'
    );
    const map: SvgPickMap = {
      box: MAP.box,
      x: {
        kind: 'continuous',
        domain: [0, 10],
        range: [40, 620],
        scale: 'linear',
        bins: {edges: [0, 2, 5, 10], closed: 'start'}
      }
    };
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachSvgPicking(
      root,
      map,
      {
        controlId: 0,
        bindingId: 'bins',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}]
      },
      onPick,
      () => undefined
    );
    try {
      clickSvg(root, [214, 200]);
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [2, 5], open: 'end'}]);
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('a second shared-axis panel reads its own coordinates and mirrors the selection in both panels', () => {
    const root = createSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240" style="display:block"></svg>'
    );
    const map: SvgPickMap = {
      box: {left: 10, top: 10, width: 150, height: 100},
      x: {kind: 'continuous', domain: [0, 10], range: [10, 160], scale: 'linear'},
      panels: [{left: 220, top: 10, width: 150, height: 100}]
    };
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachSvgPicking(
      root,
      map,
      {
        controlId: 0,
        bindingId: 'panels',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}]
      },
      onPick,
      () => undefined
    );
    try {
      dragSvg(root, [250, 50], [280, 50]);
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [2, 4]}]);
      const boxes = [...root.querySelectorAll<HTMLElement>('[data-pick-box]')].map(element => {
        const box = element.getBoundingClientRect();
        return {left: box.left, top: box.top, width: box.width, height: box.height};
      });
      expect(boxes).toEqual([
        {left: 40, top: 10, width: 30, height: 100},
        {left: 250, top: 10, width: 30, height: 100}
      ]);
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('drawn labels, tall keys and filled marks retain category identity and retire on disposal', () => {
    const root = createSvgRoot(SERIES_MARKUP);
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachSvgPicking(root, SERIES_MAP, SERIES_PICK, onPick, () => undefined);
    try {
      clickSvg(root, readSvgCentre(root, '[data-legend="dry"]'));
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['Dry']}]);
      clickSvg(root, readSvgCentre(root, '[data-key="dry"]'));
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'all'}]);
      clickSvg(root, readSvgCentre(root, '[data-series="wet"]'));
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['Wet']}]);
      picking.dispose();
      onPick.mockClear();
      clickSvg(root, readSvgCentre(root, '[data-legend="dry"]'));
      expect(onPick).not.toHaveBeenCalled();
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test.each([
    {
      renderer: 'ggplot2',
      mark: '<circle data-series="dry" cx="160" cy="70" r="8" fill="#336699"/>'
    },
    {
      renderer: 'Matplotlib',
      mark: '<defs><path id="dry-dot" d="M-5,0 L0,-5 L5,0 L0,5 Z"/></defs><use data-series="dry" href="#dry-dot" x="160" y="70" fill="#336699"/>'
    }
  ])('$renderer color picks keep the selected legend and marks at authored strength', ({mark}) => {
    const root = createSvgRoot(
      SERIES_MARKUP.replace(
        '<rect data-series="dry" x="130" y="30" width="60" height="80" fill="#336699"/>',
        mark
      )
    );
    const selected = root.querySelector<SVGElement>('[data-series="dry"]')!;
    selected.style.opacity = '0.6';
    const picking = attachSvgPicking(root, SERIES_MAP, SERIES_PICK, vi.fn(), () => undefined);
    try {
      picking.show([{kind: 'categories', categories: ['Dry']}]);
      expect(getComputedStyle(root.querySelector('[data-legend="dry"]')!).opacity).toBe('1');
      expect(getComputedStyle(root.querySelector('[data-key="dry"]')!).opacity).toBe('1');
      expect(getComputedStyle(selected).opacity).toBe('0.6');
      expect(getComputedStyle(root.querySelector('[data-series="wet"]')!).opacity).toBe('0.35');
      expect(getComputedStyle(root.querySelector('[data-legend="wet"]')!).opacity).toBe('0.35');
      picking.show([{kind: 'all'}]);
      expect(getComputedStyle(selected).opacity).toBe('0.6');
      expect(getComputedStyle(root.querySelector('[data-series="wet"]')!).opacity).toBe('1');
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('text-only legends select their labels without guessing a filled mark category', () => {
    const root = createSvgRoot(SERIES_MARKUP);
    const map = {...SERIES_MAP, legend: {...SERIES_MAP.legend, colors: []}};
    const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
    const picking = attachSvgPicking(root, map, SERIES_PICK, onPick, () => undefined);
    try {
      clickSvg(root, readSvgCentre(root, '[data-legend="dry"]'));
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['Dry']}]);
      onPick.mockClear();
      clickSvg(root, readSvgCentre(root, '[data-series="wet"]'));
      expect(onPick).not.toHaveBeenCalled();
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test.each([
    {extent: 'box', from: [235, 110], to: [260, 180], expected: [{kind: 'all'}]},
    {
      extent: 'across',
      from: [40, 115],
      to: [60, 118],
      expected: [{kind: 'categories', categories: ['Wet']}]
    }
  ] as const)(
    '$extent series dragging excludes legend keys and uses the drawn marks',
    ({extent, from, to, expected}) => {
      const root = createSvgRoot(SERIES_MARKUP);
      const map = {...SERIES_MAP, legend: {...SERIES_MAP.legend, extent}};
      const onPick = vi.fn<(pick: readonly ChartPickPart[]) => void>();
      const picking = attachSvgPicking(root, map, SERIES_PICK, onPick, () => undefined);
      try {
        picking.show([{kind: 'categories', categories: ['Dry']}]);
        dragSvg(root, from, to);
        expect(onPick).toHaveBeenLastCalledWith(expected);
      } finally {
        picking.dispose();
        root.remove();
      }
    }
  );
});

/*
 * Helpers.
 */

/** @sideEffect Appends an authored SVG fixture to the document. */
function createSvgRoot(markup: string): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:0;top:0;width:max-content';
  root.innerHTML = markup;
  document.body.append(root);
  return root;
}

/** @sideEffect Reads a fixture target's actual painted geometry. */
function readSvgCentre(root: HTMLElement, selector: string): readonly [number, number] {
  const target = root.querySelector(selector);
  if (target === null) {
    throw new Error(`The SVG fixture has no ${selector}.`);
  }
  const box = target.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

/** @sideEffect Dispatches a pointer drag through the chart's real gesture listeners. */
function dragSvg(root: HTMLElement, from: readonly [number, number], to: readonly [number, number]): void {
  const start = {pointerId: 1, pointerType: 'mouse', button: 0, clientX: from[0], clientY: from[1]};
  const end = {...start, clientX: to[0], clientY: to[1]};
  root.dispatchEvent(new PointerEvent('pointerdown', {...start, bubbles: true}));
  window.dispatchEvent(new PointerEvent('pointermove', end));
  window.dispatchEvent(new PointerEvent('pointerup', end));
}

/** @sideEffect Dispatches a pointer click through the chart and drawn-legend listeners. */
function clickSvg(root: HTMLElement, at: readonly [number, number]): void {
  const event = {pointerId: 1, pointerType: 'mouse', button: 0, clientX: at[0], clientY: at[1]};
  root.dispatchEvent(new PointerEvent('pointerdown', {...event, bubbles: true}));
  window.dispatchEvent(new PointerEvent('pointerup', event));
  root.dispatchEvent(new MouseEvent('click', {...event, bubbles: true}));
}
