import {afterEach, describe, expect, inject, test, vi} from 'vite-plus/test';
import {userEvent} from 'vitest/browser';

import {
  listenForChartPick,
  listenForChartZoom,
  listenForDisplayFailure,
  resetChartZoom,
  showChartPick,
  showDisplay
} from '#/displayFrames.ts';
import {listenForFrameHeight} from '#/frameHeight.ts';
import {computeFrameUrl, FRAME_SANDBOX} from '#/frames.ts';
import {disposers, runAndWait, runFixture, SANDBOX_ORIGIN, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import type {DisplayFailure, FigureValue} from '#/schemas/displays.ts';
import type {FrameTheme} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/**
 * Vega loads from jsDelivr, live, the first time a frame draws a chart, so these tests need the network
 * and fail offline.
 */
const CHART_TEST_TIMEOUT_MS = 20_000;

const NEEDS_JSDELIVR = '(loads Vega live from jsDelivr)';

/** A host apart from the sandbox, which lists the requests it got. */
const BEACON_ORIGIN = inject('beaconOrigin');

/** Long enough for a figure's styles, pictures and data to have been fetched, were they allowed. */
const FETCH_SETTLE_MS = 500;

const VEGA_LITE_SCHEMA = 'https://vega.github.io/schema/vega-lite/v6.json';

/** Markup that would run code in the frame, were it shown as written. */
const SCRIPTED_SVG = `<svg viewBox="0 0 10 10" onload="window.sneaked = 'onload'">
<script>window.sneaked = 'script'</script>
<a href=" JavaScript:window.sneaked = 'link'"><circle cx="5" cy="5" r="4" data-ink="blue" /></a>
<set attributeName="href" to="javascript:window.sneaked = 'set'" />
<foreignObject><iframe src="https://example.com"></iframe></foreignObject>
</svg>`;

const frameCount = {next: 0};

/** The blue ink on a light page, as a browser computes it. */
const BLUE_INK_LIGHT = 'rgb(41, 99, 202)';

const ZOOM_WHEEL_DELTA = -120;
const META_WHEEL_DELTA = -600;
const PAN_DISTANCE = 40;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('a cell’s figure', () => {
  test('travels with its result, one face per cell, and a chart with no $schema fails in words', async () => {
    const results = await runFixture(startRuntime(), 'figures');

    expect(Object.fromEntries(results.map(result => [result.name, result]))).toMatchObject({
      rain: {type: 'cell-finished', display: {kind: 'vega-lite'}},
      sketch: {
        type: 'cell-finished',
        display: {
          kind: 'svg',
          markup: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" data-ink="blue" /></svg>'
        }
      },
      twice: {
        type: 'cell-failed',
        error: expect.stringMatching(
          /^Error: This cell already shows an SVG\. Put the chart in its own cell\./
        )
      },
      unschemed: {
        type: 'cell-failed',
        error: expect.stringMatching(/^TypeError: chart takes a Vega-Lite spec, with its \$schema\./)
      }
    });
  });

  test("past its kind's cap fails its cell, naming the size, and a forged one never reaches the host", async () => {
    const runtime = startRuntime();
    const results = await runFixture(runtime, 'huge-figure');

    const huge = results.find(result => result.name === 'huge');
    expect(huge?.type === 'cell-failed' && huge.error).toMatch(
      /^Error: This figure is 8\.6 MB, past the 8 MB an SVG figure can be\./
    );
    expect(
      runtime.messages.filter(message => message.type === 'cell-finished' && message.name === 'forged')
    ).toEqual([expect.objectContaining({exports: [{name: 'posted', preview: 'true'}]})]);
  });
});

describe('a display frame', () => {
  test(
    `routes keyboard picks only to the current binding when an unchanged figure is replaced ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const first: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
        kind: 'chartPick',
        id: 0,
        label: 'One row',
        bindingId: 'first',
        axes: [{kind: 'point', channel: 'point', title: 'One row'}],
        value: [{kind: 'all'}],
        rowCount: 2
      };
      const picks = vi.fn();
      const active = {control: first};
      const stop = listenForChartPick(frame, SANDBOX_ORIGIN, () => active.control, picks);
      const specJson = JSON.stringify({
        $schema: VEGA_LITE_SCHEMA,
        data: {
          values: [
            {x: 1, y: 2},
            {x: 2, y: 4}
          ]
        },
        mark: 'point',
        encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}}
      });
      const figure = (bindingId: string): FigureValue => ({
        kind: 'vega-lite',
        specJson,
        pick: {bindingId, controlId: 0, channels: ['point'], axes: first.axes}
      });
      const pickFirst = () =>
        readFrame(
          runtime,
          frame,
          `{
            const root = doc.querySelector('[data-hover-focus]');
            root.focus();
            for (const key of ['Home', 'Enter']) {
              root.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
            }
            return true;
          }`
        );
      await showAndWait(frame, figure('first'), 'light');
      showChartPick(frame, SANDBOX_ORIGIN, 'first', [{kind: 'all'}]);
      await pickFirst();
      await vi.waitFor(() =>
        expect(picks).toHaveBeenCalledWith([{kind: 'point', point: {series: 0, index: 0}}])
      );
      active.control = {...first, bindingId: 'current'};
      await showAndWait(frame, figure('current'), 'light');
      showChartPick(frame, SANDBOX_ORIGIN, 'current', [{kind: 'all'}]);
      await pickFirst();
      await vi.waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
      stop();
    },
    CHART_TEST_TIMEOUT_MS
  );

  test(
    `keeps binding membership when the caller changes its category array ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const categories = ['alpha', 'beta'];
      const control: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
        kind: 'chartPick',
        id: 0,
        label: 'Category',
        bindingId: 'categories',
        axes: [{kind: 'category', channel: 'x', title: 'Category', categories, isOrdered: false}],
        value: [{kind: 'all'}]
      };
      const picks = vi.fn();
      const stop = listenForChartPick(frame, SANDBOX_ORIGIN, () => control, picks);
      const specJson = JSON.stringify({
        $schema: VEGA_LITE_SCHEMA,
        data: {
          values: [
            {x: 'alpha', y: 2},
            {x: 'beta', y: 4}
          ]
        },
        mark: 'point',
        encoding: {x: {field: 'x', type: 'nominal'}, y: {field: 'y', type: 'quantitative'}}
      });
      await showAndWait(
        frame,
        {
          kind: 'vega-lite',
          specJson,
          pick: {bindingId: control.bindingId, controlId: control.id, channels: ['x'], axes: control.axes}
        },
        'light'
      );
      categories.splice(0, categories.length);
      showChartPick(frame, SANDBOX_ORIGIN, control.bindingId, [{kind: 'all'}]);
      await readFrame(
        runtime,
        frame,
        `{
        const root = doc.querySelector('[data-hover-focus]');
        root.focus();
        for (const key of ['Home', 'Enter']) {
          root.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
        }
        return true;
      }`
      );
      await vi.waitFor(() =>
        expect(picks).toHaveBeenCalledWith([{kind: 'categories', categories: ['alpha']}])
      );
      stop();
    },
    CHART_TEST_TIMEOUT_MS
  );

  test('shows an SVG that runs nothing, in its inks, named for a screen reader', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');

    await showAndWait(frame, {kind: 'svg', markup: SCRIPTED_SVG}, 'light');
    const seen = await readFrame(
      runtime,
      frame,
      `{
        const svg = doc.querySelector('[data-display] svg');
        return {
          sneaked: doc.defaultView.sneaked ?? 'nothing',
          blocked: doc.querySelectorAll('[data-display] :is(script, iframe, set)').length,
          handler: svg.getAttribute('onload'),
          link: doc.querySelector('a').getAttribute('href'),
          circles: doc.querySelectorAll('circle').length,
          fill: doc.defaultView.getComputedStyle(doc.querySelector('circle')).fill,
          name: svg.getAttribute('aria-label')
        };
      }`
    );

    expect(seen).toEqual({
      sneaked: 'nothing',
      blocked: 0,
      handler: null,
      link: null,
      circles: 1,
      fill: BLUE_INK_LIGHT,
      name: 'Chart'
    });
  });

  test(
    `draws a Vega-Lite chart in the chart font, whose marks the keyboard reads one by one ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const [rain] = await runFixture(runtime, 'figures');
      const display = rain?.type === 'cell-finished' ? rain.display : undefined;
      if (display?.kind !== 'vega-lite') {
        throw new Error('The chart cell showed no chart.');
      }
      const frame = await addDisplayFrame('dark');

      await showAndWait(frame, display, 'dark');
      const seen = await readFrame(
        runtime,
        frame,
        `{
          const root = doc.querySelector('[data-display]');
          const press = () => root.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
          press();
          press();
          return {
            bars: doc.querySelectorAll('.mark-rect.role-mark path').length,
            font: doc.querySelector('.role-axis-label text').getAttribute('font-family'),
            name: root.getAttribute('aria-label'),
            hover: doc.querySelector('[data-hover-tip]').textContent
          };
        }`
      );

      expect(seen).toEqual({
        bars: 3,
        font: expect.stringMatching(/^'Typerion Sans'/),
        name: 'Chart of Rain by Day',
        hover: 'Day: Tue\nRain: 1.25'
      });
    },
    CHART_TEST_TIMEOUT_MS
  );

  test('shows an SVG whose styles and pictures reach no other host', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const markup = `<svg viewBox="0 0 10 10"><style>@import url("${BEACON_ORIGIN}/svg.css");</style>
<image href="${BEACON_ORIGIN}/svg.png" width="5" height="5" /><filter id="f"><feImage href="${BEACON_ORIGIN}/fe.png" /></filter>
<rect width="5" height="5" filter="url(#f)" style="fill: url(${BEACON_ORIGIN}/fill.png)" /></svg>`;

    await showAndWait(frame, {kind: 'svg', markup}, 'light');
    await new Promise(resolve => setTimeout(resolve, FETCH_SETTLE_MS));
    const drawn = await readFrame(runtime, frame, `doc.querySelectorAll('[data-display] rect').length`);

    expect(drawn).toBe(1);
    expect(await readBeaconHits()).toEqual([]);
  });

  test(
    `draws a Vega-Lite chart by its own options, whatever the spec asks, and loads no data from other hosts ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const spec = {
        $schema: VEGA_LITE_SCHEMA,
        usermeta: {embedOptions: {renderer: 'canvas', actions: true}},
        layer: [
          {data: {url: `${BEACON_ORIGIN}/rows.json`}, mark: 'point'},
          {
            data: {values: [{n: 1}, {n: 2}]},
            transform: [{calculate: 'datum.n * 2', as: 'doubled'}],
            mark: 'point',
            encoding: {x: {field: 'doubled', type: 'quantitative'}}
          }
        ]
      };

      await showAndWait(frame, {kind: 'vega-lite', specJson: JSON.stringify(spec)}, 'light');
      await new Promise(resolve => setTimeout(resolve, FETCH_SETTLE_MS));
      const seen = await readFrame(
        runtime,
        frame,
        `({
          svgs: doc.querySelectorAll('[data-display] svg.marks').length,
          canvases: doc.querySelectorAll('[data-display] canvas').length,
          actions: doc.querySelectorAll('.vega-actions').length,
          points: doc.querySelectorAll('.mark-symbol path').length
        })`
      );

      expect(seen).toEqual({svgs: 1, canvases: 0, actions: 0, points: 2});
      expect(await readBeaconHits()).toEqual([]);
    },
    CHART_TEST_TIMEOUT_MS
  );

  test('says a figure it can’t draw drew nothing', async () => {
    const frame = await addDisplayFrame('light');
    const failures: DisplayFailure[] = [];
    disposers.push(listenForDisplayFailure(frame, SANDBOX_ORIGIN, failure => failures.push(failure)));

    showDisplay(frame, SANDBOX_ORIGIN, {kind: 'vega-lite', specJson: '[1, 2]'}, 'light');

    await vi.waitFor(() => expect(failures).toEqual(['draw']));
  });

  test.each(['params', 'selection'] as const)(
    `a scale-bound chart zooms with a modifier, leaves plain wheel to the page and resets using %s ${NEEDS_JSDELIVR}`,
    async bindingSyntax => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const zoomStates: boolean[] = [];
      disposers.push(listenForChartZoom(frame, SANDBOX_ORIGIN, isZoomed => zoomStates.push(isZoomed)));
      await showAndWait(
        frame,
        {
          kind: 'vega-lite',
          specJson: JSON.stringify({
            $schema: VEGA_LITE_SCHEMA,
            data: {
              values: [
                {time: 0, value: 0},
                {time: 100, value: 100}
              ]
            },
            ...(bindingSyntax === 'params'
              ? {params: [{name: 'reader', select: {type: 'interval', encodings: ['x']}, bind: 'scales'}]}
              : {selection: {reader: {type: 'interval', encodings: ['x'], bind: 'scales'}}}),
            mark: 'point',
            encoding: {
              x: {field: 'time', type: 'quantitative', scale: {domain: [0, 100], nice: false}},
              y: {field: 'value', type: 'quantitative'}
            }
          })
        },
        'light'
      );
      const readTicks = () =>
        readFrame(
          runtime,
          frame,
          `[...doc.querySelectorAll('.role-axis-label text')].map(node => node.textContent).sort()`
        );
      const readPlot = (body: string) =>
        readFrame(
          runtime,
          frame,
          `{
            const plot = doc.querySelector('[data-display] svg .mark-group.role-frame > g > path.background');
            if (plot === null || plot.__data__?.mark?.marktype !== 'group') {
              throw new Error('The Vega plot background has no bound scenegraph group.');
            }
            const box = plot.getBoundingClientRect();
            ${body}
          }`
        );
      await readPlot(`return plot.dispatchEvent(new doc.defaultView.PointerEvent('pointermove', {
        bubbles: true, pointerType: 'mouse', isPrimary: true,
        clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
      }));`);
      const original = await readTicks();
      const modifierPrevented = await readPlot(`{
        const event = new doc.defaultView.WheelEvent('wheel', {
          bubbles: true, cancelable: true, ctrlKey: true, deltaY: ${ZOOM_WHEEL_DELTA},
          clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
        });
        plot.dispatchEvent(event);
        return event.defaultPrevented;
      }`);
      expect(modifierPrevented).toBe(true);
      await vi.waitFor(async () => expect(await readTicks()).not.toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(true));
      const zoomed = await readTicks();
      const prevented = await readPlot(`{
        const event = new doc.defaultView.WheelEvent('wheel', {
          bubbles: true, cancelable: true, deltaY: ${ZOOM_WHEEL_DELTA},
          clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
        });
        plot.dispatchEvent(event);
        return event.defaultPrevented;
      }`);
      expect(prevented).toBe(false);
      expect(await readTicks()).toEqual(zoomed);
      const metaPrevented = await readPlot(`{
        const event = new doc.defaultView.WheelEvent('wheel', {
          bubbles: true, cancelable: true, metaKey: true, deltaY: ${META_WHEEL_DELTA},
          clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
        });
        plot.dispatchEvent(event);
        return event.defaultPrevented;
      }`);
      expect(metaPrevented).toBe(true);
      await vi.waitFor(async () => expect(await readTicks()).not.toEqual(zoomed));
      // WebKit lets a frame from another origin take focus only after a real gesture in it.
      await userEvent.click(frame, {position: {x: 1, y: 1}});
      expect(
        await readFrame(runtime, frame, `(doc.activeElement.blur(), doc.activeElement === doc.body)`)
      ).toBe(true);
      resetChartZoom(frame, SANDBOX_ORIGIN);
      await vi.waitFor(async () => expect(await readTicks()).toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(false));
      await vi.waitFor(async () => {
        const hasChartFocus = await readFrame(
          runtime,
          frame,
          `doc.activeElement === doc.querySelector('[data-display]')`
        );
        expect(hasChartFocus).toBe(true);
      });
      const press = (key: string) =>
        readPlot(`{
          const event = new doc.defaultView.KeyboardEvent('keydown', {key: ${JSON.stringify(key)}, bubbles: true, cancelable: true});
          doc.querySelector('[data-display]').dispatchEvent(event);
          return event.defaultPrevented;
        }`);
      expect(await press('+')).toBe(true);
      await vi.waitFor(async () => expect(await readTicks()).not.toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(true));
      expect(await press('0')).toBe(true);
      await vi.waitFor(async () => expect(await readTicks()).toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(false));
    },
    CHART_TEST_TIMEOUT_MS
  );

  test(
    `a native chart finalizes before its replacement draws ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const failures: DisplayFailure[] = [];
      disposers.push(listenForDisplayFailure(frame, SANDBOX_ORIGIN, failure => failures.push(failure)));
      await showAndWait(
        frame,
        {
          kind: 'vega-lite',
          specJson: JSON.stringify({
            $schema: VEGA_LITE_SCHEMA,
            data: {
              values: [
                {time: 0, value: 0},
                {time: 100, value: 100}
              ]
            },
            mark: 'point',
            encoding: {
              x: {field: 'time', type: 'quantitative'},
              y: {field: 'value', type: 'quantitative'}
            }
          })
        },
        'light'
      );
      showDisplay(
        frame,
        SANDBOX_ORIGIN,
        {
          kind: 'svg',
          markup: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" data-ink="blue" /></svg>'
        },
        'light'
      );
      await vi.waitFor(async () => {
        const hasReplacement = await readFrame(
          runtime,
          frame,
          `Boolean(doc.querySelector('[data-display] svg circle[data-ink="blue"]'))`
        );
        expect({failures, hasReplacement}).toEqual({failures: [], hasReplacement: true});
      });
    },
    CHART_TEST_TIMEOUT_MS
  );

  test(`a Plotly drawing updates its accessible name when only alt changes ${NEEDS_JSDELIVR}`, async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const figure: FigureValue = {
      kind: 'plotly',
      plotlyVersion: '4.1.1',
      figureJson: '{"data":[{"type":"pie","labels":["A"],"values":[1]}],"layout":{"height":300}}',
      alt: 'Before'
    };
    const name = `doc.querySelector('[data-plotly-figure] [role="graphics-document"]').getAttribute('aria-label')`;
    await showAndWait(frame, figure, 'light');
    expect(await readFrame(runtime, frame, name)).toBe('Before');
    await showAndWait(frame, {...figure, alt: 'After'}, 'light');
    expect(await readFrame(runtime, frame, name)).toBe('After');
  }, 120_000);

  test('replaces SVG details and retires old hover when only its metadata changes', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="5"/></svg>';
    const readDetails = async (): Promise<unknown> =>
      readFrame(
        runtime,
        frame,
        `{
          const root = doc.querySelector('[data-display]');
          root.focus();
          root.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key: 'Home', bubbles: true}));
          return doc.querySelector('[data-hover-said]')?.textContent;
        }`
      );
    await showAndWait(frame, {kind: 'svg', markup, marks: [{x: 50, y: 50, lines: ['Old']}]}, 'light');
    expect(await readDetails()).toBe('Old. 1 of 1.');
    await showAndWait(frame, {kind: 'svg', markup, marks: [{x: 50, y: 50, lines: ['Current']}]}, 'light');
    expect(await readDetails()).toBe('Current. 1 of 1.');
    await showAndWait(frame, {kind: 'svg', markup, marksError: 'Details unavailable.'}, 'light');
    expect(
      await readFrame(
        runtime,
        frame,
        `({
          error: doc.querySelector('[data-marks-error]')?.textContent,
          active: doc.querySelector('[data-display]').getAttribute('aria-activedescendant'),
          oldDetails: doc.querySelector('[data-hover-said]')?.textContent ?? ''
        })`
      )
    ).toEqual({error: 'Details unavailable.', active: null, oldDetails: ''});
  });

  test('uses fresh axis geometry when an SVG redraw changes only its pick map', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    let control: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
      kind: 'chartPick',
      id: 0,
      label: 'Values',
      bindingId: 'same-svg-map',
      axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}],
      value: [{kind: 'all'}]
    };
    const onPick = vi.fn();
    const stop = listenForChartPick(frame, SANDBOX_ORIGIN, () => control, onPick);
    const figure = {
      kind: 'svg',
      markup: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"></svg>',
      pick: {bindingId: control.bindingId, controlId: 0, channels: ['x'], axes: control.axes},
      pickMap: {
        box: {left: 0, top: 0, width: 200, height: 100},
        x: {kind: 'continuous', domain: [0, 10], range: [0, 200], scale: 'linear'}
      }
    } as const;
    const drag = (): Promise<unknown> =>
      readFrame(
        runtime,
        frame,
        `{
          const root = doc.querySelector('[data-display]');
          const svg = root.querySelector('svg');
          if (svg === null) {
            throw new Error('The current SVG drawing is missing.');
          }
          const box = svg.getBoundingClientRect();
          const start = {
            pointerId: 1, pointerType: 'mouse', button: 0,
            clientX: box.left + box.width / 5, clientY: box.top + box.height / 2
          };
          const end = {...start, clientX: box.left + box.width * 2 / 5};
          root.dispatchEvent(new doc.defaultView.PointerEvent('pointerdown', {...start, bubbles: true}));
          doc.defaultView.dispatchEvent(new doc.defaultView.PointerEvent('pointermove', end));
          doc.defaultView.dispatchEvent(new doc.defaultView.PointerEvent('pointerup', end));
          return Array.from(root.querySelectorAll('[data-pick-box]'), element => element.getBoundingClientRect().width);
        }`
      );
    try {
      await showAndWait(frame, figure, 'light');
      expect(await drag()).toEqual([40]);
      await vi.waitFor(() => expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [2, 4]}]));
      control = {
        ...control,
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 20]}]
      };
      const next: FigureValue = {
        ...figure,
        pick: {...figure.pick, axes: control.axes},
        pickMap: {
          ...figure.pickMap,
          x: {kind: 'continuous', domain: [0, 20], range: [0, 200], scale: 'linear'}
        }
      };
      onPick.mockClear();
      await showAndWait(frame, next, 'light');
      expect(await drag()).toEqual([40]);
      await vi.waitFor(() => expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [4, 8]}]));
    } finally {
      stop();
    }
  });

  test('a retired SVG gesture cannot select or hover after a replacement', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const first: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
      kind: 'chartPick',
      id: 0,
      label: 'Points',
      bindingId: 'first-svg',
      axes: [{kind: 'points', channel: 'points', title: 'Points'}],
      value: [{kind: 'all'}],
      rowCount: 1
    };
    const current = {...first, bindingId: 'current-svg'};
    const firstPicks = vi.fn();
    const currentPicks = vi.fn();
    const stopFirst = listenForChartPick(frame, SANDBOX_ORIGIN, () => first, firstPicks);
    const stopCurrent = listenForChartPick(frame, SANDBOX_ORIGIN, () => current, currentPicks);
    const figure = (bindingId: string, label: string): FigureValue => ({
      kind: 'svg',
      markup:
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="5"/></svg>',
      marks: [{x: 50, y: 50, lines: [`chart: ${label}`]}],
      pick: {bindingId, controlId: 0, channels: ['points'], axes: first.axes}
    });
    try {
      await showAndWait(frame, figure(first.bindingId, 'Old'), 'light');
      showChartPick(frame, SANDBOX_ORIGIN, first.bindingId, [{kind: 'all'}]);
      await readFrame(
        runtime,
        frame,
        `{
          const win = doc.defaultView;
          const circle = doc.querySelector('[data-display] circle');
          const box = circle.getBoundingClientRect();
          win.svgGesture = {
            tip: doc.querySelector('[data-hover-tip]'),
            x: box.left + box.width / 2,
            y: box.top + box.height / 2
          };
          return circle.dispatchEvent(new win.PointerEvent('pointerdown', {
            bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1,
            clientX: win.svgGesture.x, clientY: win.svgGesture.y
          }));
        }`
      );
      await showAndWait(frame, figure(current.bindingId, 'Current'), 'light');
      showChartPick(frame, SANDBOX_ORIGIN, current.bindingId, [{kind: 'all'}]);
      const retired = await readFrame(
        runtime,
        frame,
        `{
          const win = doc.defaultView;
          const {x, y, tip} = win.svgGesture;
          const circle = doc.querySelector('[data-display] circle');
          circle.dispatchEvent(new win.PointerEvent('pointermove', {
            bubbles: true, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y
          }));
          win.dispatchEvent(new win.PointerEvent('pointerup', {
            pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y
          }));
          const currentTip = doc.querySelector('[data-hover-tip]');
          const currentText = currentTip.hidden ? undefined : currentTip.textContent;
          return {
            oldTipHidden: tip.hidden,
            currentTip: currentText,
            selected: doc.querySelectorAll('[data-mark-picked], [data-point-ring]:not([hidden])').length
          };
        }`
      );
      expect(retired).toEqual({oldTipHidden: true, currentTip: 'Chart: Current', selected: 0});
      await readFrame(
        runtime,
        frame,
        `{
          const win = doc.defaultView;
          const {x, y} = win.svgGesture;
          const circle = doc.querySelector('[data-display] circle');
          circle.dispatchEvent(new win.PointerEvent('pointerdown', {
            bubbles: true, pointerId: 2, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y
          }));
          return win.dispatchEvent(new win.PointerEvent('pointerup', {
            pointerId: 2, pointerType: 'mouse', button: 0, clientX: x, clientY: y
          }));
        }`
      );
      await vi.waitFor(() =>
        expect(currentPicks).toHaveBeenCalledWith([{kind: 'points', points: [{series: 0, index: 0}]}])
      );
      expect(firstPicks).not.toHaveBeenCalled();
      expect(currentPicks).toHaveBeenCalledTimes(1);
    } finally {
      stopFirst();
      stopCurrent();
    }
  });

  test(
    `a retired embed cannot orphan the current chart's native listeners ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const chart = (description: string): FigureValue => ({
        kind: 'vega-lite',
        specJson: JSON.stringify({
          $schema: VEGA_LITE_SCHEMA,
          description,
          data: {
            values: [
              {time: 0, value: 0},
              {time: 100, value: 100}
            ]
          },
          params: [{name: 'reader', select: {type: 'interval', encodings: ['x']}, bind: 'scales'}],
          mark: 'point',
          encoding: {
            x: {field: 'time', type: 'quantitative', scale: {domain: [0, 100], nice: false}},
            y: {field: 'value', type: 'quantitative'}
          }
        })
      });
      await readFrame(
        runtime,
        frame,
        `{
          const win = doc.defaultView;
          const state = win.rendererLifetime = {isFirst: true};
          let implementation = win.vegaEmbed;
          const invoke = async (...args) => {
            const isFirst = state.isFirst;
            state.isFirst = false;
            const result = await implementation(...args);
            if (isFirst) {
              const finalize = result.finalize;
              result.finalize = () => {
                finalize();
                state.firstFinished = true;
              };
              state.firstReady = true;
              await new Promise(resolve => { state.releaseFirst = resolve; });
            } else {
              const axis = result.vgSpec.axes.find(axis => axis.orient === 'bottom');
              if (!axis) {
                throw new Error('The real chart has no compiled x axis.');
              }
              state.current = result;
              state.scaleName = axis.scale;
            }
            return result;
          };
          Object.defineProperty(win, 'vegaEmbed', {
            configurable: true,
            get: () => implementation === undefined ? undefined : invoke,
            set: value => { implementation = value; }
          });
          return true;
        }`
      );
      const readDomain = () =>
        readFrame(
          runtime,
          frame,
          `doc.defaultView.rendererLifetime.current.view.scale(doc.defaultView.rendererLifetime.scaleName).domain()`
        );
      const armPan = async (): Promise<void> => {
        await readFrame(
          runtime,
          frame,
          `{
          const plot = doc.querySelector('[data-display] svg .mark-group.role-frame > g > path.background');
          if (plot === null || plot.__data__?.mark?.marktype !== 'group') {
            throw new Error('The current chart has no bound plot background.');
          }
          const box = plot.getBoundingClientRect();
          const state = doc.defaultView.rendererLifetime;
          state.pointer = {clientX: box.left + box.width / 2, clientY: box.top + box.height / 2};
          return plot.dispatchEvent(new doc.defaultView.PointerEvent('pointermove', {
            bubbles: true, pointerType: 'mouse', ...state.pointer
          }));
        }`
        );
        await readFrame(
          runtime,
          frame,
          `{
          const plot = doc.querySelector('[data-display] svg .mark-group.role-frame > g > path.background');
          return plot.dispatchEvent(new doc.defaultView.PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: 1,
            ...doc.defaultView.rendererLifetime.pointer
          }));
        }`
        );
      };
      const movePan = (distance: number) =>
        readFrame(
          runtime,
          frame,
          `{
          const win = doc.defaultView;
          const point = win.rendererLifetime.pointer;
          return win.dispatchEvent(new win.PointerEvent('pointermove', {
            pointerType: 'mouse', buttons: 1,
            clientX: point.clientX + ${distance}, clientY: point.clientY
          }));
        }`
        );
      try {
        showDisplay(frame, SANDBOX_ORIGIN, chart('Pending chart'), 'light');
        await vi.waitFor(
          async () =>
            expect(
              await readFrame(runtime, frame, 'doc.defaultView.rendererLifetime.firstReady === true')
            ).toBe(true),
          {timeout: CHART_TEST_TIMEOUT_MS}
        );
        await showAndWait(frame, chart('Current chart'), 'light');
        await readFrame(runtime, frame, '{ doc.defaultView.rendererLifetime.releaseFirst(); return true; }');
        await vi.waitFor(
          async () =>
            expect(
              await readFrame(runtime, frame, 'doc.defaultView.rendererLifetime.firstFinished === true')
            ).toBe(true),
          {timeout: CHART_TEST_TIMEOUT_MS}
        );
        await armPan();
        const original = await readDomain();
        await movePan(PAN_DISTANCE);
        await vi.waitFor(async () => expect(await readDomain()).not.toEqual(original));
        await readFrame(
          runtime,
          frame,
          `doc.defaultView.dispatchEvent(new doc.defaultView.PointerEvent('pointerup'))`
        );
        await armPan();
        const retired = await readDomain();
        await showAndWait(
          frame,
          {kind: 'svg', markup: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>'},
          'light'
        );
        await movePan(PAN_DISTANCE * 2);
        expect(await readDomain()).toEqual(retired);
      } finally {
        await readFrame(
          runtime,
          frame,
          `{
          const state = doc.defaultView.rendererLifetime;
          state.releaseFirst?.();
          state.current?.finalize();
          return true;
        }`
        );
      }
    },
    CHART_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

