import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {emulateTouchScreen, readTouchReach} from '#/pointer.fixture.ts';
import {ResetButton} from '#/ResetButton.tsx';

/*
 * Constants.
 */

/** A small control's face, `control.sm`. */
const SMALL_FACE_PX = 28;

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test("on a touch screen Reset keeps its small face and reaches a finger's size past it", async () => {
  await emulateTouchScreen();
  const screen = await render(
    <ResetButton name="Speed" isAtDefault={false} className="" onReset={() => undefined} />
  );
  const reset = screen.getByRole('button', {name: 'Reset Speed'}).element();

  expect(reset.getBoundingClientRect().height).toBe(SMALL_FACE_PX);
  expect(readTouchReach(reset).height).toBe(TOUCH_TARGET_PX);
});
