import {afterEach, describe, expect, inject, onTestFinished, test, vi} from 'vite-plus/test';
import {userEvent} from 'vitest/browser';

import {MAX_MESSAGES_PER_SECOND} from '#/createRuntimeHost.ts';
import {
  followDisplayPointer,
  listenForChartLimits,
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
import type {ChartLimits, ChartRedraw, DisplayFailure, FigureValue} from '#/schemas/displays.ts';
import {MAX_ERROR_LENGTH, RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {FrameTheme} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** Vega initializes its real parser and renderer before the first chart can draw. */
const CHART_TEST_TIMEOUT_MS = 20_000;

/** A figure as wide as its frame lets it be, so a frame with no width yet lays it out at no height. */
const WIDE_SVG = '<svg viewBox="0 0 200 100" width="200" height="100"><rect width="200" height="100"/></svg>';

const NEEDS_JSDELIVR = '(loads real Vega)';

/** A host apart from the sandbox, which lists the requests it got. */
const BEACON_ORIGIN = inject('beaconOrigin');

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
const HELD_GESTURE_MS = 500;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

test('an identical drawing acknowledges its settled box without replacing hover details', async () => {
  const runtime = startRuntime();
  const frame = await addDisplayFrame('light');
  const display: FigureValue = {
    kind: 'svg',
    markup: '<svg viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="5"/></svg>',
    marks: [{x: 50, y: 50, lines: ['Level: 64']}]
  };
  await showAndWait(frame, display, 'light');
  await readFrame(
    runtime,
    frame,
    `{
    const box = doc.querySelector('circle').getBoundingClientRect();
    doc.querySelector('[data-display]').dispatchEvent(new doc.defaultView.PointerEvent('pointermove', {
      pointerType: 'mouse', clientX: box.x + box.width / 2, clientY: box.y + box.height / 2
    }));
    return true;
  }`
  );
  const readHidden = () =>
    readFrame(runtime, frame, `{return doc.querySelector('[data-hover-tip]').hidden;}`);
  await vi.waitFor(async () => expect(await readHidden()).toBe(false));
  await showAndWait(frame, display, 'light');
  expect(await readHidden()).toBe(false);
});

test('recorded legend input accepts only its frame, control, categories and advancing revision', async () => {
  const runtime = startRuntime();
  const frame = await addDisplayFrame('light');
  const other = await addDisplayFrame('light');
  const probe = await installLimitsProbe(runtime, frame);
  const otherProbe = await installLimitsProbe(runtime, other);
  const control: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
    kind: 'chartPick',
    id: 2,
    label: 'Kinds',
    bindingId: 'not-live',
    axes: [{kind: 'category', channel: 'color', title: 'Kind', categories: ['A', 'B'], isOrdered: false}],
    value: [{kind: 'all'}]
  };
  const active: {control: typeof control | undefined} = {control};
  const picks = vi.fn();
  const livePicks = vi.fn();
  onTestFinished(listenForChartPick(frame, SANDBOX_ORIGIN, () => active.control, picks, 'recorded'));
  onTestFinished(listenForChartPick(frame, SANDBOX_ORIGIN, () => active.control, livePicks));
  const message = {
    channel: RUNTIME_CHANNEL,
    type: 'recorded-legend-pick',
    controlId: control.id,
    revision: 1,
    pick: [{kind: 'categories', categories: ['A']}]
  };
  otherProbe.send(message);
  probe.send({...message, controlId: 1});
  probe.send({...message, pick: [{kind: 'categories', categories: ['outside']}]});
  probe.send(message);
  await vi.waitFor(() => expect(picks.mock.calls).toEqual([[[{kind: 'categories', categories: ['A']}]]]));
  expect(livePicks).not.toHaveBeenCalled();
  probe.send({...message, pick: [{kind: 'all'}]});
  probe.send({...message, revision: 2, pick: [{kind: 'all'}]});
  await vi.waitFor(() =>
    expect(picks.mock.calls).toEqual([[[{kind: 'categories', categories: ['A']}]], [[{kind: 'all'}]]])
  );
  active.control = undefined;
  probe.send({...message, revision: 3});
  await readFrame(runtime, frame, 'true');
  expect(picks).toHaveBeenCalledTimes(2);
});

test(
  'a host mouse exit dismisses frame details without dismissing touch or later keyboard details',
  async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    onTestFinished(followDisplayPointer(frame, SANDBOX_ORIGIN));
    await showAndWait(
      frame,
      {
        kind: 'svg',
        markup: '<svg viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="5"/></svg>',
        marks: [{x: 50, y: 50, lines: ['Level: 64']}]
      },
      'light'
    );
    await readFrame(
      runtime,
      frame,
      `{
    const root = doc.querySelector('[data-display]');
    const box = doc.querySelector('circle').getBoundingClientRect();
    root.dispatchEvent(new doc.defaultView.PointerEvent('pointermove', {
      pointerType: 'mouse', clientX: box.x + box.width / 2, clientY: box.y + box.height / 2
    }));
    return true;
  }`
    );
    const readHidden = () =>
      readFrame(runtime, frame, `{return doc.querySelector('[data-hover-tip]').hidden;}`);
    await vi.waitFor(async () => expect(await readHidden()).toBe(false));
    document.dispatchEvent(new PointerEvent('pointermove', {pointerType: 'touch'}));
    expect(await readHidden()).toBe(false);
    document.dispatchEvent(new PointerEvent('pointermove', {pointerType: 'mouse'}));
    await vi.waitFor(async () => expect(await readHidden()).toBe(true));
    await readFrame(
      runtime,
      frame,
      `{
    doc.querySelector('[data-display]').dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key: 'Home'}));
    return true;
  }`
    );
    document.dispatchEvent(new PointerEvent('pointermove', {pointerType: 'mouse'}));
    expect(await readHidden()).toBe(false);
  },
  CHART_TEST_TIMEOUT_MS
);

