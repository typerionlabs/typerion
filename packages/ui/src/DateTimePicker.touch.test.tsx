import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {DateTimePicker} from '#/DateTimePicker.tsx';
import {findSmallTargets} from '#/targetSize.fixture.ts';

/*
 * Constants.
 */

/** A phone's width, where the fields stack and their digit groups sit closest. */
const PHONE_LINE_PX = 320;

/*
 * Tests.
 */

test('on a touch screen every datetime digit group is at least 24 px or clear of its neighbours', async () => {
  const screen = await render(
    <div style={{width: PHONE_LINE_PX}}>
      <DateTimePicker
        label="Lift-off"
        value="2026-10-29T09:00"
        defaultValue="2026-10-29T09:00"
        onChange={() => undefined}
      />
    </div>
  );
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();
  expect(await findSmallTargets(screen.container)).toEqual([]);
});
