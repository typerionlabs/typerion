import '#/index.css';
import {computeTextSha256} from '@typerionlabs/format/hash';
import {reviveRecordedDisplay} from '@typerionlabs/runtime';
import type * as Runtime from '@typerionlabs/runtime';
import {readRecordedView, RECORDED_DRAWING_WIDTHS} from '@typerionlabs/runtime/recording';
import type {RecordedNativeDrawing} from '@typerionlabs/runtime/recording';
import {announce, Button} from '@typerionlabs/ui';
import {useState} from 'react';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {DisplayFrame} from '#/DisplayFrame.tsx';
import {DrawingDestinationProvider} from '#/drawingDestination.tsx';
import {readFrameHeight, rememberFrameHeight} from '#/lib/frameHeights.ts';
import {recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';

/*
 * Constants.
 */

/**
 * The chart's Vega-Lite loads live from jsDelivr, as the sandbox's own pages load it, so this suite needs
 * the network.
 */
const NOTEBOOK = `---
typerion: 1
title: 'Figures'
summary: ''
---

\`\`\`ts {#sketch}
import {svg} from 'typerion:view';

svg('<svg viewBox="0 0 10 10" width="200" height="200"><circle cx="5" cy="5" r="4" data-ink="blue" /></svg>');
\`\`\`

\`\`\`ts {#rain}
import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{day: 'Mon', rain: 3}, {day: 'Tue', rain: 1.25}]},
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
});
\`\`\`

\`\`\`ts {#broken}
import {chart} from 'typerion:view';

chart({$schema: 'https://vega.github.io/schema/vega-lite/v6.json', mark: 'no-such-mark'} as never);
\`\`\`
`;

/** The first check loads the checker, and the chart its library from the CDN, which outlasts the default. */
const LOAD_TIMEOUT_MS = 30_000;

const OFF_SCREEN_PX = 10_000;
const REMEMBERED_HEIGHT = 333;
const TEST_TIMEOUT_MS = 60_000;

const BAD_REPLACEMENT: Runtime.FigureValue = {
  kind: 'vega-lite',
  specJson: JSON.stringify({
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    mark: 'no-such-mark'
  })
};

const VALID_REPLACEMENT: Runtime.FigureValue = {
  kind: 'vega-lite',
  specJson: JSON.stringify({
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    data: {
      values: [
        {day: 'Mon', rain: 3},
        {day: 'Tue', rain: 1.25}
      ]
    },
    mark: 'bar',
    encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
  })
};

/** A deferred recorded figure, by a hash no file need match, since its loader answers in its place. */
const DEFERRED: Runtime.DeferredFigure = {kind: 'figure', hash: 'c'.repeat(64), data: undefined};

const RECORDED_HEIGHT = 150;

const RECORDED_SIZING = [{fromWidth: 0, height: RECORDED_HEIGHT, slope: 0}] as const;

/** A chart's height with its legend beside it, from a 520 px frame on, and under it when narrower. */
const SIDE_LEGEND_HEIGHT = 391;
const UNDER_LEGEND_HEIGHT = 566;

/** The frame width from which the legend sits beside the chart. */
const LEGEND_STEP_WIDTH = 520;

const SIDE_LEGEND_SIZING = [
  {fromWidth: 200, height: UNDER_LEGEND_HEIGHT, slope: 0},
  {fromWidth: LEGEND_STEP_WIDTH - 1, height: UNDER_LEGEND_HEIGHT, slope: -10},
  {fromWidth: LEGEND_STEP_WIDTH, height: SIDE_LEGEND_HEIGHT, slope: 0}
] as const;

const NATIVE: RecordedNativeDrawing = {
  version: 1,
  envelope: {
    padding: 12,
    align: 'center',
    width: 'intrinsic-cap',
    height: 'aspect-ceil',
    intrinsicWidth: 640,
    intrinsicHeight: 200
  },
  fonts: [],
  appearances: {
    light: 'd'.repeat(64),
    dark: 'd'.repeat(64),
    'more-light': 'd'.repeat(64),
    'more-dark': 'd'.repeat(64),
    'forced-light': 'd'.repeat(64),
    'forced-dark': 'd'.repeat(64)
  },
  eligibility: {isEligible: true, verifier: 'drawn-content-v1', widths: [...RECORDED_DRAWING_WIDTHS]}
};

const NATIVE_MARKUP =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="200" viewBox="0 0 640 200"><path d="M12,180L600,20" stroke="blue"/></svg>';

const NATIVE_VEGA: Runtime.FigureValue = {
  kind: 'vega-lite',
  specJson: JSON.stringify({
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    width: 640,
    height: 200,
    padding: 0,
    autosize: 'none',
    data: {
      values: [
        {x: 0, y: 0},
        {x: 1, y: 1}
      ]
    },
    mark: 'line',
    encoding: {
      x: {field: 'x', type: 'quantitative', axis: null},
      y: {field: 'y', type: 'quantitative', axis: null}
    }
  })
};

/** Taller than the recorded height, as a figure drawn before its notebook was republished shorter. */
const OLDER_REMEMBERED_HEIGHT = 476;

const LIVE_FIGURE: Runtime.FigureValue = {
  kind: 'svg',
  markup:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y="50">Live figure</text></svg>'
};

const ZOOM_REPORT = {channel: 'typerion-runtime', type: 'chart-zoom', isZoomed: true} as const;

const ZOOM_FIGURE: Runtime.ChartRedraw = {
  kind: 'svg',
  chartId: 1,
  marks: [],
  markup:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="10" y="50">Original figure</text></svg>',
  zoom: {
    box: {left: 0, top: 0, width: 100, height: 100},
    x: {kind: 'continuous', domain: [0, 10], range: [0, 100], scale: 'linear'},
    isZoomed: false
  }
};

const ZOOM_REDRAW: Runtime.ChartRedraw = {
  ...ZOOM_FIGURE,
  markup: ZOOM_FIGURE.markup.replace('Original figure', 'Zoomed figure'),
  zoom: {...ZOOM_FIGURE.zoom, isZoomed: true}
};

/*
 * Tests.
 */

for (const width of [320, 390, 768, 1024, 1440]) {
  test.each(['current', 'changed'] as const)(
    `a native first drawing keeps its exact envelope through live admission at ${width}px with %s frames`,
    async frames => {
      const drawing = createDeferred<Runtime.FigureValue | undefined>();
      const json = JSON.stringify({kind: 'svg', markup: NATIVE_MARKUP});
      const hash = await computeTextSha256(json);
      const notebookHash = 'a'.repeat(64);
      const frameCssHash = 'b'.repeat(64);
      const {snapshot, frames: admission} = await readRecordedView(
        {
          version: 2,
          notebookHash,
          frameCssHash,
          cells: [
            [
              `native-${width}`,
              {
                status: 'finished',
                exports: [],
                controls: [],
                logs: [],
                omittedLogs: 0,
                display: {
                  kind: 'figure',
                  hash,
                  native: {
                    ...NATIVE,
                    appearances: Object.fromEntries(Object.keys(NATIVE.appearances!).map(key => [key, hash]))
                  },
                  image: {hash, description: 'Native curve'}
                }
              }
            ]
          ],
          omitted: []
        },
        {
          notebookHash,
          frameCssHash: frames === 'current' ? frameCssHash : 'c'.repeat(64),
          cellNames: new Set([`native-${width}`])
        },
        async () => json,
        'by-hash'
      );
      expect(admission).toBe(frames === 'current' ? 'current' : 'other');
      const cell = snapshot.cells.get(`native-${width}`)!;
      if (cell.status !== 'finished' || cell.display?.kind !== 'figure') {
        throw new Error('Expected a recorded figure.');
      }
      const saved = reviveRecordedDisplay(
        cell.display,
        `data:image/svg+xml,${encodeURIComponent(NATIVE_MARKUP)}`
      );
      if (saved.kind !== 'figure') {
        throw new Error('Expected a deferred recorded figure.');
      }
      const screen = await render(
        <div style={{width}}>
          <DisplayFrame
            cellName={`native-${width}`}
            sandboxOrigin={`http://native.localhost:${SANDBOX_PORT}`}
            display={saved}
            sizing={RECORDED_SIZING}
            picking={undefined}
            onLoadFigure={() => drawing.promise}
            renderFoot={() => undefined}
          />
        </div>
      );
      const figure = screen.container.querySelector('figure')!;
      const before = figure.getBoundingClientRect();
      expect(before.height).toBe(Math.ceil(24 + (Math.min(before.width - 24, 640) * 200) / 640));
      const image = screen.container.querySelector('img')!;
      expect(image).not.toBeNull();
      await vi.waitFor(() => expect(image.naturalWidth).toBe(640));
      const paints = {active: true, heights: new Set<number>(), gaps: new Set<string>()};
      const sample = () => {
        paints.heights.add(figure.getBoundingClientRect().height);
        if (figure.querySelector('img') === null && figure.dataset.displayState !== 'ready') {
          paints.gaps.add('undrawn');
        }
        if (paints.active) {
          requestAnimationFrame(sample);
        }
      };
      sample();
      onTestFinished(() => {
        paints.active = false;
      });
      drawing.resolve(NATIVE_VEGA);
      await waitForHeight(screen.getByTitle(`Figure of cell native-${width}`));
      await vi.waitFor(() => expect(screen.container.querySelector('img')).toBeNull());
      paints.active = false;
      expect([...paints.heights]).toEqual([before.height]);
      expect([...paints.gaps]).toEqual([]);
      expect(figure.getBoundingClientRect().height).toBe(before.height);
      await screen.rerender(
        <div style={{width: 240}}>
          <DisplayFrame
            cellName={`native-${width}`}
            sandboxOrigin={`http://native.localhost:${SANDBOX_PORT}`}
            display={NATIVE_VEGA}
            sizing={RECORDED_SIZING}
            picking={undefined}
            renderFoot={() => undefined}
          />
        </div>
      );
      await vi.waitFor(() => {
        const resized = figure.getBoundingClientRect();
        expect(resized.height).toBe(Math.ceil(24 + ((resized.width - 24) * 200) / 640));
      });
    }
  );
}

test.each(['responsive-layout', 'byte-budget', 'drawing-mismatch'] as const)(
  'a %s native record centers pending, never shows its legacy image, and keeps its box',
  async reason => {
    const drawing = createDeferred<Runtime.FigureValue | undefined>();
    const screen = await render(
      <DisplayFrame
        cellName="pending-native"
        sandboxOrigin={`http://pending.localhost:${SANDBOX_PORT}`}
        display={{
          ...DEFERRED,
          native: {
            ...NATIVE,
            layout: reason === 'byte-budget' ? 'fixed' : undefined,
            eligibility: {isEligible: false, reason}
          },
          image: {hash: 'd'.repeat(64), description: 'Wrong saved curve'},
          imageURL: `data:image/svg+xml,${encodeURIComponent(NATIVE_MARKUP)}`
        }}
        sizing={[{fromWidth: 0, height: 300, slope: 0}]}
        picking={undefined}
        onLoadFigure={() => drawing.promise}
        renderFoot={() => undefined}
      />
    );
    expect(screen.container.querySelector('img')).toBeNull();
    const status = screen.getByRole('status');
    await expect.element(status).toHaveAccessibleName('Loading the view…');
    expect(status.element().textContent).toBe('');
    await expect.element(status).toBeVisible();
    const pending = status.element();
    const figure = screen.container.querySelector('figure')!;
    const reservation = figure.getBoundingClientRect();
    const label = pending.firstElementChild!.getBoundingClientRect();
    expect(label.x + label.width / 2).toBeCloseTo(reservation.x + reservation.width / 2, 0);
    expect(label.y + label.height / 2).toBeCloseTo(reservation.y + reservation.height / 2, 0);
    const before = reservation.height;
    drawing.resolve({
      kind: 'svg',
      markup:
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="50" cy="50" r="30"/></svg>'
    });
    await waitForHeight(screen.getByTitle('Figure of cell pending-native'));
    await expect.element(status).not.toBeInTheDocument();
    expect(figure.getBoundingClientRect().height).toBe(before);
  }
);

test.each([
  {columnWidth: 900, legend: 'beside', drawnHeight: SIDE_LEGEND_HEIGHT},
  {columnWidth: 400, legend: 'under', drawnHeight: UNDER_LEGEND_HEIGHT}
])(
  'a container-width chart with its legend $legend it reserves its drawn height, and keeps it once live',
  async ({columnWidth, drawnHeight}) => {
    const saved: Runtime.DeferredFigure = {
      ...DEFERRED,
      native: {
        ...NATIVE,
        appearances: undefined,
        eligibility: {isEligible: false, reason: 'unverified-execution'}
      }
    };
    const paint = (display: Runtime.FigureValue | Runtime.DeferredFigure) => (
      <div style={{width: columnWidth}}>
        <DisplayFrame
          cellName="side-legend"
          sandboxOrigin={window.location.origin}
          display={display}
          sizing={SIDE_LEGEND_SIZING}
          picking={undefined}
          onLoadFigure={async () => undefined}
          renderFoot={() => undefined}
        />
      </div>
    );
    const screen = await render(paint(saved));
    const figure = screen.container.querySelector('figure')!;
    expect(figure.getBoundingClientRect().height).toBe(drawnHeight);
    const frame = screen.getByTitle('Figure of cell side-legend');
    await expect.element(frame).toBeInTheDocument();
    await screen.rerender(paint(LIVE_FIGURE));
    await reportHeight(frame.element() as HTMLIFrameElement, {height: drawnHeight, isPending: false});
    await vi.waitFor(() => expect(figure).toHaveAttribute('data-display-state', 'ready'));
    expect(figure.getBoundingClientRect().height).toBe(drawnHeight);
  }
);

test('changed recorded inputs keep the picture in place until the live drawing replaces it', async () => {
  const drawing = createDeferred<Runtime.FigureValue | undefined>();
  const load = vi.fn(() => drawing.promise);
  const saved: Runtime.DeferredFigure = {
    ...DEFERRED,
    native: {...NATIVE, layout: 'fixed'},
    image: {hash: 'd'.repeat(64), description: 'Recorded input'},
    imageURL: `data:image/svg+xml,${encodeURIComponent(NATIVE_MARKUP)}`
  };
  const paint = (display: Runtime.FigureValue | Runtime.DeferredFigure, inputs: 'matching' | 'changed') => (
    <div style={{width: 390}}>
      <DisplayFrame
        cellName="changed-input"
        sandboxOrigin={`http://changed.localhost:${SANDBOX_PORT}`}
        display={display}
        sizing={RECORDED_SIZING}
        liveRun={inputs}
        picking={undefined}
        onLoadFigure={load}
        renderFoot={() => undefined}
      />
    </div>
  );
  const screen = await render(paint(saved, 'matching'));
  const figure = screen.container.querySelector('figure')!;
  await vi.waitFor(() => expect(load).toHaveBeenCalled());
  const before = figure.getBoundingClientRect();
  const picture = screen.container.querySelector('img');
  expect(picture).not.toBeNull();

  await screen.rerender(paint(saved, 'changed'));
  expect(screen.container.querySelector('img')).toBe(picture);
  await expect.element(picture!).toBeVisible();
  expect(figure.getBoundingClientRect()).toEqual(before);

  // The live run's drawing takes the picture's place in the same box.
  await screen.rerender(paint({kind: 'svg', markup: NATIVE_MARKUP.replace('blue', 'red')}, 'matching'));
  expect(figure.getBoundingClientRect()).toEqual(before);
  await waitForHeight(screen.getByTitle('Figure of cell changed-input'));
  expect(screen.container.querySelector('img')).toBeNull();
  expect(figure.getBoundingClientRect().height).toBe(before.height);
  expect(figure.getBoundingClientRect().y).toBe(before.y);
  drawing.resolve(undefined);
});

test.each(['live-data', 'unverified-execution'] as const)(
  'a %s fixed figure waits for its live run before starting the drawing deadline',
  async reason => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const load = vi.fn(async () => ({kind: 'svg' as const, markup: NATIVE_MARKUP}));
    const saved: Runtime.DeferredFigure = {
      ...DEFERRED,
      native: {
        ...NATIVE,
        layout: 'fixed',
        appearances: undefined,
        eligibility: {isEligible: false, reason}
      }
    };
    const paint = (display: Runtime.FigureValue | Runtime.DeferredFigure) => (
      <DisplayFrame
        cellName="live-data"
        sandboxOrigin={window.location.origin}
        display={display}
        sizing={RECORDED_SIZING}
        picking={undefined}
        onLoadFigure={load}
        renderFoot={() => undefined}
      />
    );
    const screen = await render(paint(saved));
    await expect.element(screen.getByRole('status', {name: 'Loading the view…'})).toBeVisible();
    expect(screen.container.querySelector('img')).toBeNull();
    expect(load).not.toHaveBeenCalled();
    const frame = screen.getByTitle('Figure of cell live-data');
    await expect.element(frame).toBeInTheDocument();
    await reportHeight(frame.element() as HTMLIFrameElement, {height: RECORDED_HEIGHT, isPending: true});
    await settleViewport();
    await vi.advanceTimersByTimeAsync(30_000);
    await settleViewport();
    expect(screen.getByRole('alert').query()).toBeNull();
    expect(screen.container.querySelector('figure')).toHaveAttribute('data-display-state', 'pending');
    expect(screen.container.querySelector('img')).toBeNull();
    expect(load).not.toHaveBeenCalled();
    await screen.rerender(paint(LIVE_FIGURE));
    await reportHeight(frame.element() as HTMLIFrameElement, {height: RECORDED_HEIGHT, isPending: false});
    await settleViewport();
    expect(screen.container.querySelector('figure')).toHaveAttribute('data-display-state', 'ready');
  }
);