describe('chart limits in a display frame', () => {
  test('admits only the current frame and chart, and preserves redraw, retirement and errors', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const other = await addDisplayFrame('light');
    const probe = await installLimitsProbe(runtime, frame);
    const otherProbe = await installLimitsProbe(runtime, other);
    const redraw = makeRedraw();
    const figure: Extract<FigureValue, {kind: 'svg'}> = redraw;
    const onRedraw = vi.fn();
    const onLimits = vi.fn(async (_chartId: number, limits: ChartLimits | undefined) => {
      if (limits === undefined) {
        return undefined;
      }
      if (limits.x?.[0] === 5) {
        throw new Error('x'.repeat(MAX_ERROR_LENGTH + 10));
      }
      if (limits.x?.[0] === 7) {
        return {...redraw, chartId: 2};
      }
      return redraw;
    });
    const stop = listenForChartLimits(frame, SANDBOX_ORIGIN, () => figure, onLimits, onRedraw);
    disposers.push(stop);
    const wrongOrigin = vi.fn();
    const stopWrongOrigin = listenForChartLimits(
      frame,
      window.location.origin,
      () => figure,
      wrongOrigin,
      onRedraw
    );
    disposers.push(stopWrongOrigin);
    otherProbe.send({channel: RUNTIME_CHANNEL, type: 'chart-limits', requestId: 10, chartId: 1, limits: {}});
    probe.send({channel: RUNTIME_CHANNEL, type: 'chart-limits', requestId: 11, chartId: 2, limits: {}});
    probe.send({
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 12,
      chartId: 1,
      limits: {x: [1, 1]}
    });
    probe.send({
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 1,
      chartId: 1,
      limits: {x: [2, 3]}
    });
    await vi.waitFor(() => expect(probe.replies).toHaveLength(1));
    expect(onLimits).toHaveBeenCalledTimes(1);
    expect(wrongOrigin).not.toHaveBeenCalled();
    expect(onRedraw).toHaveBeenCalledWith(redraw);
    expect(probe.replies[0]).toMatchObject({requestId: 1, chartId: 1, redraw});

    probe.send({channel: RUNTIME_CHANNEL, type: 'chart-limits', requestId: 1, chartId: 1, limits: {}});
    probe.send({channel: RUNTIME_CHANNEL, type: 'chart-limits', requestId: 2, chartId: 1, limits: undefined});
    await vi.waitFor(() => expect(probe.replies).toHaveLength(2));
    expect(probe.replies[1]).toEqual({
      channel: RUNTIME_CHANNEL,
      type: 'show-chart-redraw',
      requestId: 2,
      chartId: 1
    });
    probe.send({
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 3,
      chartId: 1,
      limits: {x: [5, 6]}
    });
    await vi.waitFor(() => expect(probe.replies).toHaveLength(3));
    expect(probe.replies[2]).toMatchObject({requestId: 3, error: 'x'.repeat(MAX_ERROR_LENGTH)});
    probe.send({
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 4,
      chartId: 1,
      limits: {x: [7, 8]}
    });
    await vi.waitFor(() => expect(probe.replies).toHaveLength(4));
    expect(probe.replies[3]).toMatchObject({requestId: 4, error: 'The chart redraw is invalid.'});
    expect(onLimits).toHaveBeenCalledTimes(4);
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  test('drops over-budget requests and admits them in the next rate window', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const probe = await installLimitsProbe(runtime, frame);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    disposers.push(() => clock.mockRestore());
    const marker = {arrived: false};
    const receive = (event: MessageEvent): void => {
      if (
        event.origin === SANDBOX_ORIGIN &&
        event.source === frame.contentWindow &&
        event.data?.type === 'test-limits-flooded'
      ) {
        marker.arrived = true;
      }
    };
    window.addEventListener('message', receive);
    disposers.push(() => window.removeEventListener('message', receive));
    const onLimits = vi.fn(async () => undefined);
    const figure = makeRedraw();
    const stop = listenForChartLimits(frame, SANDBOX_ORIGIN, () => figure, onLimits, vi.fn());
    disposers.push(stop);
    frame.contentWindow?.postMessage(
      {type: 'test-limits-flood', count: MAX_MESSAGES_PER_SECOND},
      SANDBOX_ORIGIN
    );
    await vi.waitFor(() => expect(marker.arrived).toBe(true), {timeout: 15_000});
    expect(onLimits).not.toHaveBeenCalled();
    clock.mockReturnValue(1100);
    probe.send({channel: RUNTIME_CHANNEL, type: 'chart-limits', requestId: 1, chartId: 1, limits: undefined});
    await vi.waitFor(() => expect(probe.replies).toHaveLength(1));
    expect(onLimits).toHaveBeenCalledTimes(1);
  }, 20_000);

  test('retires pending answers after newer requests, base replacement, reload and release', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const probe = await installLimitsProbe(runtime, frame);
    const redraw = makeRedraw();
    const active: {figure: Extract<FigureValue, {kind: 'svg'}>} = {figure: redraw};
    const pending = new Map<number, (value: ChartRedraw | undefined) => void>();
    const onLimits = vi.fn(
      (_chartId: number, limits: ChartLimits | undefined) =>
        new Promise<ChartRedraw | undefined>(resolve => pending.set(limits?.x?.[0] ?? 0, resolve))
    );
    const onRedraw = vi.fn();
    const stop = listenForChartLimits(frame, SANDBOX_ORIGIN, () => active.figure, onLimits, onRedraw);
    disposers.push(stop);
    const send = (id: number): void =>
      probe.send({
        channel: RUNTIME_CHANNEL,
        type: 'chart-limits',
        requestId: id,
        chartId: 1,
        limits: {x: [id, id + 1]}
      });

    send(1);
    send(2);
    await vi.waitFor(() => expect(pending.size).toBe(2));
    pending.get(1)?.(redraw);
    pending.get(2)?.(redraw);
    await vi.waitFor(() => expect(probe.replies).toHaveLength(1));
    expect(probe.replies[0]).toMatchObject({requestId: 2});
    expect(onRedraw).toHaveBeenCalledTimes(1);

    send(3);
    await vi.waitFor(() => expect(pending.has(3)).toBe(true));
    active.figure = {...redraw};
    pending.get(3)?.(redraw);
    send(4);
    await vi.waitFor(() => expect(pending.has(4)).toBe(true));
    const loaded = new Promise<void>(resolve =>
      frame.addEventListener('load', () => resolve(), {once: true})
    );
    const address = frame.src;
    frame.src = address;
    await loaded;
    pending.get(4)?.(redraw);
    const reloaded = await installLimitsProbe(runtime, frame);
    reloaded.send({
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 0,
      chartId: 1,
      limits: {x: [0, 1]}
    });
    await vi.waitFor(() => expect(pending.has(0)).toBe(true));
    pending.get(0)?.(redraw);
    await vi.waitFor(() => expect(reloaded.replies).toHaveLength(1));
    expect(reloaded.replies[0]).toMatchObject({requestId: 0});
    send(5);
    await vi.waitFor(() => expect(pending.has(5)).toBe(true));
    stop();
    pending.get(5)?.(redraw);
    await Promise.resolve();
    expect(reloaded.replies).toHaveLength(1);
    expect(onRedraw).toHaveBeenCalledTimes(2);
  });

  test('a redraw answer cannot cancel a newer gesture that has not settled yet', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const figure = makeRedraw();
    const requests: {limits: ChartLimits | undefined; resolve: (redraw: ChartRedraw) => void}[] = [];
    disposers.push(
      listenForChartLimits(
        frame,
        SANDBOX_ORIGIN,
        () => figure,
        (_chartId, limits) =>
          new Promise(resolve => {
            requests.push({limits, resolve});
          }),
        () => {}
      )
    );
    await showAndWait(frame, figure, 'light');
    await readFrame(
      runtime,
      frame,
      `{
      const win = doc.defaultView;
      const schedule = win.setTimeout.bind(win);
      win.setTimeout = (callback, delay, ...args) =>
        schedule(callback, Math.max(delay ?? 0, ${HELD_GESTURE_MS}), ...args);
      const root = doc.querySelector('[data-display]');
      root.dispatchEvent(new win.KeyboardEvent('keydown', {key: '+', bubbles: true}));
      return true;
    }`
    );
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const redraw = {
      ...figure,
      zoom: {...figure.zoom, isZoomed: true}
    };
    const answer = (event: MessageEvent): void => {
      if (event.data?.type === 'test-gesture-started') {
        requests[0]!.resolve(redraw);
      }
    };
    window.addEventListener('message', answer);
    disposers.push(() => window.removeEventListener('message', answer));
    await readFrame(
      runtime,
      frame,
      `{
      const win = doc.defaultView;
      doc.querySelector('[data-display]').dispatchEvent(
        new win.KeyboardEvent('keydown', {key: '+', bubbles: true})
      );
      win.parent.postMessage({type: 'test-gesture-started'}, '*');
      return true;
    }`
    );
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const range = requests[1]!.limits?.x;
    expect(range?.[0]).toBeCloseTo(1.18);
    expect(range?.[1]).toBeCloseTo(1.82);
    requests[1]!.resolve(redraw);
  });

  test('a retained redraw preserves a range pick and reads later drags in zoomed axes', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const control: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
      kind: 'chartPick',
      id: 0,
      label: 'Window',
      bindingId: 'zoom-range',
      axes: [{kind: 'number', channel: 'x', title: 'Distance', extent: [0, 100]}],
      value: [{kind: 'all'}],
      rowCount: 0
    };
    const box = {left: 0, top: 0, width: 200, height: 100};
    const axis = {kind: 'continuous', domain: [0, 100], range: [0, 200], scale: 'linear'} as const;
    const figure: Extract<FigureValue, {kind: 'svg'}> = {
      kind: 'svg',
      markup: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"></svg>',
      chartId: 1,
      marks: [],
      pick: {bindingId: control.bindingId, controlId: 0, channels: ['x'], axes: control.axes},
      pickMap: {box, x: axis},
      zoom: {box, x: axis, isZoomed: false}
    };
    const zoomedAxis = {...axis, domain: [25, 75] as const};
    const redraw: ChartRedraw = {
      kind: 'svg',
      markup: figure.markup,
      chartId: 1,
      marks: [],
      pickMap: {box, x: zoomedAxis},
      zoom: {box, x: zoomedAxis, isZoomed: true}
    };
    const onPick = vi.fn();
    const zoom = {isZoomed: false};
    disposers.push(
      listenForChartPick(frame, SANDBOX_ORIGIN, () => control, onPick),
      listenForChartZoom(frame, SANDBOX_ORIGIN, isZoomed => {
        zoom.isZoomed = isZoomed;
      }),
      listenForChartLimits(
        frame,
        SANDBOX_ORIGIN,
        () => figure,
        async () => redraw,
        () => {}
      )
    );
    await showAndWait(frame, figure, 'light');
    await dragZoomRange(runtime, frame);
    await vi.waitFor(() => expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [40, 60]}]));
    showChartPick(frame, SANDBOX_ORIGIN, control.bindingId, [{kind: 'range', range: [40, 60]}]);
    await readFrame(
      runtime,
      frame,
      `{
      const win = doc.defaultView;
      doc.querySelector('[data-display]').dispatchEvent(new win.KeyboardEvent('keydown', {key: '+', bubbles: true}));
      return true;
    }`
    );
    await vi.waitFor(() => expect(zoom.isZoomed).toBe(true));
    expect(
      await readFrame(runtime, frame, `doc.querySelector('[data-pick-box]').getBoundingClientRect().width`)
    ).toBeCloseTo(80);
    await dragZoomRange(runtime, frame);
    await vi.waitFor(() => expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [45, 55]}]));
  });
});

