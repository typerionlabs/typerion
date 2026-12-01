import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ControlSwitch} from '#/ControlSwitch.tsx';
import {readTouchReach} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** A label row's height, `control.sm`. */
const ROW_PX = 28;

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test("on a touch screen a switch keeps its label row's height and reaches a finger's size past it", async () => {
  const screen = await render(<ControlSwitch label="Fill the gauge" isSelected onChange={() => undefined} />);
  const row = screen.getByText('Fill the gauge').element().parentElement!;

  expect(row.getBoundingClientRect().height).toBe(ROW_PX);
  expect(readTouchReach(row).height).toBe(TOUCH_TARGET_PX);
});
