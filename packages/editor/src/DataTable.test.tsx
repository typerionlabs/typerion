import '#/index.css';
import type {TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import axe from 'axe-core';
import {act, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome, TableDisplay} from '#/DataTable.tsx';
import type {TablePicks} from '#/runStates.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Types.
 */

/** A runtime that answers from rows it holds, and can hold its answers back until released. */
type FakeRuntime = {
  readonly display: (tableId: number, rowCount: number, mode?: 'one' | 'many') => TableDisplay;
  readonly onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  readonly queries: TableQuery[];
  readonly hold: () => void;
  /** Answers without the kept rows' identities, as the runtime does past its cap on them. */
  readonly dropRowIds: () => void;
  readonly release: () => void;
};

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Planets'
summary: ''
---

\`\`\`ts {#planets}
import {table} from 'typerion:view';

const rows = Array.from({length: 23}, (_, index) => ({name: \`p\${String(index).padStart(2, '0')}\`, mass: index}));
export const picked = table(rows, {select: 'many', key: 'name'});
\`\`\`

\`\`\`ts {#reader}
import {picked} from 'cell:planets';

export const count = picked.get().length;
\`\`\`
`;

const LARGE_NOTEBOOK = NOTEBOOK.replace('length: 23', 'length: 20_002').replace(
  'mass: index}',
  "mass: index, parity: index % 2 === 0 ? 'even' : 'odd'}"
);

const BLANK_HEADER_NOTEBOOK = `---
typerion: 1
title: Blank output headers
summary: ''
---

\`\`\`ts {#observations}
import {table} from 'typerion:view';

table([
  {'': 'cedar', '   ': 20, name: 'milo', tag: 'west'},
  {'': 'birch', '   ': 30, name: 'nora', tag: 'east'},
  {'': 'ash', '   ': 10, name: 'ari', tag: 'north'}
]);
\`\`\`
`;

const LOAD_TIMEOUT_MS = 30_000;

const NO_PICKS: TablePicks = {rowIds: [], revision: 0, dropped: 0};

const COLUMNS: TableDisplay['columns'] = [
  {name: 'name', align: 'start'},
  {name: 'mass', align: 'end'}
];

/** As many columns as a phone can't show at once. */
const WIDE_COLUMNS: TableDisplay['columns'] = ['name', 'mass', 'radius', 'moons', 'year', 'kind'].map(
  name => ({
    name,
    align: 'start' as const
  })
);

const TEST_TIMEOUT_MS = 60_000;

/** The rows a display brings with it, as the runtime's first page. */
const FIRST_ROWS = 10;

const PHONE_WIDTH = 390;

const PHONE_HEIGHT = 844;

const DESKTOP_WIDTH = 1280;

/** A coarse pointer's minimum press area. */
const TOUCH_TARGET_PX = 44;

/** A sort button's one-line height, `control.sm`. */
const SORT_BUTTON_HEIGHT_PX = 28;

/** Longer than a phone's column, with a long word in it. */
const LONG_COLUMN = 'distance from the sun in kilometres';

/** A whole-pixel inset keeps hit testing from rounding onto the neighbouring target. */
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

test(
  'a search, an order and a page each ask the runtime for that page of the whole table',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await runPlanets(screen.getByRole);
    const footer = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(footer, /Rows 1–10 of 23\./);

    await userEvent.click(screen.getByRole('button', {name: 'mass'}));
    await userEvent.click(screen.getByRole('button', {name: 'mass'}));
    await waitForText(footer, /p22/);
    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await waitForText(footer, /Rows 11–20 of 23\./);

    await userEvent.fill(screen.getByRole('searchbox', {name: 'Search Table of cell planets'}), 'p2');

    await waitForText(footer, /3 rows \(23 in all\)\./);
  },
  TEST_TIMEOUT_MS
);

