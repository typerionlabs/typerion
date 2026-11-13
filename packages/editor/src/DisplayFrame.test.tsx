import '#/index.css';
import type * as Runtime from '@typerionlabs/runtime';
import {Button} from '@typerionlabs/ui';
import {useState} from 'react';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {DisplayFrame} from '#/DisplayFrame.tsx';
import {rememberFrameHeight} from '#/lib/frameHeights.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

/** Each figure the page posts into a frame, so a test can see it drawn again. */
const shown = vi.hoisted(() => [] as {readonly theme: string; readonly keys: readonly string[]}[]);

vi.mock('@typerionlabs/runtime', async original => {
  const actual = await original<typeof Runtime>();
  return {
    ...actual,
    showDisplay: (...args: Parameters<typeof actual.showDisplay>) => {
      shown.push({theme: args[3], keys: Object.keys(args[2])});
      actual.showDisplay(...args);
    }
  };
});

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

/*
 * Tests.
 */

afterEach(() => {
  document.documentElement.classList.remove('dark');
});

test(
  'an SVG and a Vega-Lite chart each draw in a frame as tall as the figure, and draw again in a new theme',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell rain'}));

    await waitForHeight(screen.getByTitle('Figure of cell sketch'));
    await waitForHeight(screen.getByTitle('Figure of cell rain'));
    document.documentElement.classList.add('dark');
    await vi.waitFor(() => expect(shown.at(-1)?.theme).toBe('dark'));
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
    await vi.waitFor(
      () => {
        const frame = replacement.element() as HTMLIFrameElement;
        const nativeDocument = frame.contentDocument;
        const bars = nativeDocument?.querySelectorAll('svg .mark-rect.role-mark path').length ?? 0;
        const state = {
          src: frame.getAttribute('src'),
          documentUrl: nativeDocument?.URL,
          readyState: nativeDocument?.readyState,
          height: frame.getBoundingClientRect().height
        };
        expect(bars, JSON.stringify(state)).toBe(2);
      },
      {timeout: LOAD_TIMEOUT_MS}
    );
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

test('a figure backed by its plotted values posts its drawing alone to its frame', async () => {
  shown.length = 0;
  await render(
    <DisplayFrame
      cellName="plot"
      sandboxOrigin={window.location.origin}
      display={{
        kind: 'svg',
        markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
        data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 1, tableId: 4}
      }}
      picking={undefined}
    />
  );

  await vi.waitFor(() => expect(shown.length).toBeGreaterThan(0));
  expect(shown.flatMap(post => post.keys)).not.toContain('data');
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
        sandboxOrigin={window.location.origin}
        display={display}
        picking={undefined}
      />
    </>
  );
}
