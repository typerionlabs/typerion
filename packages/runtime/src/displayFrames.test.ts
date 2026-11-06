import {afterEach, describe, expect, inject, test, vi} from 'vite-plus/test';

import {listenForDisplayFailure, showDisplay} from '#/displayFrames.ts';
import {listenForFrameHeight} from '#/frameHeight.ts';
import {computeFrameUrl, FRAME_SANDBOX} from '#/frames.ts';
import {disposers, runAndWait, runFixture, SANDBOX_ORIGIN, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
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