test(
  'a single-selection table has an accessible header for its pick column',
  async () => {
    const source = NOTEBOOK.replace("select: 'many'", "select: 'one'").replace(
      'picked.get().length',
      'picked.get()?.name'
    );
    const screen = await renderRunnablePage(source);
    await runPlanets(screen.getByRole);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /Rows 1–10 of 23\./);
    await expect.element(table.getByRole('radio', {name: 'Select p02'})).toBeInTheDocument();

    expect((await axe.run(table.element())).violations).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'blank output-table headers retain raw-key sorting and filtering with accessible labels',
  async () => {
    const screen = await renderRunnablePage(BLANK_HEADER_NOTEBOOK);
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell observations'}));
    const table = screen.getByRole('group', {name: 'Table of cell observations'});
    const originalRows = [
      ['cedar', '20', 'milo', 'west'],
      ['birch', '30', 'nora', 'east'],
      ['ash', '10', 'ari', 'north']
    ];
    const rows = () =>
      [...table.element().querySelectorAll('tbody tr')].map(row =>
        [...row.querySelectorAll('td')].map(cell => cell.textContent)
      );
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(originalRows);
    const headers = table.element().querySelectorAll<HTMLTableCellElement>('thead th');
    const emptyHeader = headers[0];
    const whitespaceHeader = headers[1];
    if (emptyHeader === undefined || whitespaceHeader === undefined) {
      throw new Error('The actual output table did not render both blank-name columns.');
    }
    const sortButton = (column: number) => {
      const button = headers[column]?.querySelector('button');
      if (button === undefined || button === null) {
        throw new Error(`The output header at column ${column} has no native sort button.`);
      }
      return button;
    };
    const emptySort = sortButton(0);
    const whitespaceSort = sortButton(1);
    const emptyLabel = emptySort.getAttribute('aria-label') ?? emptySort.textContent?.trim() ?? '';
    const whitespaceLabel =
      whitespaceSort.getAttribute('aria-label') ?? whitespaceSort.textContent?.trim() ?? '';
    const initialAxe = await axe.run(table.element());
    await userEvent.click(emptySort);
    await expect
      .poll(rows, {timeout: LOAD_TIMEOUT_MS})
      .toEqual([originalRows[2], originalRows[1], originalRows[0]]);
    await userEvent.click(whitespaceSort);
    await expect
      .poll(rows, {timeout: LOAD_TIMEOUT_MS})
      .toEqual([originalRows[2], originalRows[0], originalRows[1]]);
    await userEvent.keyboard('{Enter}');
    const descendingRows = [originalRows[1], originalRows[0], originalRows[2]];
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    await userEvent.click(table.getByRole('button', {name: 'Filter', exact: true}));
    const filters = screen.getByRole('dialog', {name: "Filter the table's rows"});
    await expect.element(filters).toBeVisible();
    const filterAxe = await axe.run(filters.element());
    const rangeLegend = filters.element().querySelector('legend')?.textContent?.trim();
    await userEvent.fill(filters.getByRole('textbox', {name: 'At least', exact: true}), '20');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([originalRows[1], originalRows[0]]);
    const rangeMarker = table.getByRole('list', {name: 'Filters'});
    const rangeDescription = rangeMarker.element().textContent;
    const rangeRemoval = rangeMarker.getByRole('button').element().getAttribute('aria-label');
    await userEvent.click(rangeMarker.getByRole('button'));
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    await userEvent.click(table.getByRole('button', {name: 'Filter', exact: true}));
    await userEvent.fill(filters.getByRole('textbox', {name: emptyLabel, exact: true}), 'ir');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([originalRows[1]]);
    const textMarker = table.getByRole('list', {name: 'Filters'});
    const textDescription = textMarker.element().textContent;
    const textRemoval = textMarker.getByRole('button').element().getAttribute('aria-label');
    await userEvent.click(textMarker.getByRole('button'));
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    await userEvent.click(table.getByRole('button', {name: 'Filter', exact: true}));
    await userEvent.fill(filters.getByRole('textbox', {name: 'name', exact: true}), 'milo');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([originalRows[0]]);
    expect(
      initialAxe.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))
    ).toEqual([]);
    expect(
      filterAxe.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))
    ).toEqual([]);
    await expect.element(emptySort).toHaveAccessibleName(/\S/);
    await expect.element(whitespaceSort).toHaveAccessibleName(/\S/);
    await expect.element(emptyHeader).toHaveAccessibleName(emptyLabel);
    await expect.element(whitespaceHeader).toHaveAccessibleName(whitespaceLabel);
    await expect.element(sortButton(2)).toHaveAccessibleName('name');
    expect(emptyLabel).not.toBe(whitespaceLabel);
    expect(rangeLegend).toBe(whitespaceLabel);
    expect(rangeDescription).toContain(whitespaceLabel);
    expect(rangeRemoval).toContain(whitespaceLabel);
    expect(textDescription).toContain(emptyLabel);
    expect(textRemoval).toContain(emptyLabel);
  },
  TEST_TIMEOUT_MS
);