describe('a cell’s figure', () => {
  test('travels with its result and refuses a second face or an incomplete spec', async () => {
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
      unschemed: {type: 'cell-failed'}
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
  test('reports its drawing pending until the page has given it a width, and its height once it has', async () => {
    const frame = await addDisplayFrame('light');
    frame.style.width = '0';
    const reports: {readonly height: number; readonly isPending: boolean}[] = [];
    disposers.push(
      listenForFrameHeight(frame, SANDBOX_ORIGIN, (height, report) => {
        reports.push({height, isPending: report.isPending});
      })
    );

    showDisplay(frame, SANDBOX_ORIGIN, {kind: 'svg', markup: WIDE_SVG}, 'light');
    await expect.poll(() => reports.length).toBeGreaterThan(0);
    const beforeWidth = [...reports];
    frame.style.width = '300px';

    await expect.poll(() => reports.find(report => !report.isPending)?.height).toBeGreaterThan(0);
    expect(beforeWidth.every(report => report.isPending)).toBe(true);
  });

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

  test('shows an SVG in its inks without running its markup', async () => {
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
        };
      }`
    );

    expect(seen).toEqual({
      sneaked: 'nothing',
      blocked: 0,
      handler: null,
      link: null,
      circles: 1,
      fill: BLUE_INK_LIGHT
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
            hover: doc.querySelector('[data-hover-tip]').textContent
          };
        }`
      );

      expect(seen).toEqual({
        bars: 3,
        font: expect.stringMatching(/^'Typerion Sans'/),
        hover: 'Day: Tue\nRain: 1.25'
      });
    },
    CHART_TEST_TIMEOUT_MS
  );

  test('shows an SVG whose styles and pictures reach no other host', async () => {
    const runtime = startRuntime();
    const frame = await addDisplayFrame('light');
    const previousHits = await readBeaconHits();
    const markup = `<svg viewBox="0 0 10 10"><style>@import url("${BEACON_ORIGIN}/svg.css");</style>
<image href="${BEACON_ORIGIN}/svg.png" width="5" height="5" /><filter id="f"><feImage href="${BEACON_ORIGIN}/fe.png" /></filter>
<rect width="5" height="5" filter="url(#f)" style="fill: url(${BEACON_ORIGIN}/fill.png)" /></svg>`;

    await showAndWait(frame, {kind: 'svg', markup}, 'light');
    const drawn = await readFrame(runtime, frame, `doc.querySelectorAll('[data-display] rect').length`);

    expect(drawn).toBe(1);
    expect(await readBeaconHits()).toEqual(previousHits);
  });

  test(
    `draws a Vega-Lite chart by its own options, whatever the spec asks, and loads no data from other hosts ${NEEDS_JSDELIVR}`,
    async () => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const previousHits = await readBeaconHits();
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
      expect(await readBeaconHits()).toEqual(previousHits);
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
      const touch = (type: string, points: readonly {x: number; y: number}[]) =>
        readPlot(`{
          const touches = ${JSON.stringify(points)}.map((point, identifier) => ({
            identifier, target: plot, clientX: box.left + box.width * point.x,
            clientY: box.top + box.height * point.y
          }));
          const event = Object.assign(new doc.defaultView.Event(${JSON.stringify(type)}, {
            bubbles: true, cancelable: true
          }), {touches, changedTouches: touches});
          plot.dispatchEvent(event);
          return event.defaultPrevented;
        }`);
      expect(await touch('touchstart', [{x: 0.5, y: 0.5}])).toBe(false);
      expect(await touch('touchmove', [{x: 0.5, y: 0.25}])).toBe(false);
      expect(await readTicks()).toEqual(original);
      expect(await readFrame(runtime, frame, `doc.querySelector('[data-gesture-hint]')?.textContent`)).toBe(
        'Use two fingers to move the chart'
      );
      await touch('touchend', []);
      expect(
        await touch('touchstart', [
          {x: 0.4, y: 0.5},
          {x: 0.6, y: 0.5}
        ])
      ).toBe(true);
      expect(
        await touch('touchmove', [
          {x: 0.2, y: 0.5},
          {x: 0.8, y: 0.5}
        ])
      ).toBe(true);
      await touch('touchend', []);
      await vi.waitFor(async () => expect(await readTicks()).not.toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(true));
      resetChartZoom(frame, SANDBOX_ORIGIN);
      await vi.waitFor(async () => expect(await readTicks()).toEqual(original));
      await vi.waitFor(() => expect(zoomStates.at(-1)).toBe(false));
    },
    CHART_TEST_TIMEOUT_MS
  );

  test.each(['vega-lite', 'plotly', 'svg'] as const)(
    'a %s theme and width redraw retires root listeners and in-flight gestures',
    async kind => {
      const runtime = startRuntime();
      const frame = await addDisplayFrame('light');
      const figure = readRedrawFigure(kind, 200);
      await readFrame(
        runtime,
        frame,
        `{
        const win = doc.defaultView;
        const root = doc.querySelector('[data-display]');
        const prototype = win.EventTarget.prototype;
        const add = prototype.addEventListener;
        const remove = prototype.removeEventListener;
        const state = win.redrawProbe = {generation: 0, calls: new Map(), records: new Set()};
        prototype.addEventListener = function(type, listener, options) {
          if (typeof listener !== 'function' || (this !== root && this !== win)) {
            return add.call(this, type, listener, options);
          }
          const target = this;
          const generation = state.generation;
          const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
          const existing = [...state.records].find(record =>
            record.target === target && record.type === type &&
            record.listener === listener && record.capture === capture);
          if (existing) { return add.call(this, type, existing.wrapped, options); }
          const wrapped = function(event) {
            state.calls.set(generation, (state.calls.get(generation) ?? 0) + 1);
            return listener.call(this, event);
          };
          state.records.add({target, type, listener, capture, wrapped});
          return add.call(this, type, wrapped, options);
        };
        prototype.removeEventListener = function(type, listener, options) {
          const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
          const record = [...state.records].find(record =>
            record.target === this && record.type === type &&
            record.listener === listener && record.capture === capture);
          if (record) { state.records.delete(record); }
          return remove.call(this, type, record?.wrapped ?? listener, options);
        };
        state.restore = () => {
          prototype.addEventListener = add;
          prototype.removeEventListener = remove;
        };
        state.arm = () => {
          const box = root.getBoundingClientRect();
          state.pointer = {
            pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1,
            clientX: box.left + 1, clientY: box.top + 1, bubbles: true
          };
          root.dispatchEvent(new win.PointerEvent('pointerdown', state.pointer));
          root.firstElementChild.setAttribute('data-before-redraw', '');
          state.generation += 1;
        };
        state.exercise = () => {
          state.calls.clear();
          win.dispatchEvent(new win.PointerEvent('pointermove', {...state.pointer, clientX: 80}));
          win.dispatchEvent(new win.PointerEvent('pointerup', {...state.pointer, buttons: 0}));
          root.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'ArrowRight'}));
          root.dispatchEvent(new win.MouseEvent('click', state.pointer));
          win.dispatchEvent(new win.Event('resize'));
          return {
            retired: [...state.calls].filter(([generation]) => generation < state.generation),
            current: state.calls.get(state.generation) ?? 0
          };
        };
        return true;
      }`
      );
      try {
        await showAndWait(frame, figure, 'light');
        for (const redraw of ['theme', 'width'] as const) {
          await readFrame(runtime, frame, `{doc.defaultView.redrawProbe.arm(); return true;}`);
          if (redraw === 'theme') {
            await showAndWait(frame, figure, 'dark');
          } else {
            frame.style.width = '340px';
            if (kind === 'svg') {
              // Native SVG producers supply new geometry rather than redrawing it in the frame.
              await showAndWait(frame, readRedrawFigure(kind, 140), 'dark');
            }
          }
          await vi.waitFor(async () => {
            expect(
              await readFrame(runtime, frame, `Boolean(doc.querySelector('[data-before-redraw]'))`)
            ).toBe(false);
          });
          const result = (await readFrame(
            runtime,
            frame,
            `{return doc.defaultView.redrawProbe.exercise();}`
          )) as {
            retired: readonly unknown[];
            current: number;
          };
          expect(result.retired).toEqual([]);
          expect(result.current).toBeGreaterThan(0);
        }
      } finally {
        await readFrame(runtime, frame, `{doc.defaultView.redrawProbe.restore(); return true;}`);
      }
    },
    120_000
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

function readRedrawFigure(kind: FigureValue['kind'], width: number): FigureValue {
  const pick = {
    bindingId: 'redraw',
    controlId: 0,
    channels: ['points'] as const,
    axes: [{kind: 'points' as const, channel: 'points' as const, title: 'Points'}]
  };
  if (kind === 'svg') {
    return {
      kind,
      markup: `<svg width="${width}" height="100" viewBox="0 0 200 100"><circle cx="50" cy="50" r="5"/></svg>`,
      marks: [{x: 50, y: 50, lines: ['Value: 1']}],
      pick
    };
  }
  if (kind === 'plotly') {
    return {
      kind,
      plotlyVersion: '4.1.1',
      figureJson: JSON.stringify({
        data: [{type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2]}],
        layout: {height: 200}
      }),
      pick
    };
  }
  return {
    kind,
    specJson: JSON.stringify({
      $schema: VEGA_LITE_SCHEMA,
      data: {
        values: [
          {x: 1, y: 1},
          {x: 2, y: 2}
        ]
      },
      mark: 'point',
      encoding: {
        x: {field: 'x', type: 'quantitative'},
        y: {field: 'y', type: 'quantitative'}
      }
    }),
    pick
  };
}

