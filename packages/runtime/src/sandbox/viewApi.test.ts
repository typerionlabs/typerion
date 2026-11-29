import {describe, expect, onTestFinished, test, vi} from 'vite-plus/test';

import {effect, signal} from '#/sandbox/signals.ts';
import {computeBackingSize, createViewApi} from '#/sandbox/viewApi.ts';
import type {ViewBinding} from '#/sandbox/viewApi.ts';
import {MAX_LEGEND_ENTRIES} from '#/schemas/messages.ts';
import type {LegendEntry} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const DRAWING = {width: 640, height: 520};

const SHELL_CANVAS = {width: 100, height: 50};

const SCOPE = {effect, addDisposer: () => undefined};

const NO_PAGE_TEXT = {onLegend: () => undefined, onCaption: () => undefined, onReadout: () => undefined};

/**
 * A minimal frame: the legend reads nothing from it and the size watcher needs only a box and an observer.
 */
const BINDING = {
  element: {getBoundingClientRect: () => ({width: 0, height: 0})},
  window: {
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    }
  }
} as unknown as ViewBinding;

/*
 * Tests.
 */

describe('computeBackingSize', () => {
  test('matches device density through three pixels per CSS pixel', () => {
    expect(computeBackingSize(DRAWING, {cssWidth: 320, pixelRatio: 1})).toEqual({width: 320, height: 260});
    expect(computeBackingSize(DRAWING, {cssWidth: 320, pixelRatio: 2})).toEqual({width: 640, height: 520});
    expect(computeBackingSize(DRAWING, {cssWidth: 320, pixelRatio: 3})).toEqual({width: 960, height: 780});
    expect(computeBackingSize(DRAWING, {cssWidth: 320, pixelRatio: 4})).toEqual({width: 960, height: 780});
  });

  test('bounds the pixel area of a large drawing', () => {
    const backing = computeBackingSize({width: 2000, height: 1000}, {cssWidth: 2000, pixelRatio: 3});
    expect(backing.width).toBeCloseTo(2828, 0);
    expect(backing.height).toBeCloseTo(1414, 0);
  });

  test('keeps the drawing its own size before layout gives the canvas a width', () => {
    expect(computeBackingSize(DRAWING, {cssWidth: 0, pixelRatio: 2})).toEqual(DRAWING);
  });
});

