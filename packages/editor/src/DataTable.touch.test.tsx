import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

/*
 * Constants.
 */

const PHONE_WIDTH = 390;

const NARROW_PHONE_WIDTH = 320;

const SMALL_TABLE_ROWS = 7;

const PHONE_HEIGHT = 844;

const DESKTOP_WIDTH = 1280;

/** A coarse pointer's minimum press area. */
const TOUCH_TARGET_PX = 44;

/** A whole-pixel inset keeps hit testing from rounding onto the neighbouring target. */
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

test.each(['one', 'many'] as const)(
  "coarse %s table picks keep a full press area without taking a neighbour's press",
  async mode => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    onTestFinished(async () => {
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

test.each([NARROW_PHONE_WIDTH, PHONE_WIDTH])(
  'at %s px the first pick and Clear keep a small table still and inside the phone',
  async width => {
    await page.viewport(width, PHONE_HEIGHT);
    onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
    const runtime = createFakeRuntime();
    const screen = await render(
      <TableHarness table={runtime.display(1, SMALL_TABLE_ROWS, 'many')} onQuery={runtime.onQuery} />
    );
    const group = screen.getByRole('group', {name: 'Table of cell planets'});
    const pick = group.getByRole('checkbox', {name: 'Select p01'});
    await expect.element(pick).toBeEnabled();
    await document.fonts.ready;
    const before = group.element().getBoundingClientRect().height;
    const table = group.getByRole('table').element();
    const scroller = table.parentElement;
    if (scroller === null) {
      throw new Error('The table has no scroll box.');
    }
    expect(scroller.scrollWidth - scroller.clientWidth).toBe(0);
    expect(document.documentElement.scrollWidth - window.innerWidth).toBeLessThanOrEqual(0);

    const label = pick.element().closest('label');
    if (label === null) {
      throw new Error('The table pick has no label.');
    }
    await userEvent.click(label);
    await expect.element(pick).toBeChecked();
    await expect.element(group.getByRole('button', {name: 'Clear', exact: true})).toBeVisible();
    expect(group.element().getBoundingClientRect().height).toBe(before);

    await userEvent.click(group.getByRole('button', {name: 'Clear', exact: true}));
    await expect.element(pick).not.toBeChecked();
    expect(group.element().getBoundingClientRect().height).toBe(before);
  }
);

test('at 320 px selection adds no horizontal scroll to an already wide table', async () => {
  await page.viewport(NARROW_PHONE_WIDTH, PHONE_HEIGHT);
  onTestFinished(() => page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT));
  const runtime = createFakeRuntime();
  const source = runtime.display(1, SMALL_TABLE_ROWS, 'many');
  const appendColumns = (rows: readonly (readonly string[])[]) =>
    rows.map(row => [...row, '2440', '0.24', 'rocky']);
  const table = {
    ...source,
    columns: [
      ...source.columns,
      {name: 'radius in kilometres', align: 'end' as const},
      {name: 'year', align: 'end' as const},
      {name: 'kind', align: 'start' as const}
    ],
    rows: appendColumns(source.rows)
  };
  const onQuery: typeof runtime.onQuery = async (cellName, query) => {
    const reply = await runtime.onQuery(cellName, query);
    return reply === undefined ? undefined : {...reply, rows: appendColumns(reply.rows)};
  };
  const screen = await render(<TableHarness table={table} onQuery={onQuery} />);
  const group = screen.getByRole('group', {name: 'Table of cell planets'});
  await expect.element(group.getByRole('checkbox', {name: 'Select p00'})).toBeEnabled();
  await document.fonts.ready;
  const withSelection = group.getByRole('table').element().parentElement;
  if (withSelection === null) {
    throw new Error('The selectable table has no scroll box.');
  }
  const selectedOverflow = withSelection.scrollWidth - withSelection.clientWidth;

  await screen.rerender(<TableHarness table={{...table, selection: undefined}} onQuery={onQuery} />);
  await expect.element(group.getByRole('checkbox', {name: 'Select p00'})).not.toBeInTheDocument();
  const withoutSelection = group.getByRole('table').element().parentElement;
  if (withoutSelection === null) {
    throw new Error('The ordinary table has no scroll box.');
  }
  const ordinaryOverflow = withoutSelection.scrollWidth - withoutSelection.clientWidth;
  expect(ordinaryOverflow).toBeGreaterThan(0);
  expect(selectedOverflow).toBeLessThanOrEqual(ordinaryOverflow);
  expect(document.documentElement.scrollWidth - window.innerWidth).toBeLessThanOrEqual(0);
});