test(
  'blank output-table labels do not alias an authored column name',
  async () => {
    const screen = await renderRunnablePage(BLANK_HEADER_NOTEBOOK.replaceAll('tag:', "'Column 1':"));
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell observations'}));
    const table = screen.getByRole('group', {name: 'Table of cell observations'});
    const rows = () =>
      [...table.element().querySelectorAll('tbody tr')].map(row =>
        [...row.querySelectorAll('td')].map(cell => cell.textContent)
      );
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([
      ['cedar', '20', 'milo', 'west'],
      ['birch', '30', 'nora', 'east'],
      ['ash', '10', 'ari', 'north']
    ]);
    const ordinary = table.getByRole('button', {name: 'Column 1', exact: true});
    await expect.element(ordinary).toBeVisible();
    const emptySort = table.element().querySelector('thead th button');
    if (!(emptySort instanceof HTMLButtonElement)) {
      throw new Error('The blank output header has no native sort control.');
    }
    await expect.element(emptySort).not.toHaveAccessibleName('Column 1');
    await userEvent.click(ordinary);
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([
      ['birch', '30', 'nora', 'east'],
      ['ash', '10', 'ari', 'north'],
      ['cedar', '20', 'milo', 'west']
    ]);
    await userEvent.click(emptySort);
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([
      ['ash', '10', 'ari', 'north'],
      ['birch', '30', 'nora', 'east'],
      ['cedar', '20', 'milo', 'west']
    ]);
    await userEvent.click(table.getByRole('button', {name: 'Filter', exact: true}));
    const filters = screen.getByRole('dialog', {name: "Filter the table's rows"});
    await userEvent.fill(filters.getByRole('textbox', {name: 'Column 1', exact: true}), 'north');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([['ash', '10', 'ari', 'north']]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a row a reader picks reaches the cells that read the picks',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await runPlanets(screen.getByRole);

    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p03'}), {force: true});

    await waitForText(screen.getByRole('region', {name: 'Output of cell reader'}), /count1/);
    await waitForText(screen.getByRole('group', {name: 'Table of cell planets'}), /1 selected/);
  },
  TEST_TIMEOUT_MS
);

test(
  'a runtime match selects more than the identity cap, excludes across pages, adds outside rows and clears',
  async () => {
    const screen = await renderRunnablePage(LARGE_NOTEBOOK);
    await runPlanets(screen.getByRole);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    const reader = screen.getByRole('region', {name: 'Output of cell reader'});
    await userEvent.click(screen.getByRole('button', {name: 'Filter'}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'parity'}), 'even');
    await userEvent.keyboard('{Escape}');
    await waitForText(table, /Rows 1–10 of 10,001 \(20,002 in all\)/);

    await userEvent.click(screen.getByRole('checkbox', {name: 'Select all rows'}), {force: true});
    await waitForText(table, /10,001 selected/);
    await waitForText(reader, /count10001/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p00'})).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p00'}), {force: true});
    await waitForText(table, /10,000 selected/);
    await waitForText(reader, /count10000/);
    await expect.element(screen.getByRole('checkbox', {name: 'Deselect all rows'})).toBePartiallyChecked();

    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await expect.element(screen.getByRole('checkbox', {name: 'Select p20'})).toBeChecked();
    await userEvent.click(screen.getByRole('button', {name: 'Previous page'}));
    await expect.element(screen.getByRole('checkbox', {name: 'Select p00'})).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', {name: 'Remove the filter on parity'}));
    await waitForText(table, /Rows 1–10 of 20,002\./);
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p01'}), {force: true});
    await waitForText(table, /10,001 selected/);
    await waitForText(reader, /count10001/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p01'})).toBeChecked();

    await userEvent.fill(screen.getByRole('searchbox'), 'p01');
    await waitForText(table, /1 rows? \(20,002 in all\)/);
    await waitForText(table, /10,001 selected, 10,000 hidden by the filter/);
    await userEvent.click(screen.getByRole('button', {name: 'Clear', exact: true}));
    await expect.element(screen.getByRole('checkbox', {name: 'Select p01'})).not.toBeChecked();
    await waitForText(reader, /count0/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select all rows'})).not.toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'a delayed older filter reply cannot replace newer matched rows, checks or counts',
  async () => {
    const table = createFakeRuntime().display(1, 23, 'many');
    const older = createDeferred<TablePage | undefined>();
    const latest = createDeferred<TablePage | undefined>();
    const excluded = [...(table.pageRowIds ?? []), 'p21'];
    const olderRows = computeRows(20).slice(10);
    const onQuery = vi.fn((_cellName: string, query: TableQuery): Promise<TablePage | undefined> => {
      if (query.search === 'p1') {
        return older.promise;
      }
      if (query.search === 'p2') {
        return latest.promise;
      }
      return Promise.resolve({
        tableId: 1,
        rowCount: 23,
        rows: table.rows,
        pageRowIds: table.pageRowIds,
        pagePicked: table.rows.map(() => false),
        pickedCount: {kept: 12, total: 12}
      });
    });
    const screen = await render(
      <TableHarness
        table={table}
        onQuery={onQuery}
        initialPicks={{
          rowIds: [],
          revision: 1,
          dropped: 0,
          match: {search: '', filters: [], exceptRowIds: excluded}
        }}
      />
    );
    const group = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(group, /12 selected/);

    await userEvent.fill(screen.getByRole('searchbox'), 'p1');
    await vi.waitFor(() =>
      expect(onQuery).toHaveBeenCalledWith('planets', expect.objectContaining({search: 'p1'}))
    );
    await userEvent.fill(screen.getByRole('searchbox'), 'p2');
    await vi.waitFor(() =>
      expect(onQuery).toHaveBeenCalledWith('planets', expect.objectContaining({search: 'p2'}))
    );
    await act(async () => {
      latest.resolve({
        tableId: 1,
        rowCount: 3,
        rows: [
          ['p20', '20'],
          ['p21', '21'],
          ['p22', '22']
        ],
        pageRowIds: ['p20', 'p21', 'p22'],
        pagePicked: [true, false, true],
        pickedCount: {kept: 2, total: 12}
      });
      await latest.promise;
    });
    await waitForText(group, /12 selected, 10 hidden by the filter/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p20'})).toBeChecked();
    await expect.element(screen.getByRole('checkbox', {name: 'Select p21'})).not.toBeChecked();

    await act(async () => {
      older.resolve({
        tableId: 1,
        rowCount: 10,
        rows: olderRows,
        pageRowIds: olderRows.map(row => row[0] ?? ''),
        pagePicked: olderRows.map(() => true),
        pickedCount: {kept: 10, total: 12}
      });
      await older.promise;
    });

    expect(group.element().textContent).toContain('3 rows (23 in all).');
    expect(group.element().textContent).toContain('12 selected, 10 hidden by the filter');
    expect(group.element().textContent).not.toContain('12 selected, 2 hidden by the filter');
    await expect.element(screen.getByRole('checkbox', {name: 'Select p10'})).not.toBeInTheDocument();
    await expect.element(screen.getByRole('checkbox', {name: 'Select p20'})).toBeChecked();
    await expect.element(screen.getByRole('checkbox', {name: 'Select p21'})).not.toBeChecked();
    await expect.element(screen.getByRole('checkbox', {name: 'Deselect all rows'})).toBePartiallyChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'a rerun with fewer rows moves the reader to a page that exists, showing the last rows until then',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await waitForText(table, /Rows 11–20 of 23\./);
    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await waitForText(table, /Rows 21–23 of 23\./);
    runtime.hold();

    await screen.rerender(<TableHarness table={runtime.display(2, 5)} onQuery={runtime.onQuery} />);

    expect(table.element().textContent).toMatch(/p21/);
    expect(table.element().textContent).not.toMatch(/p00/);
    runtime.release();
    await waitForText(table, /^(?!.*p21).*5 rows\./);
    expect(table.element().textContent).not.toMatch(/of 5/);
  },
  TEST_TIMEOUT_MS
);

test(
  'a rerun with the same columns keeps the search, and one with other columns starts afresh',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.fill(screen.getByRole('searchbox'), 'p1');
    await waitForText(table, /10 rows \(23 in all\)\./);

    await screen.rerender(<TableHarness table={runtime.display(2, 15)} onQuery={runtime.onQuery} />);
    await waitForText(table, /5 rows \(15 in all\)\./);
    await screen.rerender(
      <TableHarness
        table={{...runtime.display(3, 15), columns: COLUMNS.slice(0, 1)}}
        onQuery={runtime.onQuery}
      />
    );

    await waitForText(table, /Rows 1–10 of 15\./);
    expect(screen.getByRole('searchbox').element()).toHaveValue('');
  },
  TEST_TIMEOUT_MS
);

test(
  'a query the runtime leaves unanswered undims the table and says so, as a search past its cap does',
  async () => {
    const screen = await render(
      <TableHarness table={createFakeRuntime().display(1, 23)} onQuery={() => Promise.resolve(undefined)} />
    );
    const table = screen.getByRole('group', {name: 'Table of cell planets'});

    await userEvent.click(screen.getByRole('button', {name: 'mass'}));

    await waitForText(table, /The table didn’t answer\. Run its cell again\./);
    expect(table.element().querySelector('[aria-busy="true"]')).toBeNull();
    await userEvent.fill(screen.getByRole('searchbox'), 'x'.repeat(1001));
    await waitForText(table, /A search holds at most 1,000 characters\./);
    expect(table.element().querySelector('[aria-busy="true"]')).toBeNull();
  },
  TEST_TIMEOUT_MS
);

test(
  'a filter waits for typing to rest, shows which column it narrows, and goes with one press',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(screen.getByRole('button', {name: 'Filter'}));

    await userEvent.type(screen.getByRole('textbox', {name: 'name'}), 'p2');
    await userEvent.keyboard('{Escape}');

    await waitForText(table, /name has “p2”/);
    expect(
      runtime.queries.map(query => query.filters[0]?.kind === 'text' && query.filters[0].contains)
    ).toEqual(['p2']);
    await userEvent.click(screen.getByRole('button', {name: 'Remove the filter on name'}));
    await waitForText(table, /^(?!.*name has).*Rows 1–10 of 23\./);
  },
  TEST_TIMEOUT_MS
);