describe('createViewApi', () => {
  test('says a cell without a view can neither draw nor show a legend, readout or caption', () => {
    const api = createViewApi(undefined, SCOPE, NO_PAGE_TEXT);

    expect(() => api.canvas(() => undefined)).toThrow(/HTML view/);
    expect(() => api.legend([])).toThrow(/HTML view/);
    expect(() => api.caption('A star')).toThrow(/HTML view/);
    expect(() => api.readout('Bright')).toThrow(/HTML view/);
    expect(() => api.size.get()).toThrow(/HTML view/);
  });

  test('names the HTML change when canvas receives a different element', () => {
    const binding = {...BINDING, element: document.createElement('div'), window};
    const api = createViewApi(binding, SCOPE, NO_PAGE_TEXT);

    expect(() => api.canvas(() => undefined)).toThrow(
      'The HTML view is <div>, but canvas() needs a <canvas>. In the HTML tab, use <canvas data-view width="…" height="…">.'
    );
  });

  test('hands the legend to the host once for each change', () => {
    const onLegend = vi.fn();
    const api = createViewApi(BINDING, SCOPE, {...NO_PAGE_TEXT, onLegend});

    api.legend([{ink: 'blue', label: 'the water'}]);
    api.legend([{ink: 'blue', label: 'the water'}]);

    expect(onLegend.mock.calls).toEqual([[[{ink: 'blue', label: 'the water'}]]]);
  });

  test('hands a readout to the host as its words change, and only the last call’s', async () => {
    const onReadout = vi.fn();
    const api = createViewApi(BINDING, SCOPE, {...NO_PAGE_TEXT, onReadout});
    const first = signal('Sirius');
    const said = signal('Rigel');

    api.readout(first);
    api.readout(said);
    said.set('Rigel');
    first.set('Vega');
    said.set('Rigel, then Deneb');
    await Promise.resolve();

    expect(onReadout.mock.calls).toEqual([['Sirius'], ['Rigel'], ['Rigel, then Deneb']]);
  });

  test('hands a caption to the host once for each change of its words', () => {
    const onCaption = vi.fn();
    const api = createViewApi(BINDING, SCOPE, {...NO_PAGE_TEXT, onCaption});

    api.caption('A black body');
    api.caption('A black body');

    expect(onCaption.mock.calls).toEqual([['A black body']]);
  });

  test('refuses a legend the host would drop, in the author’s words', () => {
    const api = createViewApi(BINDING, SCOPE, NO_PAGE_TEXT);
    const crowded = Array.from({length: MAX_LEGEND_ENTRIES + 1}, (): LegendEntry => ({
      ink: 'red',
      label: 'x'
    }));

    expect(() => api.legend([{ink: 'teal' as 'blue', label: 'x'}])).toThrow('"teal" isn\'t an ink');
    expect(() => api.legend([{ink: 'red', label: 'x'.repeat(1001)}])).toThrow('at most 1000 characters');
    expect(() => api.legend(crowded)).toThrow(`at most ${MAX_LEGEND_ENTRIES} entries`);
  });

  test('refuses an entry that isn’t an object, or a label that isn’t text, in the author’s words', () => {
    const api = createViewApi(BINDING, SCOPE, NO_PAGE_TEXT);
    const legend = api.legend as (entries: unknown) => void;

    expect(() => legend([undefined])).toThrow("A legend's entry 0 is an object with an ink and a label");
    expect(() => legend([{ink: 'red'}])).toThrow("A legend's entry 0 needs a label as text");
    expect(() => legend([{ink: 'red', label: 3}])).toThrow("A legend's entry 0 needs a label as text");
  });

  test('sizes a mounted canvas at scale two and gives self-sized renderers the same density', () => {
    const density = vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
    onTestFinished(() => density.mockRestore());
    const element = mountCanvas();
    const api = createViewApi({window, document, element, theme: signal('light')}, SCOPE, NO_PAGE_TEXT);
    const canvas = api.canvas(() => undefined);
    const box = element.getBoundingClientRect();

    expect(element.width).toBe(Math.round(box.width * 2));
    expect(element.height).toBe(Math.round(box.height * 2));
    expect(api.size.get().pixelRatio).toBe(2);
    expect([canvas.width, canvas.height]).toEqual([100, 50]);
  });

  test('keeps the drawing in the shell’s units when a run draws again on the resized canvas', () => {
    const element = mountCanvas();
    const api = createViewApi({window, document, element, theme: signal('light')}, SCOPE, NO_PAGE_TEXT);
    const scenes: (readonly [number, number])[] = [];

    const first = api.canvas(scene => scenes.push([scene.width, scene.height]));
    const second = api.canvas(scene => scenes.push([scene.width, scene.height]));

    expect(element.width).toBeGreaterThan(SHELL_CANVAS.width);
    expect([first.width, first.height, second.width, second.height]).toEqual([100, 50, 100, 50]);
    expect(scenes).toEqual([
      [100, 50],
      [100, 50]
    ]);
    expect(second.locate({clientX: element.getBoundingClientRect().right, clientY: 0}).x).toBeCloseTo(100);
  });
});

/*
 * Helpers.
 */

/**
 * A shell's canvas, shown four times as wide as its drawing, so its backing store grows past it.
 * @sideEffect Adds the canvas to the page until the test's teardown.
 */
function mountCanvas(): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = SHELL_CANVAS.width;
  element.height = SHELL_CANVAS.height;
  element.style.cssText = `display: block; width: ${SHELL_CANVAS.width * 4}px`;
  document.body.append(element);
  onTestFinished(() => element.remove());
  return element;
}