async function readBeaconHits(): Promise<unknown> {
  const response = await fetch(`${BEACON_ORIGIN}/hits`);
  return response.json();
}

/** @sideEffect Adds a named display frame to the page, and its removal to the test's teardown. */
async function addDisplayFrame(theme: FrameTheme): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  frame.name = `typerion-display-${frameCount.next}`;
  frameCount.next += 1;
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  frame.src = computeFrameUrl('display', SANDBOX_ORIGIN, {appOrigin: window.location.origin, theme});
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
  document.body.append(frame);
  disposers.push(() => frame.remove());
  await loaded;
  return frame;
}

/** @sideEffect Posts the figure to the frame, and waits for the frame to say it drew. */
async function showAndWait(frame: HTMLIFrameElement, display: FigureValue, theme: FrameTheme): Promise<void> {
  const drawn = new Promise<void>(resolve => {
    disposers.push(
      listenForFrameHeight(frame, SANDBOX_ORIGIN, (_height, report) => {
        if (!report.isPending) {
          resolve();
        }
      })
    );
  });
  showDisplay(frame, SANDBOX_ORIGIN, display, theme);
  await drawn;
}

/**
 * What `body` returns about the frame's document, `doc`, read by a cell, since the frame shares the
 * sandbox's origin and the test page doesn't. It logs it, since a log holds more than an export's
 * preview.
 * @sideEffect Runs a cell that reads the frame.
 */
async function readFrame(runtime: Runtime, frame: HTMLIFrameElement, body: string): Promise<unknown> {
  const javascript = `const doc = window.parent[${JSON.stringify(frame.name)}].document;
console.log(JSON.stringify((() => ${body})()));`;
  await runAndWait(runtime, [{name: 'probe', javascript}]);
  const logged = runtime.messages
    .flatMap(message => (message.type === 'cell-log' && message.name === 'probe' ? message.entries : []))
    .at(-1);
  if (logged === undefined) {
    throw new Error(`The probe read nothing: ${JSON.stringify(runtime.messages.at(-2))}`);
  }
  return JSON.parse(logged.text);
}
