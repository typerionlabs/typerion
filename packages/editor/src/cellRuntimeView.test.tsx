import '#/index.css';
import type {FigureValue} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {computeFigure} from '#/cellRuntimeView.tsx';
import {IDLE_RUN} from '#/runStates.ts';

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