test(
  'Shift adds a column to the order, and picks the rows from the last one clicked',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 8, 'many')} onQuery={runtime.onQuery} />
    );
    const table = screen.getByRole('group', {name: 'Table of cell planets'});

    await userEvent.click(screen.getByRole('button', {name: 'name'}));
    await userEvent.click(screen.getByRole('button', {name: 'mass'}), {modifiers: ['Shift']});
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p01'}), {force: true});
    await userEvent.click(screen.getByRole('checkbox', {name: 'Select p04'}), {
      force: true,
      modifiers: ['Shift']
    });

    await waitForText(table, /4 selected/);
    expect(runtime.queries.at(-1)?.sorting).toEqual([
      {column: 'name', isDescending: false},
      {column: 'mass', isDescending: false}
    ]);
    await expect
      .element(screen.getByRole('columnheader', {name: /^name/}))
      .toHaveAttribute('aria-sort', 'ascending');
    await expect.element(screen.getByRole('columnheader', {name: /mass/})).not.toHaveAttribute('aria-sort');
    await expect
      .element(screen.getByRole('button', {name: /mass\s*, sort 2, ascending/}))
      .toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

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
  'a click anywhere on a row of a table of one pick picks it',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 4, 'one')} onQuery={runtime.onQuery} />
    );

    await userEvent.click(screen.getByRole('cell', {name: '2', exact: true}));

    await expect.element(screen.getByRole('radio', {name: 'Select p02'})).toBeChecked();
    await expect.element(screen.getByRole('radiogroup')).toBeInTheDocument();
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
  "a long column name stays whole on one line, and its column never narrows to the name's longest word",
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    const runtime = createFakeRuntime();
    const table = {...runtime.display(1, 4), columns: [{name: LONG_COLUMN, align: 'start' as const}]};
    const screen = await render(<TableHarness table={table} onQuery={runtime.onQuery} />);
    const header = screen.getByRole('button', {name: LONG_COLUMN}).element();
    const label = [...header.children].find(child => child.textContent === LONG_COLUMN);
    if (!(label instanceof HTMLElement)) {
      throw new Error('Expected the column name in its own element.');
    }

    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(header.getBoundingClientRect().height).toBe(SORT_BUTTON_HEIGHT_PX);
    expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
  },
  TEST_TIMEOUT_MS
);

