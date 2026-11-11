import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {emulateTouchScreen, readTouchReach} from '#/pointer.fixture.ts';
import {ResetButton} from '#/ResetButton.tsx';

/*
 * Constants.
 */

/** A small control's face, `control.sm`. */
const SMALL_FACE_PX = 28;

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

const DEFAULT_VALUE = 4;
const CHANGED_VALUE = 9;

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

test('parent disability keeps a hydrated non-default reset unavailable without a callback', async () => {
  const screen = await render(<KeptReset />);
  const active = screen.getByRole('button', {name: 'Reset Speed'});
  await expect.element(active).toBeEnabled();
  await expect.element(screen.getByRole('button', {name: 'Reset Mass'})).toBeDisabled();

  await userEvent.click(active);
  await expect.element(screen.getByRole('status')).toHaveTextContent(String(DEFAULT_VALUE));
});

/*
 * Helpers.
 */

function KeptReset() {
  const [value, setValue] = useState(CHANGED_VALUE);
  return (
    <>
      <ResetButton name="Mass" isAtDefault={false} className="" isDisabled />
      <ResetButton
        name="Speed"
        isAtDefault={value === DEFAULT_VALUE}
        className=""
        onReset={() => setValue(DEFAULT_VALUE)}
      />
      <output>{value}</output>
    </>
  );
}
