import '#/index.css';
import type {FigureValue} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {computeFigure, computeViewFrame, ConsoleLogList} from '#/cellRuntimeView.tsx';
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
    computeFigure('plot', IDLE_RUN, window.location.origin, PLOTTED, {
      onQueryTable: vi.fn(async () => undefined),
      onRedrawChart: vi.fn(async () => undefined),
      onPickRows: vi.fn(() => 'refused' as const),
      onMatchRows: vi.fn(() => 'refused' as const),
      onControlChange: vi.fn()
    })
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await expect.element(screen.getByRole('cell', {name: '3'})).toBeVisible();
});

test('a console past its cap counts the lines it left out in groups of thousands', async () => {
  const screen = await render(
    <ConsoleLogList run={{...IDLE_RUN, logs: [{level: 'log', text: 'last'}], omittedLogs: 99_501}} />
  );
  await expect.element(screen.getByRole('listitem').first()).toHaveTextContent('… 99,501 earlier lines');
});

test('a lost view stops claiming to load while its body is held idle', async () => {
  const draw = (run: CellRun) =>
    computeViewFrame(
      {name: 'lost', language: 'ts', source: '', shell: {html: '', css: ''}},
      run,
      `http://views.localhost:${SANDBOX_PORT}`,
      0,
      'loading'
    )?.(undefined);
  const screen = await render(draw({...IDLE_RUN, status: 'running'}));
  await expect.element(screen.getByText('Loading the view…')).toBeVisible();
  await screen.rerender(draw({...IDLE_RUN, error: 'The frame stopped answering.'}));
  await expect.element(screen.getByText('Loading the view…')).not.toBeInTheDocument();
});