test(
  'a wide table on a phone holds its first column still as it scrolls',
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    const runtime = createFakeRuntime();
    const wide = {
      ...runtime.display(1, 4, 'many'),
      columns: WIDE_COLUMNS,
      rows: runtime.display(1, 4).rows.map(computeWideRow)
    };
    const screen = await render(<TableHarness table={wide} onQuery={runtime.onQuery} />);

    await expect
      .element(screen.getByRole('columnheader', {name: 'name'}))
      .toHaveAttribute('data-frozen', 'edge');
    await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
    await expect.element(screen.getByRole('columnheader', {name: 'name'})).not.toHaveAttribute('data-frozen');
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
  'a number typed into a filter counts when Escape closes the filters',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(screen.getByRole('button', {name: 'Filter'}));

    await userEvent.type(screen.getByRole('textbox', {name: 'At least'}), '20');
    await userEvent.keyboard('{Escape}');

    await waitForText(table, /mass ≥ 20/);
    // The marker shows as the ask changes, and the query goes out just after.
    await vi.waitFor(() =>
      expect(runtime.queries.at(-1)?.filters).toEqual([
        {column: 'mass', kind: 'range', min: 20, max: undefined}
      ])
    );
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

    (screen.getByRole('button', {name: 'mass'}).element() as HTMLElement).focus();
    await userEvent.keyboard('{Tab}');

    expect(document.activeElement?.getAttribute('type')).toBe('radio');
  },
  TEST_TIMEOUT_MS
);