test('a figure waiting for a live run that failed or was skipped says it couldn’t be drawn', async () => {
  const saved: Runtime.DeferredFigure = {
    ...DEFERRED,
    native: {
      ...NATIVE,
      layout: 'fixed',
      appearances: undefined,
      eligibility: {isEligible: false, reason: 'live-data'}
    }
  };
  const paint = (liveRun: 'matching' | 'ended') => (
    <DisplayFrame
      cellName="ended"
      sandboxOrigin={window.location.origin}
      display={saved}
      sizing={RECORDED_SIZING}
      liveRun={liveRun}
      picking={undefined}
      onLoadFigure={async () => ({kind: 'svg' as const, markup: NATIVE_MARKUP})}
      renderFoot={() => undefined}
    />
  );
  const screen = await render(paint('matching'));
  await expect.element(screen.getByRole('status', {name: 'Loading the view…'})).toBeVisible();
  await screen.rerender(paint('ended'));
  await expect.element(screen.getByText('The figure couldn’t be drawn.')).toBeVisible();
  expect(screen.getByRole('status', {name: 'Loading the view…'}).query()).toBeNull();
});

test('a saved image remains painted until the first live drawing is ready', async () => {
  const drawing = createDeferred<Runtime.FigureValue | undefined>();
  const saved: Runtime.DeferredFigure = {
    ...DEFERRED,
    image: {hash: 'd'.repeat(64), description: 'Saved curve'},
    imageURL: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1500"><circle cx="1000" cy="750" r="500"/></svg>')}`
  };
  const screen = await render(
    <DisplayFrame
      cellName="saved"
      sandboxOrigin={`http://image.localhost:${SANDBOX_PORT}`}
      display={saved}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={() => drawing.promise}
      renderFoot={() => undefined}
    />
  );
  const image = screen.container.querySelector('img');
  await vi.waitFor(() => expect(image?.naturalWidth).toBeGreaterThan(0));
  await expect.element(screen.getByRole('figure', {name: 'Saved curve'})).toBeVisible();
  expect(screen.container.querySelector('figure')!.getBoundingClientRect().height).toBe(RECORDED_HEIGHT);
  const gaps = new Set<string>();
  const observer = new MutationObserver(() => {
    if (
      screen.container.querySelector('img') === null &&
      screen.container.querySelector('[data-display-state="ready"]') === null
    ) {
      gaps.add('undrawn');
    }
  });
  observer.observe(screen.container, {subtree: true, attributes: true, childList: true});
  onTestFinished(() => observer.disconnect());
  await screen.rerender(
    <DisplayFrame
      cellName="saved"
      sandboxOrigin={`http://image.localhost:${SANDBOX_PORT}`}
      display={LIVE_FIGURE}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={() => drawing.promise}
      renderFoot={() => undefined}
    />
  );
  await waitForHeight(screen.getByTitle('Figure of cell saved'));
  await vi.waitFor(() => expect(screen.container.querySelector('img')).toBeNull());
  expect([...gaps]).toEqual([]);
});

