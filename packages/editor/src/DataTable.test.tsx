import '#/index.css';
import type {TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import axe from 'axe-core';
import {act} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import type {PickOutcome, TableDisplay} from '#/DataTable.tsx';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {COLUMNS, computeRows, createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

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

/** As many columns as a phone can't show at once. */
const WIDE_COLUMNS: TableDisplay['columns'] = ['name', 'mass', 'radius', 'moons', 'year', 'kind'].map(
  name => ({
    name,
    align: 'start' as const
  })
);

const TEST_TIMEOUT_MS = 60_000;

const PHONE_WIDTH = 390;

const PHONE_HEIGHT = 844;

const DESKTOP_WIDTH = 1280;

/** The narrowest phone the editor lays out for. */
const NARROW_PHONE_WIDTH = 320;

/** A whole-pixel inset keeps hit testing from rounding onto the neighbouring target. */
const HIT_EDGE_INSET_PX = 1;

/** A sort button's one-line height, `control.sm`. */
const SORT_BUTTON_HEIGHT_PX = 28;

/** Longer than a phone's column, with a long word in it. */
const LONG_COLUMN = 'distance from the sun in kilometres';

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
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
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
    whitespaceSort.focus();
    await userEvent.keyboard('{Enter}');
    const descendingRows = [originalRows[1], originalRows[0], originalRows[2]];
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    const rangePanel = await openColumnOptions(table, whitespaceLabel);
    const filterAxe = await axe.run(rangePanel.element());
    const rangeName = rangePanel.element().getAttribute('aria-label');
    await userEvent.fill(rangePanel.getByRole('textbox', {name: 'From', exact: true}), '20');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([originalRows[1], originalRows[0]]);
    const rangeMarker = table.getByRole('list', {name: 'Filters'});
    const rangeDescription = rangeMarker.element().textContent;
    const rangeRemoval = rangeMarker.getByRole('button').element().getAttribute('aria-label');
    await userEvent.click(rangeMarker.getByRole('button'));
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    const textPanel = await openColumnOptions(table, emptyLabel);
    await userEvent.fill(textPanel.getByRole('textbox', {name: 'Contains', exact: true}), 'ir');
    await userEvent.keyboard('{Escape}');
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual([originalRows[1]]);
    const textMarker = table.getByRole('list', {name: 'Filters'});
    const textDescription = textMarker.element().textContent;
    const textRemoval = textMarker.getByRole('button').element().getAttribute('aria-label');
    await userEvent.click(textMarker.getByRole('button'));
    await expect.poll(rows, {timeout: LOAD_TIMEOUT_MS}).toEqual(descendingRows);
    const namePanel = await openColumnOptions(table, 'name');
    await userEvent.fill(namePanel.getByRole('textbox', {name: 'Contains', exact: true}), 'milo');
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
    expect(rangeName).toBe(`Column ${whitespaceLabel}`);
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
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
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
    const panel = await openColumnOptions(table, 'Column 1');
    await userEvent.fill(panel.getByRole('textbox', {name: 'Contains', exact: true}), 'north');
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
    const panel = await openColumnOptions(table, 'parity');
    await userEvent.fill(panel.getByRole('textbox', {name: 'Contains'}), 'even');
    await userEvent.keyboard('{Escape}');
    await waitForText(table, /Rows 1–10 of 10,001 \(20,002 in all\)/);
    const scroller = readScroller(table);
    // The table fits its box, so the options' button that takes focus back brings no sideways scroll.
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);

    await pressChoice(screen.getByRole('checkbox', {name: 'Select all rows'}));
    await waitForText(reader, /count10001/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p00'})).toBeChecked();
    await pressChoice(screen.getByRole('checkbox', {name: 'Select p00'}));
    await waitForText(reader, /count10000/);
    await expect.element(screen.getByRole('checkbox', {name: 'Deselect all rows'})).toBePartiallyChecked();

    await userEvent.click(screen.getByRole('button', {name: 'Next page'}));
    await expect.element(screen.getByRole('checkbox', {name: 'Select p20'})).toBeChecked();
    await userEvent.click(screen.getByRole('button', {name: 'Previous page'}));
    await expect.element(screen.getByRole('checkbox', {name: 'Select p00'})).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', {name: 'Remove the filter on parity'}));
    await waitForText(table, /Rows 1–10 of 20,002\./);
    await pressChoice(screen.getByRole('checkbox', {name: 'Select p01'}));
    await waitForText(reader, /count10001/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p01'})).toBeChecked();

    await userEvent.fill(screen.getByRole('searchbox'), 'p01');
    await waitForText(table, /1 rows? \(20,002 in all\)/);
    await expect.element(screen.getByRole('checkbox', {name: 'Select p01'})).toBeChecked();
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
    const panel = await openColumnOptions(table, 'name');

    await userEvent.type(panel.getByRole('textbox', {name: 'Contains'}), 'p2');
    await userEvent.keyboard('{Escape}');

    await waitForText(table, /name has “p2”/);
    // The marker shows as the ask changes, and the query goes out just after.
    await vi.waitFor(() =>
      expect(
        runtime.queries.map(query => query.filters[0]?.kind === 'text' && query.filters[0].contains)
      ).toEqual(['p2'])
    );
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

for (const width of [NARROW_PHONE_WIDTH, PHONE_WIDTH]) {
  for (const rowCount of [7, 23]) {
    test(`a ${rowCount}-row table keeps its height on the first pick and Clear at ${width} px`, async () => {
      await page.viewport(width, PHONE_HEIGHT);
      onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
      const runtime = createFakeRuntime();
      const screen = await render(
        <TableHarness table={runtime.display(1, rowCount, 'many')} onQuery={runtime.onQuery} />
      );
      const table = screen.getByRole('group', {name: 'Table of cell planets'});
      const choice = table.getByRole('checkbox', {name: 'Select p02'});
      await expect.element(choice).toBeEnabled();
      const before = table.element().getBoundingClientRect().height;

      await pressChoice(choice);
      await expect.element(choice).toBeChecked();
      await expect.element(table.getByRole('status').filter({hasText: '1 selected'})).toBeVisible();
      expect(table.element().getBoundingClientRect().height).toBe(before);

      const clear = table.getByRole('button', {name: 'Clear', exact: true}).element();
      await userEvent.click(clear);
      await expect.element(choice).not.toBeChecked();
      await expect.element(clear).not.toBeVisible();
      expect(table.element().getBoundingClientRect().height).toBe(before);
    });
  }
}

test('a phone search spans its table while a wide table scrolls inside its own box', async () => {
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
  const runtime = createFakeRuntime();
  const display = runtime.display(1, 23, 'many');
  const table = {...display, columns: WIDE_COLUMNS, rows: display.rows.map(computeWideRow)};
  const screen = await render(<TableHarness table={table} onQuery={runtime.onQuery} />);
  const group = screen.getByRole('group', {name: 'Table of cell planets'});
  await expect.element(group.getByRole('searchbox')).toBeVisible();
  const scroller = readScroller(group);
  expect(group.getByRole('searchbox').element().getBoundingClientRect().width).toBe(
    scroller.getBoundingClientRect().width
  );
  expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
  expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
});

for (const shape of ['narrow', 'wide'] as const) {
  test(`a ${shape} table fits 320 px without selection adding overflow`, async () => {
    await page.viewport(NARROW_PHONE_WIDTH, PHONE_HEIGHT);
    onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
    const runtime = createFakeRuntime();
    const display = runtime.display(1, 23, 'many');
    const table =
      shape === 'wide'
        ? {...display, columns: WIDE_COLUMNS, rows: display.rows.map(computeWideRow)}
        : display;
    const onQuery: typeof runtime.onQuery = async (cellName, query) => {
      const reply = await runtime.onQuery(cellName, query);
      return reply === undefined || shape === 'narrow'
        ? reply
        : {...reply, rows: reply.rows.map(computeWideRow)};
    };
    const screen = await render(<TableHarness table={table} onQuery={onQuery} />);
    const group = screen.getByRole('group', {name: 'Table of cell planets'});
    await expect.element(group.getByRole('checkbox', {name: 'Select p02'})).toBeEnabled();
    const scroller = readScroller(group);
    const withColumn = scroller.scrollWidth - scroller.clientWidth;
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
    for (const control of group.element().querySelectorAll('button, input[type="search"], select')) {
      if (control.closest('table') !== null || control.getBoundingClientRect().width === 0) {
        continue;
      }
      const box = control.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(NARROW_PHONE_WIDTH);
    }
    await expect.element(group.getByRole('searchbox')).toBeVisible();
    await expect.element(group.getByRole('button', {name: 'Next page'})).toBeVisible();
    await expect.element(group.getByRole('combobox', {name: 'Rows'})).toBeVisible();

    await screen.rerender(<TableHarness table={{...table, selection: undefined}} onQuery={onQuery} />);
    const without = readScroller(group);
    const withoutColumn = without.scrollWidth - without.clientWidth;
    if (shape === 'narrow') {
      expect(withColumn).toBe(0);
      expect(withoutColumn).toBe(0);
    } else {
      expect(withoutColumn).toBeGreaterThan(0);
      expect(withColumn).toBeLessThanOrEqual(withoutColumn);
    }
  });
}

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
  'freezing columns keeps pin order, row values and hidden pins across reruns',
  async () => {
    await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
    const runtime = createFakeRuntime();
    const makeTable = (id: number) => ({
      ...runtime.display(id, 4, 'many'),
      columns: WIDE_COLUMNS,
      rows: runtime.display(id, 4).rows.map(computeWideRow)
    });
    const screen = await render(<TableHarness table={makeTable(1)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /4 rows\./);
    const queryCount = runtime.queries.length;
    const massPanel = await openColumnOptions(table, 'mass');
    const freezeMass = massPanel.getByRole('button', {name: 'Freeze'});
    await userEvent.click(freezeMass);
    await expect.element(freezeMass).toHaveAttribute('aria-pressed', 'true');
    await expect.element(freezeMass).toHaveFocus();
    await userEvent.click(massPanel.getByRole('button', {name: 'Done'}));
    const radiusPanel = await openColumnOptions(table, 'radius');
    await userEvent.click(radiusPanel.getByRole('button', {name: 'Freeze'}));
    await userEvent.click(radiusPanel.getByRole('button', {name: 'Done'}));
    expect(readHeaders(table)).toEqual(['mass', 'radius', 'name', 'moons', 'year', 'kind']);
    expect(readCells(table, 0)).toEqual([
      '0',
      'a long value 2',
      'p00',
      'a long value 3',
      'a long value 4',
      'a long value 5'
    ]);
    expect(runtime.queries.length).toBe(queryCount);
    await expect
      .element(table.getByRole('columnheader', {name: 'mass'}))
      .toHaveAttribute('data-frozen', 'inner');
    await expect
      .element(table.getByRole('columnheader', {name: 'radius'}))
      .toHaveAttribute('data-frozen', 'edge');

    await userEvent.click((await openColumnOptions(table, 'mass')).getByRole('button', {name: 'Hide'}));
    await expect
      .element(table.getByRole('columnheader', {name: 'radius'}))
      .toHaveAttribute('data-frozen', 'edge');
    await userEvent.click(table.getByRole('button', {name: 'Show all'}));
    expect(readHeaders(table).slice(0, 2)).toEqual(['mass', 'radius']);
    expect(runtime.queries.length).toBe(queryCount);
    await screen.rerender(<TableHarness table={makeTable(2)} onQuery={runtime.onQuery} />);
    await expect
      .element(table.getByRole('columnheader', {name: 'mass'}))
      .toHaveAttribute('data-frozen', 'inner');
    await expect
      .element(table.getByRole('columnheader', {name: 'radius'}))
      .toHaveAttribute('data-frozen', 'edge');
  },
  TEST_TIMEOUT_MS
);

test(
  'freeing the automatic column stays free after resize',
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    const runtime = createFakeRuntime();
    const wide = {
      ...runtime.display(1, 4, 'many'),
      columns: WIDE_COLUMNS,
      rows: runtime.display(1, 4).rows.map(computeWideRow)
    };
    const screen = await render(<TableHarness table={wide} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await expect
      .element(table.getByRole('columnheader', {name: 'name'}))
      .toHaveAttribute('data-frozen', 'edge');
    const panel = await openColumnOptions(table, 'name');
    await userEvent.click(panel.getByRole('button', {name: 'Freeze'}));
    await expect.element(table.getByRole('columnheader', {name: 'name'})).not.toHaveAttribute('data-frozen');
    await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    await expect.element(table.getByRole('columnheader', {name: 'name'})).not.toHaveAttribute('data-frozen');
  },
  TEST_TIMEOUT_MS
);

test(
  'frozen starts use column widths after scrolling and hiding a preceding pin',
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    const runtime = createFakeRuntime();
    const wide = {
      ...runtime.display(1, 4, 'many'),
      columns: WIDE_COLUMNS,
      rows: runtime.display(1, 4).rows.map(computeWideRow)
    };
    const screen = await render(<TableHarness table={wide} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await expect
      .element(table.getByRole('columnheader', {name: 'name'}))
      .toHaveAttribute('data-frozen', 'edge');
    const namePanel = await openColumnOptions(table, 'name');
    await userEvent.click(namePanel.getByRole('button', {name: 'Freeze'}));
    await userEvent.click(namePanel.getByRole('button', {name: 'Done'}));
    for (const column of ['mass', 'radius']) {
      const panel = await openColumnOptions(table, column);
      await userEvent.click(panel.getByRole('button', {name: 'Freeze'}));
      await userEvent.click(panel.getByRole('button', {name: 'Done'}));
    }
    const scroller = readScroller(table);
    scroller.scrollLeft = scroller.scrollWidth;
    const mass = table.getByRole('columnheader', {name: 'mass'}).element() as HTMLElement;
    const radius = table.getByRole('columnheader', {name: 'radius'}).element() as HTMLElement;
    const pick = table.element().querySelector('thead th[data-select]') as HTMLElement;
    await vi.waitFor(() => {
      expect(parseFloat(radius.style.getPropertyValue('--frozen-start'))).toBe(
        pick.offsetWidth + mass.offsetWidth
      );
    });
    await userEvent.click((await openColumnOptions(table, 'mass')).getByRole('button', {name: 'Hide'}));
    await vi.waitFor(() => {
      expect(parseFloat(radius.style.getPropertyValue('--frozen-start'))).toBe(pick.offsetWidth);
    });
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
  "a column's options open one at a time in place, take focus, and give it back to their button on Escape",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    const nameButton = table.getByRole('button', {name: 'Options for column name'});

    const namePanel = await openColumnOptions(table, 'name');
    await expect.element(nameButton).toHaveAttribute('aria-expanded', 'true');
    await expect.element(namePanel.getByRole('textbox', {name: 'Contains'})).toHaveFocus();
    const massPanel = await openColumnOptions(table, 'mass');
    await expect.element(namePanel).not.toBeInTheDocument();
    await expect.element(massPanel.getByRole('textbox', {name: 'From'})).toHaveFocus();
    await userEvent.keyboard('{Escape}');

    await expect.element(massPanel).not.toBeInTheDocument();
    await expect.element(table.getByRole('button', {name: 'Options for column mass'})).toHaveFocus();
    expect((await axe.run(table.element())).violations).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  "a column's header is named by its sort button's words, with its rank under several sorts, never by its options",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /Rows 1–10 of 23/);

    await expect.element(table.getByRole('columnheader', {name: 'name', exact: true})).toBeVisible();
    await userEvent.click(table.getByRole('button', {name: 'name', exact: true}));
    await userEvent.keyboard('{Shift>}');
    await userEvent.click(table.getByRole('button', {name: 'mass', exact: true}));
    await userEvent.keyboard('{/Shift}');

    await expect
      .element(table.getByRole('columnheader', {name: /^mass ?, sort 2, ascending$/}))
      .toBeVisible();
    await expect
      .element(table.getByRole('columnheader', {name: /^name ?, sort 1, ascending$/}))
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

for (const width of [DESKTOP_WIDTH, NARROW_PHONE_WIDTH]) {
  test(
    `at ${width} px a header's controls each take their own press, with focus on any of them`,
    async () => {
      await page.viewport(width, PHONE_HEIGHT);
      onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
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
      await waitForText(table, /Rows 1–10 of 23/);
      const options = table.getByRole('button', {name: 'Options for column mass'}).element() as HTMLElement;
      options.focus();
      const scroller = readScroller(table);
      const optionsBox = options.getBoundingClientRect();
      const scrollerBox = scroller.getBoundingClientRect();
      expect(optionsBox.left).toBeGreaterThanOrEqual(scrollerBox.left);
      expect(optionsBox.right).toBeLessThanOrEqual(scrollerBox.right);

      const headerPick = screen.getByRole('checkbox', {name: 'Select all rows'}).element();
      const label = headerPick.closest('label');
      const cell = headerPick.closest('th');
      if (label === null || cell === null) {
        throw new Error('The header pick has no label or cell.');
      }
      const box = label.getBoundingClientRect();
      expect(
        label.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
      ).toBe(true);
      const inputBox = headerPick.getBoundingClientRect();
      const cellBox = cell.getBoundingClientRect();
      expect(inputBox.left).toBeGreaterThanOrEqual(cellBox.left);
      expect(inputBox.right).toBeLessThanOrEqual(cellBox.right);
      const nameSort = table.getByRole('button', {name: 'name', exact: true}).element();
      const sortBox = nameSort.getBoundingClientRect();
      const sortEdge = {x: sortBox.left + HIT_EDGE_INSET_PX, y: sortBox.top + sortBox.height / 2};
      expect(nameSort.contains(document.elementFromPoint(sortEdge.x, sortEdge.y))).toBe(true);
      await userEvent.click(nameSort, {position: {x: HIT_EDGE_INSET_PX, y: sortBox.height / 2}});

      await expect
        .element(table.getByRole('columnheader', {name: 'name'}))
        .toHaveAttribute('aria-sort', 'ascending');
      expect(onMatch).not.toHaveBeenCalled();
      await pressChoice(screen.getByRole('checkbox', {name: 'Select all rows'}));
      await vi.waitFor(() => expect(onMatch).toHaveBeenCalledOnce());
    },
    TEST_TIMEOUT_MS
  );
}

test(
  "a column's options keep the header row's height, and each name where the values under it start",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(
      <>
        <TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />
        <TableHarness table={createFakeRuntime().display(2, 3)} onQuery={runtime.onQuery} />
      </>
    );
    const [withOptions, without] = screen.getByRole('group', {name: 'Table of cell planets'}).elements();
    const readHeader = (table: Element | undefined) =>
      table?.querySelector('thead tr')?.getBoundingClientRect();
    await vi.waitFor(() =>
      expect(withOptions?.querySelector('[aria-label="Options for column name"]')).not.toBeNull()
    );
    expect(without?.querySelector('[aria-label^="Options for column"]')).toBeNull();

    expect(readHeader(withOptions)?.height).toBe(readHeader(without)?.height);
    for (const table of [withOptions, without]) {
      const name = table?.querySelector('thead th[data-align] button span[id]');
      const value = table?.querySelector('tbody td[data-align]');
      if (!(name instanceof HTMLElement) || !(value instanceof HTMLElement)) {
        throw new Error('The table has no header name or value to align.');
      }
      const range = document.createRange();
      range.selectNodeContents(value);
      expect(name.getBoundingClientRect().left).toBe(range.getBoundingClientRect().left);
    }
  },
  TEST_TIMEOUT_MS
);

test(
  "a sorted column's rank keeps its room beside the column's options",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const withOptions = screen.getByRole('group', {name: 'Table of cell planets'}).element();
    const group = screen.getByRole('group', {name: 'Table of cell planets'});
    await userEvent.click(group.getByRole('button', {name: 'name', exact: true}));
    await userEvent.keyboard('{Shift>}');
    await userEvent.click(group.getByRole('button', {name: 'mass', exact: true}));
    await userEvent.keyboard('{/Shift}');
    // The name column's mark sits after its name, on the side its options take.
    const nameCell = withOptions.querySelectorAll('thead th[data-align]')[0];
    await vi.waitFor(() => expect(nameCell?.getAttribute('aria-labelledby')).toContain('-rank'));
    const mark = nameCell?.querySelector('button [aria-hidden="true"]')?.getBoundingClientRect();
    const chevron = nameCell
      ?.querySelector('[aria-label="Options for column name"]')
      ?.getBoundingClientRect();
    expect((chevron?.left ?? 0) - (mark?.right ?? 0)).toBeGreaterThan(0);
  },
  TEST_TIMEOUT_MS
);

test(
  'Hide takes a column out of the table until Show all, and the last column shown stays',
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /Rows 1–10 of 23/);

    await userEvent.click((await openColumnOptions(table, 'mass')).getByRole('button', {name: 'Hide'}));

    await waitForText(table, /1 column hidden/);
    expect(readHeaders(table)).toEqual(['name']);
    expect(readCells(table, 0)).toEqual(['p00']);
    await expect.element(table.getByRole('button', {name: 'Options for column name'})).toHaveFocus();
    const lastPanel = await openColumnOptions(table, 'name');
    await expect.element(lastPanel.getByRole('button', {name: 'Hide'})).toBeDisabled();
    await userEvent.click(lastPanel.getByRole('button', {name: 'Done'}));
    await userEvent.click(table.getByRole('button', {name: 'Show all'}));

    expect(readHeaders(table)).toEqual(['name', 'mass']);
    expect(readCells(table, 0)).toEqual(['p00', '0']);
    await expect.element(table.getByText('1 column hidden')).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  "the header row keeps its height with a column's options open or closed, and with a filter or without",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    await waitForText(table, /Rows 1–10 of 23/);
    const header = table.element().querySelector('thead tr');
    if (header === null) {
      throw new Error('The table has no header row.');
    }
    const closed = header.getBoundingClientRect().height;

    const panel = await openColumnOptions(table, 'name');
    expect(header.getBoundingClientRect().height).toBe(closed);
    await userEvent.type(panel.getByRole('textbox', {name: 'Contains'}), 'p2');
    await userEvent.keyboard('{Escape}');
    await waitForText(table, /name has “p2”/);

    expect(header.getBoundingClientRect().height).toBe(closed);
  },
  TEST_TIMEOUT_MS
);