test(
  'a rerun that only renews the table keeps its last answer up without dimming it',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await waitForText(table, /Rows 11–20 of 23\./);
    runtime.hold();

    await screen.rerender(<TableHarness table={runtime.display(2, 23)} onQuery={runtime.onQuery} />);

    await vi.waitFor(() => expect(runtime.queries.at(-1)?.pageIndex).toBe(1));
    expect(table.element().querySelector('[aria-busy="true"]')).toBeNull();
    expect(table.element().textContent).toMatch(/Rows 11–20 of 23\./);
    runtime.release();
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
  await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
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

test.each(['one', 'many'] as const)(
  "coarse %s table picks keep a full press area without taking a neighbour's press",
  async mode => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
    onTestFinished(async () => {
      await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
      await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
    });
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, 3, mode)} onQuery={runtime.onQuery} />
    );
    const role = mode === 'one' ? 'radio' : 'checkbox';
    const input = screen.getByRole(role, {name: 'Select p00'}).element();
    const label = input.closest('label');
    const cell = input.closest('td');
    if (label === null || cell === null) {
      throw new Error('The table pick has no label or cell.');
    }
    const box = label.getBoundingClientRect();
    const centreX = box.left + box.width / 2;
    const centreY = box.top + box.height / 2;
    const reach = TOUCH_TARGET_PX / 2 - HIT_EDGE_INSET_PX;
    const geometry = JSON.stringify({
      label: box.toJSON(),
      cell: cell.getBoundingClientRect().toJSON(),
      neighbouringHeader: screen
        .getByRole('button', {name: 'name'})
        .element()
        .getBoundingClientRect()
        .toJSON()
    });
    for (const [x, y] of [
      [centreX - reach, centreY],
      [centreX + reach, centreY],
      [centreX, centreY - reach],
      [centreX, centreY + reach]
    ]) {
      expect(label.contains(document.elementFromPoint(x, y)), geometry).toBe(true);
    }
    if (mode === 'many') {
      const header = screen.getByRole('checkbox', {name: 'Select all rows'}).element().closest('label');
      if (header === null) {
        throw new Error('The table header pick has no label.');
      }
      const headerBox = header.getBoundingClientRect();
      const headerReach = getComputedStyle(header, '::after');
      const neighbour = screen.getByRole('button', {name: 'name'}).element();
      const translation = new DOMMatrixReadOnly(headerReach.transform).m41;
      const touchLeft = headerBox.left + Number.parseFloat(headerReach.left) + translation;
      const touchRight = touchLeft + Number.parseFloat(headerReach.width);
      expect(touchRight).toBeLessThanOrEqual(neighbour.getBoundingClientRect().left);
      const target = document.elementFromPoint(
        headerBox.left + headerBox.width / 2 + reach,
        headerBox.top + headerBox.height / 2
      );
      expect(header.contains(target)).toBe(true);
    }
    await userEvent.click(label, {position: {x: box.width / 2 + reach, y: box.height / 2}});
    await expect.element(input).toBeChecked();
    const sort = screen.getByRole('button', {name: 'name'}).element();
    const sortBox = sort.getBoundingClientRect();
    expect(
      sort.contains(
        document.elementFromPoint(sortBox.left + HIT_EDGE_INSET_PX, sortBox.top + sortBox.height / 2)
      )
    ).toBe(true);
    await userEvent.click(sort, {position: {x: HIT_EDGE_INSET_PX, y: sortBox.height / 2}});
    await expect
      .element(screen.getByRole('columnheader', {name: 'name'}))
      .toHaveAttribute('aria-sort', 'ascending');
  }
);

