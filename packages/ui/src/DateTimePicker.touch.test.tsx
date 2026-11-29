import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {DateTimePicker} from '#/DateTimePicker.tsx';
import {findSmallTargets} from '#/targetSize.fixture.ts';

/*
 * Constants.
 */

/** A phone's width, where the fields stack and their digit groups sit closest. */
const PHONE_LINE_PX = 238;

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
        timeZone="America/Los_Angeles"
        onChange={() => undefined}
      />
    </div>
  );
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();
  expect(await findSmallTargets(screen.container)).toEqual([]);
  const field = screen.getByRole('group', {name: 'Lift-off'}).element().getBoundingClientRect();
  const segments = screen
    .getByRole('spinbutton')
    .elements()
    .map(segment => segment.getBoundingClientRect());
  const calendar = screen.getByRole('button', {name: 'Calendar Lift-off'}).element().getBoundingClientRect();
  const reset = screen.getByRole('button', {name: 'Reset Lift-off'}).element().getBoundingClientRect();
  expect(new Set(segments.map(segment => segment.top)).size).toBe(1);
  expect(segments.at(-1)!.right).toBeLessThanOrEqual(calendar.left);
  expect(calendar.right).toBeLessThanOrEqual(field.right);
  expect(reset.top).toBeGreaterThanOrEqual(field.bottom);
});
