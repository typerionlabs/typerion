import '#/index.css';
import type {FigureValue} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {computeFigure, computeViewFrame, ConsoleLogList} from '#/cellRuntimeView.tsx';
import {readCopiedCellSizing, rememberCopiedCellSizing} from '#/lib/copiedSizing.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';

/*
 * Constants.
 */

const PLOTTED: FigureValue = {
  kind: 'svg',
  markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="3"/></svg>',
  data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 1, tableId: 4}
};

/*
 * Tests.
 */

test("an SVG chart backed by its plotted values offers its data, as a Vega chart's does", async () => {
  const screen = await render(
    computeFigure(
      {name: 'plot', language: 'ts', source: ''},
      IDLE_RUN,
      window.location.origin,
      PLOTTED,
      {
        onQueryTable: vi.fn(async () => undefined),
        onRedrawChart: vi.fn(async () => undefined),
        onPickRows: vi.fn(() => 'refused' as const),
        onMatchRows: vi.fn(() => 'refused' as const),
        onControlChange: vi.fn()
      },
      undefined
    )
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await expect.element(screen.getByRole('cell', {name: '3'})).toBeVisible();
});

test.each([
  ['data', '1.618033988749895'],
  ['ts', '1.61803']
] as const)('%s tables keep the precision their source requires', async (language, expected) => {
  const screen = await render(
    computeFigure(
      {name: 'values', language, source: ''},
      {
        ...IDLE_RUN,
        display: {
          kind: 'table',
          columns: [{name: 'value', align: 'end'}],
          rows: [['1.618033988749895']],
          rowCount: 1,
          tableId: 0
        }
      },
      window.location.origin,
      undefined,
      {
        onQueryTable: vi.fn(async () => undefined),
        onRedrawChart: vi.fn(async () => undefined),
        onPickRows: vi.fn(() => 'refused' as const),
        onMatchRows: vi.fn(() => 'refused' as const),
        onControlChange: vi.fn()
      },
      undefined
    )
  );
  await expect.element(screen.getByRole('cell')).toHaveTextContent(expected);
});

test('a console past its cap counts the lines it left out in groups of thousands', async () => {
  const screen = await render(
    <ConsoleLogList run={{...IDLE_RUN, logs: [{level: 'log', text: 'last'}], omittedLogs: 99_501}} />
  );
  await expect.element(screen.getByRole('listitem').first()).toHaveTextContent('… 99,501 earlier lines');
});

test('a copied custom view reserves its recorded drawing before its first run', async () => {
  const cell = {name: 'copied-view', language: 'ts', source: 'draw()', shell: {html: '', css: ''}} as const;
  const sandboxOrigin = `http://copied-view.localhost:${SANDBOX_PORT}`;
  const height = 240;
  rememberCopiedCellSizing(sandboxOrigin, cell, {view: [{fromWidth: 0, height, slope: 0}]});
  const screen = await render(
    computeViewFrame(cell, IDLE_RUN, sandboxOrigin, 0, 'run-hint', readCopiedCellSizing(sandboxOrigin, cell))
  );
  const picture = screen.container.querySelector('[data-output-card]')!;
  expect(picture.getBoundingClientRect().height).toBe(height);
});

test('a lost view stops claiming to load while its body is held idle', async () => {
  const draw = (run: CellRun) =>
    computeViewFrame(
      {name: 'lost', language: 'ts', source: '', shell: {html: '', css: ''}},
      run,
      `http://views.localhost:${SANDBOX_PORT}`,
      0,
      'loading',
      undefined
    );
  const screen = await render(draw({...IDLE_RUN, status: 'running'}));
  await expect.element(screen.getByRole('status', {name: 'Loading the view…'})).toBeVisible();
  await screen.rerender(draw({...IDLE_RUN, error: 'The frame stopped answering.'}));
  await expect.element(screen.getByRole('status', {name: 'Loading the view…'})).not.toBeInTheDocument();
});

test.each([
  {logs: [{level: 'log' as const, text: 'A console result'}]},
  {caption: 'A caption'},
  {readout: 'A readout'},
  {legend: [{ink: 'blue' as const, label: 'A legend'}]},
  {exports: [{name: 'answer', preview: '42'}]},
  {completedRevision: 1}
])('a view with committed output never overlays the run hint: %j', async output => {
  const screen = await render(
    computeViewFrame(
      {name: 'drawn', language: 'ts', source: '', shell: {html: '', css: ''}},
      {...IDLE_RUN, status: 'finished', ...output},
      `http://views.localhost:${SANDBOX_PORT}`,
      0,
      'run-hint',
      undefined
    )
  );
  await expect.element(screen.getByText(/^Run or /)).not.toBeInTheDocument();
});