/*
 * Helpers.
 */

/** @sideEffect Runs the notebook once its check is in. */
async function runPlanets(getByRole: (role: string, options: {name: string}) => Locator): Promise<void> {
  await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
    timeout: LOAD_TIMEOUT_MS
  });
  await userEvent.click(getByRole('button', {name: 'Run cell planets'}));
}

/** Waits until `locator`'s text matches `pattern`, as the runtime's answers arrive. */
async function waitForText(locator: Locator, pattern: RegExp): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout: LOAD_TIMEOUT_MS});
}

/** A table's harness, holding its picks as the editor's run state does. */
function TableHarness({
  table,
  onQuery,
  initialPicks = NO_PICKS,
  onRuntimePick = () => 'sent',
  onRuntimeMatch = () => 'sent'
}: {
  table: TableDisplay;
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  initialPicks?: TablePicks;
  onRuntimePick?: () => PickOutcome;
  onRuntimeMatch?: (match: TableMatch) => PickOutcome;
}) {
  const [picks, setPicks] = useState(initialPicks);
  return (
    <DataTable
      cellName="planets"
      table={table}
      picks={picks}
      onQuery={onQuery}
      onPick={rowIds => {
        const outcome = onRuntimePick();
        if (outcome === 'sent') {
          setPicks(current => ({rowIds, revision: current.revision + 1, dropped: 0}));
        }
        return outcome;
      }}
      onMatch={match => {
        const outcome = onRuntimeMatch(match);
        if (outcome === 'sent') {
          setPicks(current => ({rowIds: [], match, revision: current.revision + 1, dropped: 0}));
        }
        return outcome;
      }}
    />
  );
}

