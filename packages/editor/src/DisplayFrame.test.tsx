import '#/index.css';
import type * as Runtime from '@typerionlabs/runtime';
import {Button} from '@typerionlabs/ui';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {DisplayFrame} from '#/DisplayFrame.tsx';
import {rememberFrameHeight} from '#/lib/frameHeights.ts';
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

test(
  'an SVG and a Vega-Lite chart each draw in a frame as tall as the figure',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell rain'}));

    await waitForHeight(screen.getByTitle('Figure of cell sketch'));
    await waitForHeight(screen.getByTitle('Figure of cell rain'));
  },
  TEST_TIMEOUT_MS
);

test(
  'a chart its library throws drawing says so',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell broken'}));

    await expect
      .element(screen.getByText('The chart couldn’t be drawn.'), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'a new native figure draws and reports its height after the previous figure fails drawing',
  async () => {
    const screen = await render(<ReplaceableFigure />);
    await expect
      .element(screen.getByText('The chart couldn’t be drawn.'), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();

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
  await expect.element(second.getByText('Loading the figure…')).toBeVisible();
  await vi.waitFor(() => expect(figure?.getBoundingClientRect().height).toBe(333));
  expect(second.getByTitle('Figure of cell sketch').element().getBoundingClientRect().height).toBe(333);
});

test('an unchanged figure result keeps the existing drawing’s Reset zoom', async () => {
  const screen = await render(<ReusableFigure />);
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

/*
 * Helpers.
 */

/** Waits until the frame has grown to the figure it draws. */
async function waitForHeight(frame: Locator): Promise<void> {
  await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBeGreaterThan(50), {
    timeout: LOAD_TIMEOUT_MS
  });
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