test(
  "a number typed into a filter counts when Escape closes the column's options",
  async () => {
    const runtime = createFakeRuntime();
    const screen = await render(<TableHarness table={runtime.display(1, 23)} onQuery={runtime.onQuery} />);
    const table = screen.getByRole('group', {name: 'Table of cell planets'});
    const panel = await openColumnOptions(table, 'mass');

    await userEvent.type(panel.getByRole('textbox', {name: 'From'}), '20');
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

    // The header's last control, the last column's options, comes just before the rows.
    (screen.getByRole('button', {name: 'Options for column mass'}).element() as HTMLElement).focus();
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

/**
 * Opens the options of the column named `label` and waits for them to show.
 * @sideEffect Presses the column's options button.
 */
async function openColumnOptions(table: Locator, label: string): Promise<Locator> {
  await userEvent.click(table.getByRole('button', {name: `Options for column ${label}`, exact: true}));
  const panel = table.getByRole('group', {name: `Column ${label}`, exact: true});
  await expect.element(panel).toBeVisible();
  return panel;
}

/** The names a table's header shows, past its column of picks. */
function readHeaders(table: Locator): readonly string[] {
  return [...table.element().querySelectorAll('thead th[data-align]')].map(
    header => header.querySelector('button')?.textContent?.trim() ?? ''
  );
}

/** The values a row of the page shows, past its pick. */
function readCells(table: Locator, rowIndex: number): readonly string[] {
  const row = table.element().querySelectorAll('tbody tr')[rowIndex];
  return [...(row?.querySelectorAll('td[data-align]') ?? [])].map(cell => cell.textContent ?? '');
}

/** The scroll box a table's rows scroll sideways in. */
function readScroller(table: Locator): HTMLElement {
  const scroller = table.element().querySelector('[aria-busy]');
  if (!(scroller instanceof HTMLElement)) {
    throw new Error('The table has no scroll box.');
  }
  return scroller;
}

/**
 * Presses a pick where a person does, on the choice's visible box, never on its hidden native input.
 * @sideEffect Presses the pick.
 */
async function pressChoice(choice: Locator): Promise<void> {
  const label = choice.element().closest('label');
  if (label === null) {
    throw new Error('The pick has no label to press.');
  }
  await userEvent.click(page.elementLocator(label));
}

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

function computeWideRow(row: readonly string[]): string[] {
  return WIDE_COLUMNS.map((_, index) => row[index] ?? `a long value ${index}`);
}