/**
 * Rows `p00` on, each of mass its index, searched by name, filtered, ordered by the first column asked,
 * and paged as the runtime does.
 */
function createFakeRuntime(): FakeRuntime {
  const state = {
    rows: computeRows(0),
    tableId: 0,
    isHeld: false,
    isPastIdCap: false,
    held: [] as (() => void)[]
  };
  const queries: TableQuery[] = [];
  const answer = (query: TableQuery): TablePage => {
    const kept = state.rows
      .filter(row => row[0]?.includes(query.search) === true)
      .filter(row =>
        query.filters.every(filter => filter.kind !== 'text' || row[0]?.includes(filter.contains))
      );
    const [sort] = query.sorting;
    const ordered = sort?.isDescending === true ? kept.toReversed() : kept;
    const pageRows = ordered.slice(query.pageIndex * query.pageSize, (query.pageIndex + 1) * query.pageSize);
    return {
      rows: pageRows,
      rowCount: kept.length,
      tableId: state.tableId,
      pageRowIds: query.withRowIds === undefined ? undefined : pageRows.map(row => row[0] ?? ''),
      rowIds:
        query.withRowIds === undefined || state.isPastIdCap ? undefined : ordered.map(row => row[0] ?? '')
    };
  };
  return {
    display: (tableId, rowCount, mode) => {
      state.rows = computeRows(rowCount);
      state.tableId = tableId;
      const firstRows = state.rows.slice(0, FIRST_ROWS);
      return {
        kind: 'table',
        columns: COLUMNS,
        rows: firstRows,
        rowCount,
        tableId,
        selection: mode === undefined ? undefined : {mode, key: 'name'},
        pageRowIds: mode === undefined ? undefined : firstRows.map(row => row[0] ?? '')
      };
    },
    onQuery: (_cellName, query) => {
      queries.push(query);
      return new Promise(resolve => {
        const reply = (): void => resolve(answer(query));
        if (state.isHeld) {
          state.held.push(reply);
        } else {
          reply();
        }
      });
    },
    queries,
    dropRowIds: () => {
      state.isPastIdCap = true;
    },
    hold: () => {
      state.isHeld = true;
    },
    release: () => {
      state.isHeld = false;
      for (const reply of state.held.splice(0)) {
        reply();
      }
    }
  };
}

function computeRows(rowCount: number): string[][] {
  return Array.from({length: rowCount}, (_, index) => [`p${String(index).padStart(2, '0')}`, String(index)]);
}

function computeWideRow(row: readonly string[]): string[] {
  return WIDE_COLUMNS.map((_, index) => row[index] ?? `a long value ${index}`);
}
