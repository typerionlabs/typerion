import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {readTouchReach} from '#/pointer.fixture.ts';
import {SidePanel} from '#/SidePanel.tsx';

/*
 * Constants.
 */

const PHONE = {width: 390, height: 844};

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('on a phone, an action beside the heading keeps one line and reaches a finger', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(
    <SidePanel
      title="Dependencies"
      isOpen
      onClose={() => undefined}
      actions={<Button size="sm">Remove unused</Button>}
    >
      <p>Each package is pinned to the version every reader of this notebook runs.</p>
    </SidePanel>
  );
  const sheet = screen.getByRole('dialog', {name: 'Dependencies'});
  await expect.element(sheet).toBeVisible();
  const action = sheet.getByRole('button', {name: 'Remove unused'}).element();
  const close = sheet.getByRole('button', {name: 'Close panel'}).element();
  const heading = sheet.getByRole('heading', {name: 'Dependencies'}).element();

  expect(readTouchReach(action).height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(readMiddle(action)).toBeCloseTo(readMiddle(close), 0);
  expect(readMiddle(heading)).toBeCloseTo(readMiddle(close), 0);
  expect(countLines(action)).toBe(1);
  expect(action.scrollWidth).toBeLessThanOrEqual(action.clientWidth);
  expect((await axe.run(sheet.element())).violations).toEqual([]);
});

/*
 * Helpers.
 */

/** The line boxes of an element's text, one per line it wraps onto. */
function countLines(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set([...range.getClientRects()].map(box => Math.round(box.top))).size;
}

function readMiddle(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.top + box.height / 2;
}
