import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

/*
 * Constants.
 */

const PHONE_WIDTH = 390;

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
