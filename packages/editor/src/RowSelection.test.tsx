import '#/index.css';
import type {TableMatch} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import type {PickOutcome} from '#/DataTable.tsx';
import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

/*
 * Constants.
 */

const TEST_TIMEOUT_MS = 60_000;
const LOAD_TIMEOUT_MS = 30_000;

/*
 * Tests.
 */

test(
  "the header's box over some rows reads as mixed and lets them go",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 8, 'many')} onQuery={runtime.onQuery} />
    );
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p02'}), {force: true});

    const header = screen.getByRole('checkbox', {name: 'Deselect all rows'});
    await expect.element(header).toBePartiallyChecked();
    await userEvent.click(header, {force: true});

    await expect.element(screen.getByRole('checkbox', {name: 'Select all rows'})).not.toBeChecked();
    await expect.element(screen.getByRole('checkbox', {name: 'Select p02'})).not.toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'a row click replaces a single pick, and clicking the picked row keeps it',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 4, 'one')} onQuery={runtime.onQuery} />
    );

    await userEvent.click(screen.getByRole('cell', {name: '2', exact: true}));

    await expect.element(screen.getByRole('radio', {name: 'Select p02'})).toBeChecked();
    await expect.element(screen.getByRole('radiogroup')).toBeInTheDocument();
    await expect.element(screen.getByText(/^1 selected\.?$/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('cell', {name: '2', exact: true}));
    await expect.element(screen.getByRole('radio', {name: 'Select p02'})).toBeChecked();
    await userEvent.click(screen.getByRole('cell', {name: '3', exact: true}));
    await expect.element(screen.getByRole('radio', {name: 'Select p03'})).toBeChecked();
    await expect.element(screen.getByRole('radio', {name: 'Select p02'})).not.toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'picks the runtime refuses stay unpicked, and the footer says why, beside the dropped ones',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness
        table={runtime.display(1, 8, 'many')}
        onQuery={runtime.onQuery}
        initialPicks={{rowIds: ['p01'], revision: 1, dropped: 1}}
        onRuntimePick={() => 'refused'}
      />
    );
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /1 selected\. 1 selected row is no longer in the table\./);

    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p02'}), {force: true});

    await waitForText(table, /Too many rows to pick at once\. Narrow the filter first\./);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p02'})).not.toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'a Shift that began another key never reaches a later pick that comes without its own press',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 8, 'many')} onQuery={runtime.onQuery} />
    );
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p01'}), {force: true});
    await waitForText(table, /1 selected/);

    const body = table.element().querySelector('tbody');
    body?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true}));
    // A screen reader's click, which comes with no pointer down or key of its own.
    (screen.getByRole('checkbox', {name: 'Select p04'}).element() as HTMLInputElement).click();

    await waitForText(table, /2 selected/);
  },
  TEST_TIMEOUT_MS
);

test(
  'a table of one pick keeps a tab stop on a page that doesn’t show the pick',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 23, 'one')} onQuery={runtime.onQuery} />
    );
    await userEvent.click(screen.getByRole('radio', {name: 'Select p02'}), {force: true});
    await expect.element(screen.getByRole('radio', {name: 'Select p02'})).toBeChecked();

    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await expect.element(screen.getByRole('radio', {name: 'Select p10'})).toBeInTheDocument();

    // The header's last control, the last column's options, comes just before the rows.
    (screen.getByRole('button', {name: 'Options for column mass'}).element() as HTMLElement).focus();
    await userEvent.keyboard('{Tab}');

    expect(document.activeElement?.getAttribute('type')).toBe('radio');
  },
  TEST_TIMEOUT_MS
);

test(
  'the header selects by filter even when the runtime omits the capped identity list',
  async () => {
    const runtime = createFakeRuntime();
    const onMatch = vi.fn<(match: TableMatch) => PickOutcome>(() => 'sent');
    const screen = await render(
      <TableHarness
        table={runtime.display(1, 23, 'many')}
        onQuery={runtime.onQuery}
        onRuntimeMatch={onMatch}
      />
    );
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    const header = screen.getByRole('checkbox', {name: 'Select all rows'});

    await userEvent.fill(screen.getByRole('searchbox'), 'zzz');
    await waitForText(table, /No rows match\./);
    await expect.element(header).toBeDisabled();
    runtime.dropRowIds();
    await userEvent.fill(screen.getByRole('searchbox'), 'p');

    await waitForText(table, /Rows 1–10 of 23\./);
    await expect.element(header).toBeEnabled();
    await userEvent.click(header, {force: true});
    expect(onMatch).toHaveBeenCalledWith({search: 'p', filters: [], exceptRowIds: []});
  },
  TEST_TIMEOUT_MS
);

test('fine table picks keep only their glyph and existing cell padding in the layout', async () => {
  const runtime = createFakeRuntime();
  const screen = await render(
    <TableHarness table={runtime.display(1, 3, 'many')} onQuery={runtime.onQuery} />
  );
  const input = screen.getByRole('checkbox', {name: 'Select p00'}).element();
  const label = input.closest('label');
  const cell = input.closest('td');
  const glyph = label?.querySelector('.ty-checkbox__box');
  if (label === null || cell === null || glyph === null || glyph === undefined) {
    throw new Error('The table pick has no label, cell or glyph.');
  }
  const box = glyph.getBoundingClientRect();
  const padding = getComputedStyle(cell);
  expect(label.getBoundingClientRect().width).toBe(box.width);
  expect(label.getBoundingClientRect().height).toBe(box.height);
  expect(cell.getBoundingClientRect().width).toBeCloseTo(
    box.width + Number.parseFloat(padding.paddingInlineStart) + Number.parseFloat(padding.paddingInlineEnd),
    2
  );
});

/*
 * Helpers.
 */

async function waitForText(locator: Locator, pattern: RegExp): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout: LOAD_TIMEOUT_MS});
}