async function dragZoomRange(runtime: Runtime, frame: HTMLIFrameElement): Promise<void> {
  await readFrame(
    runtime,
    frame,
    `{
    const win = doc.defaultView;
    const root = doc.querySelector('[data-display]');
    const box = root.querySelector('svg').getBoundingClientRect();
    const pointer = {
      pointerId: 1, pointerType: 'mouse', button: 0,
      clientX: box.left + box.width * 0.4, clientY: box.top + box.height / 2
    };
    root.dispatchEvent(new win.PointerEvent('pointerdown', {...pointer, bubbles: true}));
    const end = {...pointer, clientX: box.left + box.width * 0.6};
    win.dispatchEvent(new win.PointerEvent('pointermove', end));
    win.dispatchEvent(new win.PointerEvent('pointerup', end));
    return true;
  }`
  );
}

function makeRedraw(): ChartRedraw {
  return {
    kind: 'svg',
    markup: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    chartId: 1,
    marks: [],
    zoom: {
      box: {left: 0, top: 0, width: 10, height: 10},
      isZoomed: false,
      x: {kind: 'continuous', domain: [1, 2], range: [0, 10], scale: 'linear'}
    }
  };
}

async function installLimitsProbe(
  runtime: Runtime,
  frame: HTMLIFrameElement
): Promise<{replies: unknown[]; send: (message: unknown) => void}> {
  const replies: unknown[] = [];
  const state = {ready: false};
  const receive = (event: MessageEvent): void => {
    if (event.origin !== SANDBOX_ORIGIN || event.source !== frame.contentWindow) {
      return;
    }
    if (event.data?.type === 'test-limits-ready') {
      state.ready = true;
    }
    if (event.data?.type === 'test-limits-reply') {
      replies.push(event.data.reply);
    }
  };
  window.addEventListener('message', receive);
  disposers.push(() => window.removeEventListener('message', receive));
  const source = `
    window.addEventListener('message', event => {
      if (event.data?.type === 'test-limits-send') {
        parent.postMessage(event.data.message, '*');
      }
      if (event.data?.type === 'test-limits-flood') {
        for (let index = 0; index < event.data.count; index += 1) {
          parent.postMessage({type: 'irrelevant'}, '*');
        }
        parent.postMessage({channel: 'typerion-runtime', type: 'chart-limits', requestId: 1, chartId: 1, limits: undefined}, '*');
        parent.postMessage({type: 'test-limits-flooded'}, '*');
      }
      if (event.data?.type === 'show-chart-redraw') {
        parent.postMessage({type: 'test-limits-reply', reply: event.data}, '*');
      }
    });
    parent.postMessage({type: 'test-limits-ready'}, '*');
  `;
  await readFrame(
    runtime,
    frame,
    `{
    const url = URL.createObjectURL(new Blob([${JSON.stringify(source)}], {type: 'text/javascript'}));
    const script = doc.createElement('script');
    script.src = url;
    script.onload = () => URL.revokeObjectURL(url);
    doc.body.append(script);
    return true;
  }`
  );
  await vi.waitFor(() => expect(state.ready).toBe(true));
  return {
    replies,
    send: message => frame.contentWindow?.postMessage({type: 'test-limits-send', message}, SANDBOX_ORIGIN)
  };
}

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
