import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {DateTimePicker} from '#/DateTimePicker.tsx';
import type {DateTimePickerProps} from '#/DateTimePicker.tsx';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';

/*
 * Constants.
 */

const LIFT_OFF: DateTimePickerProps = {
  label: 'Lift-off',
  value: '2026-10-29T09:00',
  defaultValue: '2026-10-29T09:00',
  onChange: () => undefined
};

/** Wider than a range's or a date and time's field beside its reset, and narrower. */
const WIDE_LINE_PX = 640;
const NARROW_LINE_PX = 240;
/** The actual control-line width inside a 320px Preview, after its two page gutters. */
const CELL_LINE_PX = 264;

/** Past the pause after typing that sends a typed date. */
const TYPING_SETTLED_MS = 400;

/** Zones a day ahead of and behind most of the world, one of which is on another day than this one. */
const FAR_ZONES = ['Pacific/Kiritimati', 'Etc/GMT+12'];

/*
 * Tests.
 */

test('the woken datetime writes the server value in the same box', async () => {
  const server = renderOnServer(<DateTimePicker {...LIFT_OFF} />);
  const resting = queryServerElement<HTMLElement>(server.container, '[role="group"]');
  const restingText = resting.textContent;
  const restingWidth = resting.getBoundingClientRect().width;
  await server.hydrate();
  await expect.element(page.getByRole('spinbutton').first()).toBeInTheDocument();
  const woken = page.getByRole('group', {name: LIFT_OFF.label}).element();
  expect(woken.textContent).toBe(restingText);
  expect(woken.getBoundingClientRect().width).toBe(restingWidth);
});

test('a date and time stays beside its zone and reset, stacking its time only on a narrow line', async () => {
  const lines = [
    {name: 'Wide', width: WIDE_LINE_PX, timeZone: undefined, isStacked: false},
    {name: 'Narrow', width: NARROW_LINE_PX, timeZone: undefined, isStacked: true},
    {name: 'Zoned', width: CELL_LINE_PX, timeZone: 'Europe/London', isStacked: true}
  ] as const;
  const screen = await render(
    <>
      {lines.map(({name, width, timeZone}) => (
        <section key={name} aria-label={`${name} line`} style={{width}}>
          <DateTimePicker {...LIFT_OFF} label={name} timeZone={timeZone} />
        </section>
      ))}
    </>
  );
  await document.fonts.ready;

  for (const {name, isStacked} of lines) {
    const field = screen.getByRole('group', {name});
    await expect.element(field.getByRole('spinbutton').first()).toBeInTheDocument();
    const group = field.element();
    const box = group.getBoundingClientRect();
    const line = screen
      .getByRole('region', {name: `${name} line`})
      .element()
      .getBoundingClientRect();
    const reset = screen
      .getByRole('button', {name: `Reset ${name}`})
      .element()
      .getBoundingClientRect();
    const monthTop = group.querySelector('[data-type="month"]')!.getBoundingClientRect().top;
    const hourTop = group.querySelector('[data-type="hour"]')!.getBoundingClientRect().top;

    expect(box.left).toBeGreaterThanOrEqual(line.left);
    expect(box.right).toBeLessThanOrEqual(reset.left);
    expect(reset.right).toBeLessThanOrEqual(line.right);
    expect(reset.top < box.bottom && reset.bottom > box.top).toBe(true);
    expect(hourTop > monthTop).toBe(isStacked);
  }
  await expect.element(screen.getByText('London')).toBeVisible();
});

test('a time in a fixed zone marks today as that zone has it', async () => {
  const localToday = writeToday(undefined);
  const zone = FAR_ZONES.find(candidate => writeToday(candidate) !== localToday)!;
  const zoneToday = writeToday(zone);
  const screen = await render(
    <DateTimePicker
      {...LIFT_OFF}
      value={`${zoneToday}T09:00`}
      defaultValue={`${zoneToday}T09:00`}
      timeZone={zone}
    />
  );

  await userEvent.click(screen.getByRole('button', {name: /Calendar/}));

  const today = page.getByRole('grid').element().querySelector('[data-today]');
  expect(today?.getAttribute('aria-label') ?? '').toContain(formatLongDay(zoneToday));
});

test('a time typed into the hour its zone skips moves forward by that hour, as the clocks do', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const onChange = vi.fn();
  const screen = await render(
    <DateTimePicker
      {...LIFT_OFF}
      value="2026-03-08T01:30"
      defaultValue="2026-03-08T01:30"
      timeZone="America/Los_Angeles"
      onChange={onChange}
    />
  );

  await userEvent.click(screen.getByRole('spinbutton', {name: /hour/}));
  await userEvent.keyboard('{ArrowUp}');
  await vi.advanceTimersByTimeAsync(TYPING_SETTLED_MS);

  expect(onChange).toHaveBeenLastCalledWith('2026-03-08T03:30');
});

/*
 * Helpers.
 */

/** Today as an ISO day, in `timeZone` or this computer's own. */
function writeToday(timeZone: string | undefined): string {
  return new Intl.DateTimeFormat('en-CA', {timeZone}).format(new Date());
}

/** An ISO day as a calendar day's name writes it, `October 26, 2026`. */
function formatLongDay(day: string): string {
  return new Intl.DateTimeFormat('en-US', {dateStyle: 'long', timeZone: 'UTC'}).format(
    new Date(`${day}T00:00Z`)
  );
}