test(
  'an SVG and a Vega-Lite chart each draw in a frame as tall as the figure',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell rain'}));

    await waitForHeight(screen.getByTitle('Figure of cell sketch'));
    await waitForHeight(screen.getByTitle('Figure of cell rain'));
    await expect.element(screen.getByRole('figure', {name: 'SVG figure. Cell sketch.'})).toBeInTheDocument();
    const rain = screen.getByRole('figure', {name: 'bar chart of Rain by Day. Cell rain.'});
    await expect.element(rain).toBeInTheDocument();
    await expect.element(rain).toHaveAccessibleDescription('Use Show data to read the chart’s values.');
  },
  TEST_TIMEOUT_MS
);

test(
  'a chart its library throws drawing says so',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell broken'}));

    await expect.element(screen.getByRole('alert'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'a new native figure draws and reports its height after the previous figure fails drawing',
  async () => {
    const screen = await render(<ReplaceableFigure />);
    await expect.element(screen.getByRole('alert'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Show replacement chart'}));

    const replacement = screen.getByTitle('Figure of cell replacement');
    await expect
      .poll(() => commands.readViewFrame(replacement.selector), {timeout: LOAD_TIMEOUT_MS})
      .toMatchObject({vegaRectCount: 2});
    await waitForHeight(replacement);
    await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test('a figure opens at the height it last drew at here, with its loading line inside that box', async () => {
  localStorage.clear();
  const display = {
    kind: 'svg',
    markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>'
  } as const;
  // The page's own origin serves no display page, so this frame never reports, as one still drawing.
  const frame = () => (
    <DisplayFrame
      cellName="sketch"
      sandboxOrigin={window.location.origin}
      display={display}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  const first = await render(frame());
  const columnWidth = first.container.querySelector('figure')?.clientWidth ?? 0;
  await first.unmount();
  rememberFrameHeight(
    {kind: 'display', mode: 'read', page: window.location.pathname, cellName: 'sketch', columnWidth},
    333
  );

  const second = await render(frame());
  const figure = second.container.querySelector('figure');
  await expect
    .element(second.getByRole('figure', {name: 'Loading figure of cell sketch'}))
    .toBeInTheDocument();
  await vi.waitFor(() => expect(figure?.getBoundingClientRect().height).toBe(333));
  await expect.element(second.getByTitle('Figure of cell sketch')).toBeInTheDocument();
  expect(second.getByTitle('Figure of cell sketch').element().getBoundingClientRect().height).toBe(333);
  const current = second.getByTitle('Figure of cell sketch').element() as HTMLIFrameElement;
  await reportHeight(current, {height: 24, isPending: true});
  await settleViewport();
  expect(current.getBoundingClientRect().height).toBe(REMEMBERED_HEIGHT);
  expect(
    readFrameHeight({
      kind: 'display',
      mode: 'read',
      page: window.location.pathname,
      cellName: 'sketch',
      columnWidth
    })
  ).toBe(REMEMBERED_HEIGHT);
  await reportHeight(current, {height: 200, isPending: false});
  await vi.waitFor(() => expect(current.getBoundingClientRect().height).toBe(200));
  expect(
    readFrameHeight({
      kind: 'display',
      mode: 'read',
      page: window.location.pathname,
      cellName: 'sketch',
      columnWidth
    })
  ).toBe(200);
});

test('a drawn description replaces loading and is spoken once despite repeated size reports', async () => {
  announce('');
  const display = {...LIVE_FIGURE};
  const screen = await render(
    <DisplayFrame
      cellName="weather"
      sandboxOrigin={window.location.origin}
      display={display}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  const speech = recordLiveSpeech();
  onTestFinished(speech.stop);
  await expect.element(screen.getByTitle('Figure of cell weather')).toBeInTheDocument();
  const frame = screen.getByTitle('Figure of cell weather').element() as HTMLIFrameElement;
  await reportHeight(frame, {height: 24, isPending: true});
  await expect.element(screen.getByRole('figure', {name: 'Loading figure of cell weather'})).toBeVisible();
  expect(speech.read()).toEqual([]);
  const report = {height: 200, isPending: false, accessibleName: 'Rain above the valley'};
  await reportHeight(frame, report);
  await expect
    .element(screen.getByRole('figure', {name: 'Rain above the valley. Cell weather.'}))
    .toBeVisible();
  await expect.poll(() => speech.read()).toEqual(['Rain above the valley. Cell weather.']);
  await reportHeight(frame, {...report, height: 210});
  await settleViewport();
  expect(speech.read()).toEqual(['Rain above the valley. Cell weather.']);
  await screen.unmount();
  const remounted = await render(
    <DisplayFrame
      cellName="weather"
      sandboxOrigin={window.location.origin}
      display={display}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  await expect.element(remounted.getByTitle('Figure of cell weather')).toBeInTheDocument();
  const nextFrame = remounted.getByTitle('Figure of cell weather').element() as HTMLIFrameElement;
  await reportHeight(nextFrame, report);
  await settleViewport();
  expect(speech.read()).toEqual(['Rain above the valley. Cell weather.']);
});

test(
  'an offscreen live figure draws and announces its description without scrolling',
  async () => {
    announce('');
    window.scrollTo(0, 0);
    onTestFinished(() => window.scrollTo(0, 0));
    const screen = await render(
      <div style={{paddingTop: OFF_SCREEN_PX, paddingBottom: OFF_SCREEN_PX}}>
        <DisplayFrame
          cellName="rain"
          sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
          display={{...VALID_REPLACEMENT}}
          sizing={RECORDED_SIZING}
          picking={undefined}
          renderFoot={() => undefined}
        />
      </div>
    );
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    const frame = screen.getByTitle('Figure of cell rain');
    await expect
      .poll(() => commands.readViewFrame(frame.selector), {timeout: LOAD_TIMEOUT_MS})
      .toMatchObject({vegaRectCount: 2});
    const figure = screen.getByRole('figure', {name: 'bar chart of Rain by Day. Cell rain.'});
    await expect.element(figure).toBeInTheDocument();
    expect(figure.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    expect(window.scrollY).toBe(0);
    await expect.poll(() => speech.read()).toEqual(['bar chart of Rain by Day. Cell rain.']);
  },
  TEST_TIMEOUT_MS
);

test('a streamed figure reserves its box before its pending spinner can paint', async () => {
  const html = renderToString(
    <DisplayFrame
      cellName="streamed"
      sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
      display={{
        ...DEFERRED,
        native: {...NATIVE, eligibility: {isEligible: false, reason: 'responsive-layout'}}
      }}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={async () => VALID_REPLACEMENT}
      renderFoot={() => undefined}
    />
  );
  // A response chunk can end after the spinner, before the rest of the figure arrives.
  const firstChunk = html.slice(0, html.indexOf('</svg>') + '</svg>'.length);
  const screen = await render(<div dangerouslySetInnerHTML={{__html: html}} />);
  const reservedHeight = screen.getByRole('figure').element().getBoundingClientRect().height;
  await screen.rerender(<div dangerouslySetInnerHTML={{__html: firstChunk}} />);
  await expect.element(screen.getByRole('status')).toBeVisible();
  expect(screen.getByRole('figure').element().getBoundingClientRect().height).toBe(reservedHeight);
});

test('a figure keeps its first-paint box when its drawing becomes deferred', async () => {
  const paint = (display: Runtime.FigureValue | Runtime.DeferredFigure) => (
    <div
      dangerouslySetInnerHTML={{
        __html: renderToString(
          <DisplayFrame
            cellName="placeholder-transition"
            sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
            display={display}
            picking={undefined}
            onLoadFigure={async () => VALID_REPLACEMENT}
            renderFoot={() => undefined}
          />
        )
      }}
    />
  );
  const screen = await render(paint(LIVE_FIGURE));
  const before = screen.getByRole('figure').element().getBoundingClientRect().height;

  await screen.rerender(paint(DEFERRED));

  expect(screen.getByRole('figure').element().getBoundingClientRect().height).toBe(before);
});

test.each(['scroll', 'focus', 'request'] as const)(
  'a recorded stand-in defers its drawing until %s, then announces the completed figure',
  async admission => {
    announce('');
    window.scrollTo(0, 0);
    onTestFinished(() => window.scrollTo(0, 0));
    const load = vi.fn(async () => VALID_REPLACEMENT);
    const screen = await render(
      <div style={{paddingTop: OFF_SCREEN_PX, paddingBottom: OFF_SCREEN_PX}}>
        <DisplayFrame
          cellName="rain"
          sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
          display={{...DEFERRED}}
          sizing={RECORDED_SIZING}
          picking={undefined}
          onLoadFigure={load}
          renderFoot={() => undefined}
        />
      </div>
    );
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    await settleViewport();
    const standIn = screen.getByRole('figure', {name: 'Figure. Cell rain.'});
    await expect.element(standIn).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    expect(screen.getByTitle('Figure of cell rain').query()).toBeNull();
    const show = screen.getByRole('button', {name: 'Show figure'}).element() as HTMLButtonElement;
    if (admission === 'scroll') {
      standIn.element().scrollIntoView();
    } else if (admission === 'focus') {
      show.focus({preventScroll: true});
    } else {
      show.click();
    }
    const frame = screen.getByTitle('Figure of cell rain');
    await expect
      .poll(() => commands.readViewFrame(frame.selector), {timeout: LOAD_TIMEOUT_MS})
      .toMatchObject({vegaRectCount: 2});
    await expect
      .element(screen.getByRole('figure', {name: 'bar chart of Rain by Day. Cell rain.'}))
      .toBeInTheDocument();
    await expect.poll(() => speech.read()).toEqual(['bar chart of Rain by Day. Cell rain.']);
    if (admission !== 'scroll') {
      expect(window.scrollY).toBe(0);
    }
  },
  TEST_TIMEOUT_MS
);

test('an offscreen saved image supplies its description while its live drawing stays deferred', async () => {
  window.scrollTo(0, 0);
  const requestStart = Date.now();
  const screen = await render(
    <div style={{paddingTop: OFF_SCREEN_PX}}>
      <DisplayFrame
        cellName="saved"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={{
          ...DEFERRED,
          image: {hash: 'd'.repeat(64), description: 'Saved rainfall'},
          imageURL: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"><rect width="50" height="100"/></svg>')}`
        }}
        sizing={RECORDED_SIZING}
        picking={undefined}
        onLoadFigure={async () => VALID_REPLACEMENT}
        renderFoot={() => undefined}
      />
    </div>
  );
  await settleViewport();
  const figure = screen.getByRole('figure', {name: 'Saved rainfall'});
  await expect.element(figure).toBeInTheDocument();
  const image = figure.element().querySelector('img')!;
  await vi.waitFor(() => expect(image.naturalWidth).toBe(200));
  expect(figure.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  expect(await commands.readDisplayRequests(requestStart)).toEqual([]);
});

test('a later saved picture is fetched only as a reader nears it, into a box already its final size', async () => {
  window.scrollTo(0, 0);
  // A full timing buffer records nothing more, and earlier tests fill it.
  performance.clearResourceTimings();
  // A same-origin address that answers, unlike a data URL, which browsers never defer.
  const imageURL = `${location.origin}/later-picture-${crypto.randomUUID()}.svg`;
  const html = renderToString(
    <DisplayFrame
      cellName="later"
      sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
      display={{
        ...DEFERRED,
        native: {...NATIVE, layout: 'fixed'},
        image: {hash: 'd'.repeat(64), description: 'Saved week'},
        imageURL,
        imageLoading: 'lazy'
      }}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={async () => VALID_REPLACEMENT}
      renderFoot={() => undefined}
    />
  );
  const screen = await render(
    <div
      style={{paddingTop: OFF_SCREEN_PX, paddingBottom: OFF_SCREEN_PX}}
      dangerouslySetInnerHTML={{__html: html}}
    />
  );
  const figure = screen.container.querySelector('figure')!;
  await settleViewport();
  const first = figure.getBoundingClientRect();
  expect(first.height).toBeGreaterThan(0);
  expect(performance.getEntriesByName(imageURL)).toEqual([]);
  // Nor does the page head ask for it ahead of the scripts a first view needs.
  expect(html).not.toContain('rel="preload"');

  figure.scrollIntoView({block: 'center'});
  await vi.waitFor(() => expect(performance.getEntriesByName(imageURL)).toHaveLength(1));
  const shown = figure.getBoundingClientRect();
  expect([shown.width, shown.height]).toEqual([first.width, first.height]);
});

test('a recorded figure holds its recorded height over a taller one remembered from an older visit', async () => {
  localStorage.clear();
  // The page's own origin serves no display page, so this frame reports only when the test says so.
  const frame = () => (
    <DisplayFrame
      cellName="republished"
      sandboxOrigin={window.location.origin}
      display={DEFERRED}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={async () => VALID_REPLACEMENT}
      renderFoot={() => undefined}
    />
  );
  const first = await render(frame());
  const columnWidth = first.container.querySelector('figure')!.clientWidth;
  await first.unmount();
  const place = {
    kind: 'display',
    mode: 'read',
    page: window.location.pathname,
    cellName: 'republished',
    columnWidth
  } as const;
  rememberFrameHeight(place, OLDER_REMEMBERED_HEIGHT);

  const screen = await render(frame());
  const figure = screen.container.querySelector('figure')!;
  await expect.element(screen.getByTitle('Figure of cell republished')).toBeInTheDocument();
  await settleViewport();
  expect(figure.getBoundingClientRect().height).toBe(RECORDED_HEIGHT);

  await reportHeight(screen.getByTitle('Figure of cell republished').element() as HTMLIFrameElement, {
    height: RECORDED_HEIGHT,
    isPending: false
  });
  await vi.waitFor(() => expect(readFrameHeight(place)).toBe(RECORDED_HEIGHT));
  expect(figure.getBoundingClientRect().height).toBe(RECORDED_HEIGHT);
});

test.each(['missing', 'rejected'] as const)(
  'a %s recorded drawing reports a per-cell failure',
  async refusal => {
    const screen = await render(
      <DisplayFrame
        cellName="unloaded"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={DEFERRED}
        sizing={RECORDED_SIZING}
        picking={undefined}
        onLoadFigure={async () => {
          if (refusal === 'rejected') {
            throw new Error('Missing recorded bytes');
          }
          return undefined;
        }}
        renderFoot={() => undefined}
      />
    );
    await expect.element(screen.getByRole('alert')).toBeVisible();
    expect(screen.container.querySelector('[data-display-cell="unloaded"]')).toHaveAttribute(
      'data-display-state',
      'failed'
    );
  }
);

test('a silent frame ends its placeholder within thirty seconds', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <DisplayFrame
      cellName="silent"
      sandboxOrigin={window.location.origin}
      display={LIVE_FIGURE}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  await expect.element(screen.getByTitle('Figure of cell silent')).toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(29_999);
  expect(screen.getByRole('alert').query()).toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  await expect.element(screen.getByRole('alert')).toBeVisible();
  expect(screen.container.querySelector('[data-display-cell="silent"]')).toHaveAttribute(
    'data-display-state',
    'failed'
  );
  await userEvent.click(screen.getByRole('button', {name: 'Retry', exact: true}));
  const frame = screen.getByTitle('Figure of cell silent');
  await expect.element(frame).toBeInTheDocument();
  expect(screen.getByRole('alert').query()).toBeNull();
  await reportHeight(frame.element() as HTMLIFrameElement, {height: RECORDED_HEIGHT, isPending: false});
  await expect.element(screen.getByRole('figure')).toHaveAttribute('data-display-state', 'ready');
});

test('a pending frame keeps an area without growing its box, since a frame with none is throttled', async () => {
  const screen = await render(
    <DisplayFrame
      cellName="pending"
      sandboxOrigin={window.location.origin}
      display={LIVE_FIGURE}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  const frame = screen.getByTitle('Figure of cell pending');
  await expect.element(frame).toBeInTheDocument();
  const placeholder = screen.getByRole('button', {name: 'Drawing figure…'}).element().parentElement;
  if (placeholder === null) {
    throw new Error('The pending figure has no placeholder.');
  }
  const frameBox = frame.element().getBoundingClientRect();
  expect(frameBox.width).toBeGreaterThan(0);
  expect(frameBox.height).toBeGreaterThan(0);
  expect(screen.getByRole('figure').element().getBoundingClientRect().height).toBe(
    placeholder.getBoundingClientRect().height
  );
});

test('a slow native drawing replaces its timeout notice when it actually finishes', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const drawing = createDeferred<Runtime.FigureValue | undefined>();
  const screen = await render(
    <DisplayFrame
      cellName="slow-native"
      sandboxOrigin={`http://slow.localhost:${SANDBOX_PORT}`}
      display={{
        ...DEFERRED,
        native: {...NATIVE, layout: 'fixed', eligibility: {isEligible: false, reason: 'byte-budget'}}
      }}
      sizing={RECORDED_SIZING}
      picking={undefined}
      onLoadFigure={() => drawing.promise}
      renderFoot={() => undefined}
    />
  );
  const frame = screen.getByTitle('Figure of cell slow-native');
  await expect.element(frame).toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(30_000);
  await expect.element(screen.getByRole('alert')).toBeVisible();
  const figure = screen.container.querySelector('figure')!;
  const height = figure.getBoundingClientRect().height;
  drawing.resolve({kind: 'svg', markup: NATIVE_MARKUP});
  await waitForHeight(frame);
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  expect(figure).toHaveAttribute('data-display-state', 'ready');
  expect(figure.getBoundingClientRect().height).toBe(height);
});

test('library loading does not consume the thirty-second drawing deadline', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <DisplayFrame
      cellName="loading"
      sandboxOrigin={window.location.origin}
      display={LIVE_FIGURE}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  const frame = screen.getByTitle('Figure of cell loading');
  await expect.element(frame).toBeInTheDocument();
  await reportFrameMessage(frame.element() as HTMLIFrameElement, {
    type: 'display-progress',
    phase: 'loading'
  });
  await settleViewport();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(screen.getByRole('alert').query()).toBeNull();
  await reportFrameMessage(frame.element() as HTMLIFrameElement, {
    type: 'display-progress',
    phase: 'drawing'
  });
  await settleViewport();
  await vi.advanceTimersByTimeAsync(29_999);
  expect(screen.getByRole('alert').query()).toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  await expect.element(screen.getByRole('alert')).toBeVisible();
});

test('a known library failure keeps Retry after the drawing deadline passes', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <DisplayFrame
      cellName="retryable"
      sandboxOrigin={window.location.origin}
      display={LIVE_FIGURE}
      picking={undefined}
      renderFoot={() => undefined}
    />
  );
  await expect.element(screen.getByTitle('Figure of cell retryable')).toBeInTheDocument();
  const reloadDelayMs = 1500;
  for (const attempt of [0, 1]) {
    const frame = screen.getByTitle('Figure of cell retryable').element() as HTMLIFrameElement;
    await vi.waitFor(() => {
      expect(frame.contentDocument?.URL).toBe(frame.src);
      expect(frame.contentDocument?.readyState).toBe('complete');
    });
    const script = frame.contentDocument!.createElement('script');
    script.textContent = `parent.postMessage({channel: 'typerion-runtime', type: 'display-failed', failure: 'load'}, ${JSON.stringify(window.location.origin)})`;
    frame.contentDocument!.body.append(script);
    await settleViewport();
    if (attempt === 0) {
      await vi.advanceTimersByTimeAsync(reloadDelayMs);
      await expect.poll(() => screen.getByTitle('Figure of cell retryable').element()).not.toBe(frame);
    }
  }
  await expect.element(screen.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
  await vi.advanceTimersByTimeAsync(30_000);
  await expect.element(screen.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
});

test('a live figure in a deferred one’s place wins, and its drawing arriving late never shows', async () => {
  const drawing = createDeferred<Runtime.FigureValue | undefined>();
  const screen = await render(<DeferredThenLive load={() => drawing.promise} />);
  const frame = screen.getByTitle('Figure of cell raced');
  await expect.element(frame).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', {name: 'Show the live figure'}));
  await expect
    .poll(() => commands.readViewFrame(frame.selector), {timeout: LOAD_TIMEOUT_MS})
    .toMatchObject({bodyText: expect.stringContaining('Live figure')});
  drawing.resolve({...LIVE_FIGURE, markup: LIVE_FIGURE.markup.replace('Live figure', 'Recorded figure')});
  await drawing.promise;
  await settleViewport();

  expect(await commands.readViewFrame(frame.selector)).toMatchObject({
    bodyText: expect.stringContaining('Live figure')
  });
});

test.each(['before', 'after'] as const)(
  'focus %s a figure arrives admits it even when earlier output pushes its box off screen',
  async timing => {
    const screen = await render(<LateCellFigure focusTiming={timing} />);
    const run = screen.getByRole('button', {name: 'Run late chart'});
    await userEvent.click(run);
    await expect.element(run).toHaveFocus();
    const figure = screen.container.querySelector('figure')!;
    expect(figure.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    const frame = screen.getByTitle('Figure of cell late');
    await expect.element(frame).toBeInTheDocument();
    await expect
      .poll(() => commands.readViewFrame(frame.selector), {timeout: LOAD_TIMEOUT_MS})
      .toMatchObject({bodyText: expect.stringContaining('Original figure')});
    await expect.element(run).toHaveFocus();
  }
);

test('a figure keeps its final pending size through reports from an obsolete viewport', async () => {
  const widths = {current: 356, obsolete: 300};
  const heights = {current: 238, obsolete: 202};
  const display: Runtime.FigureValue = {
    kind: 'svg',
    markup: '<svg width="504pt" height="324pt" viewBox="0 0 504 324"><rect width="504" height="324"/></svg>'
  };
  const screen = await render(
    <div style={{width: widths.current}}>
      <DisplayFrame
        cellName="width-report"
        sandboxOrigin={window.location.origin}
        display={display}
        sizing={[{fromWidth: 0, height: heights.current, slope: 0}]}
        picking={undefined}
        renderFoot={() => undefined}
      />
    </div>
  );
  const frame = screen.getByTitle('Figure of cell width-report').element() as HTMLIFrameElement;
  const figure = frame.closest('figure')!;
  await expect.poll(() => figure.getBoundingClientRect().height).toBe(heights.current);
  await reportHeight(frame, {width: widths.obsolete, height: heights.obsolete, isPending: false});
  await settleViewport();
  expect(figure.getBoundingClientRect().height).toBe(heights.current);
  await expect.element(figure).toHaveAttribute('data-pending', 'true');

  await reportHeight(frame, {height: heights.current, isPending: false});
  await expect.element(figure).toHaveAttribute('data-pending', 'false');
  expect(figure.getBoundingClientRect().height).toBe(heights.current);
});

test('a figure drawn before its presentation activates replaces its pending form on activation', async () => {
  const draw = (phase: 'previous' | 'current') => (
    <DrawingDestinationProvider isActive={phase === 'current'}>
      <DisplayFrame
        cellName="prepared"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={LIVE_FIGURE}
        sizing={RECORDED_SIZING}
        picking={undefined}
        renderFoot={() => undefined}
      />
    </DrawingDestinationProvider>
  );
  const screen = await render(draw('previous'));
  const previous = screen.getByTitle('Previous figure of cell prepared');
  await expect
    .poll(() => commands.readViewFrame(previous.selector), {timeout: LOAD_TIMEOUT_MS})
    .toMatchObject({bodyText: expect.stringContaining('Live figure')});
  const frame = previous.element();
  const figure = frame.closest('figure')!;
  expect(getComputedStyle(frame).opacity).toBe('0');
  await screen.rerender(draw('current'));
  await expect.element(figure, {timeout: LOAD_TIMEOUT_MS}).toHaveAttribute('data-pending', 'false');
  await expect.element(screen.getByRole('button', {name: 'Drawing figure…'})).not.toBeInTheDocument();
  expect(getComputedStyle(frame).opacity).toBe('1');
});

test('a previous presentation keeps its final height when its retired frame reports late', async () => {
  const heights = {finished: 296, late: 202, next: 320};
  const surface = (phase: 'current' | 'previous') => (
    <DrawingDestinationProvider isActive={phase === 'current'}>
      <DisplayFrame
        cellName="handoff"
        sandboxOrigin={window.location.origin}
        display={VALID_REPLACEMENT}
        picking={undefined}
        renderFoot={() => undefined}
      />
    </DrawingDestinationProvider>
  );
  const screen = await render(surface('current'));
  const frame = screen.getByTitle('Figure of cell handoff').element() as HTMLIFrameElement;
  await reportHeight(frame, {height: heights.finished, isPending: false});
  await expect.poll(() => frame.getBoundingClientRect().height).toBe(heights.finished);

  await screen.rerender(surface('previous'));
  await reportHeight(frame, {height: heights.late, isPending: false});
  await settleViewport();
  expect(frame.getBoundingClientRect().height).toBe(heights.finished);

  await screen.rerender(surface('current'));
  await reportHeight(frame, {height: heights.next, isPending: false});
  await expect.poll(() => frame.getBoundingClientRect().height).toBe(heights.next);
});

test('a first-visit figure grows without moving the content above it', async () => {
  localStorage.clear();
  const screen = await render(
    <>
      <p>Above the figure</p>
      <DisplayFrame
        cellName="first-visit"
        sandboxOrigin={window.location.origin}
        display={VALID_REPLACEMENT}
        picking={undefined}
        renderFoot={() => undefined}
      />
    </>
  );
  const anchor = screen.getByText('Above the figure').element();
  const before = anchor.getBoundingClientRect().toJSON();
  const frame = screen.getByTitle('Figure of cell first-visit');
  await expect.element(frame).toBeInTheDocument();
  await reportHeight(frame.element() as HTMLIFrameElement, {height: 500, isPending: false});
  await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBe(500));
  expect(anchor.getBoundingClientRect().toJSON()).toEqual(before);
});

test('an unchanged figure result keeps the existing drawing’s Reset zoom', async () => {
  const screen = await render(<ReusableFigure />);
  await expect.element(screen.getByTitle('Figure of cell reused')).toBeInTheDocument();
  const frame = screen.getByTitle('Figure of cell reused').element() as HTMLIFrameElement;
  await vi.waitFor(() => {
    expect(frame.contentDocument?.URL).toBe(frame.src);
    expect(frame.contentDocument?.readyState).toBe('complete');
  });
  const document = frame.contentDocument;
  if (document === null) {
    throw new Error('The same-origin report frame has no document.');
  }
  const script = document.createElement('script');
  const message = JSON.stringify(ZOOM_REPORT);
  script.textContent = `parent.postMessage(${message}, ${JSON.stringify(window.location.origin)})`;
  document.body.append(script);
  const reset = screen.getByRole('button', {name: 'Reset zoom', exact: true});
  await expect.element(reset).toBeVisible();

  await userEvent.click(screen.getByRole('button', {name: 'Reuse the same figure', exact: true}));

  expect(screen.getByTitle('Figure of cell reused').element()).toBe(frame);
  await expect.element(reset).toBeVisible();
});

test('a new figure with a reused chart ID never inherits the previous runtime’s redraw', async () => {
  const screen = await render(<ReplacedZoomFigure />);
  const frame = screen.getByTitle('Figure of cell zoom');
  await expect
    .poll(() => commands.readViewFrame(frame.selector))
    .toMatchObject({
      bodyText: expect.stringContaining('Original figure')
    });
  await userEvent.click(frame);
  await userEvent.keyboard('+');
  await expect
    .poll(() => commands.readViewFrame(frame.selector))
    .toMatchObject({
      bodyText: expect.stringContaining('Zoomed figure')
    });

  await userEvent.click(screen.getByRole('button', {name: 'Replace the figure', exact: true}));

  await expect
    .poll(() => commands.readViewFrame(frame.selector))
    .toMatchObject({
      bodyText: expect.stringContaining('Replacement figure')
    });
});

test(
  'an authored figure description wins over generated chart names',
  async () => {
    const figures: readonly Runtime.FigureValue[] = [
      {
        kind: 'svg',
        markup:
          '<svg viewBox="0 0 100 100"><desc>Rain above the valley</desc><circle cx="50" cy="50" r="20"/></svg>'
      },
      {
        kind: 'vega-lite',
        specJson: JSON.stringify({
          description: 'Rain above the valley',
          title: 'Weather',
          data: {values: [{x: 1, y: 2}]},
          mark: 'point',
          encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}}
        })
      },
      {
        kind: 'plotly',
        plotlyVersion: '4.1.1',
        alt: 'Rain above the valley',
        figureJson: JSON.stringify({data: [{x: [1, 2], y: [2, 3]}], layout: {title: {text: 'Weather'}}})
      }
    ];
    for (const display of figures) {
      const screen = await render(
        <DisplayFrame
          cellName="weather"
          sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
          display={display}
          picking={undefined}
          renderFoot={() => undefined}
        />
      );
      await expect
        .element(screen.getByRole('figure', {name: 'Rain above the valley. Cell weather.'}), {
          timeout: LOAD_TIMEOUT_MS
        })
        .toBeInTheDocument();
      await screen.unmount();
    }
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** Waits until the frame has grown to the figure it draws. */
async function waitForHeight(frame: Locator): Promise<void> {
  await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBeGreaterThan(50), {
    timeout: LOAD_TIMEOUT_MS
  });
}

function LateCellFigure({focusTiming}: {focusTiming: 'before' | 'after'}) {
  const [isReady, setIsReady] = useState(focusTiming === 'after');
  return (
    <section data-cell="late">
      <Button onPress={() => setIsReady(true)}>Run late chart</Button>
      {isReady && (
        <div style={{paddingTop: OFF_SCREEN_PX}}>
          <DisplayFrame
            cellName="late"
            sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
            display={ZOOM_FIGURE}
            picking={undefined}
            renderFoot={() => undefined}
          />
        </div>
      )}
    </section>
  );
}

function DeferredThenLive({load}: {load: () => Promise<Runtime.FigureValue | undefined>}) {
  const [display, setDisplay] = useState<Runtime.FigureValue | Runtime.DeferredFigure>(DEFERRED);
  return (
    <>
      <Button onPress={() => setDisplay(LIVE_FIGURE)}>Show the live figure</Button>
      <DisplayFrame
        cellName="raced"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={display}
        sizing={RECORDED_SIZING}
        picking={undefined}
        onLoadFigure={load}
        renderFoot={() => undefined}
      />
    </>
  );
}

function ReplaceableFigure() {
  const [display, setDisplay] = useState(BAD_REPLACEMENT);
  return (
    <>
      <Button onPress={() => setDisplay(VALID_REPLACEMENT)}>Show replacement chart</Button>
      <DisplayFrame
        cellName="replacement"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={display}
        picking={undefined}
        renderFoot={() => undefined}
      />
    </>
  );
}

function ReusableFigure() {
  const [display, setDisplay] = useState<Runtime.FigureValue>(VALID_REPLACEMENT);
  return (
    <>
      <Button onPress={() => setDisplay(current => ({...current}))}>Reuse the same figure</Button>
      <DisplayFrame
        cellName="reused"
        sandboxOrigin={window.location.origin}
        display={display}
        picking={undefined}
        renderFoot={zoom => (zoom.isZoomed ? <Button onPress={zoom.reset}>Reset zoom</Button> : undefined)}
      />
    </>
  );
}

function ReplacedZoomFigure() {
  const [display, setDisplay] = useState<Runtime.FigureValue>(ZOOM_FIGURE);
  return (
    <>
      <Button
        onPress={() =>
          setDisplay({
            ...ZOOM_FIGURE,
            markup: ZOOM_FIGURE.markup.replace('Original figure', 'Replacement figure')
          })
        }
      >
        Replace the figure
      </Button>
      <DisplayFrame
        cellName="zoom"
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        display={display}
        picking={undefined}
        onRedrawChart={redrawZoomFigure}
        renderFoot={() => undefined}
      />
    </>
  );
}

async function redrawZoomFigure(): Promise<Runtime.ChartRedraw> {
  return ZOOM_REDRAW;
}

/** @sideEffect Waits for native intersection delivery after layout. */
async function settleViewport(): Promise<void> {
  const {promise, resolve} = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  await promise;
}

/** @sideEffect Sends a native height message from the same-origin report frame. */
async function reportHeight(
  frame: HTMLIFrameElement,
  report: {height: number; width?: number; isPending: boolean; accessibleName?: string}
): Promise<void> {
  await reportFrameMessage(frame, {type: 'view-size', ...report});
}

/** @sideEffect Posts a trusted report from the same-origin frame. */
async function reportFrameMessage(
  frame: HTMLIFrameElement,
  report:
    | {type: 'view-size'; height: number; width?: number; isPending: boolean; accessibleName?: string}
    | {type: 'display-progress'; phase: 'loading' | 'drawing'}
): Promise<void> {
  await vi.waitFor(() => {
    expect(frame.contentDocument?.URL).toBe(frame.src);
    expect(frame.contentDocument?.readyState).toBe('complete');
  });
  const document = frame.contentDocument!;
  const script = document.createElement('script');
  script.textContent = `parent.postMessage(${JSON.stringify({
    channel: 'typerion-runtime',
    ...(report.type === 'view-size' ? {width: frame.clientWidth} : {}),
    ...report
  })}, ${JSON.stringify(window.location.origin)})`;
  document.body.append(script);
}
