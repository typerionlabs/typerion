import '#/index.css';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import type * as ColumnPanelModule from '#/ColumnPanel.tsx';
import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

/*
 * Constants.
 */

const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/ColumnPanel.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof ColumnPanelModule>(), 'ColumnPanel')
);

/*
 * Tests.
 */

test("a column's options whose code is gone stay closed, say so, and open on the next press", async () => {
  const reports = countLateCodeReports();
  const runtime = createFakeRuntime();
  const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
  const table = screen.getByRole('group', {name: 'Table of cell planets'});
  const options = table.getByRole('button', {name: 'Options for column name'});

  await options.click();

  await expect.poll(() => reports.count).toBe(1);
  await expect.element(options).toHaveAttribute('aria-expanded', 'false');
  await expect.element(table.getByRole('button', {name: 'name', exact: true})).toBeVisible();
  await expect.element(table.getByRole('textbox', {name: 'Contains'})).not.toBeInTheDocument();

  chunk.isGone = false;
  await options.click();

  await expect.element(table.getByRole('textbox', {name: 'Contains'})).toBeVisible();
  expect(reports.count).toBe(1);
});
