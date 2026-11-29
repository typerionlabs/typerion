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
/** The control line inside a 320px Preview, after page gutters and the output card's insets. */
const CELL_LINE_PX = 238;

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

test('a date and time stays on one line while its zone and reset wrap clear of the field', async () => {
  const lines = [
    {name: 'Wide', width: WIDE_LINE_PX, timeZone: undefined, isWrapped: false},
    {name: 'Narrow', width: NARROW_LINE_PX, timeZone: undefined, isWrapped: true},
    {name: 'Zoned', width: CELL_LINE_PX, timeZone: 'America/Los_Angeles', isWrapped: true}
  ] as const;
  await document.fonts.ready;
  const server = renderOnServer(
    <>
      {lines.map(({name, width, timeZone}) => (
        <section key={name} aria-label={`${name} line`} style={{width}}>
          <DateTimePicker {...LIFT_OFF} label={name} timeZone={timeZone} />
        </section>
      ))}
    </>
  );
  const restingBoxes = [...server.container.querySelectorAll('section')].map(section =>
    section.getBoundingClientRect().toJSON()
  );
  await server.hydrate();

  for (const [index, {name, isWrapped}] of lines.entries()) {
    const field = page.getByRole('group', {name});
    await expect.element(field.getByRole('spinbutton').first()).toBeInTheDocument();
    const group = field.element();
    const box = group.getBoundingClientRect();
    const line = page
      .getByRole('region', {name: `${name} line`})
      .element()
      .getBoundingClientRect();
    const reset = page
      .getByRole('button', {name: `Reset ${name}`})
      .element()
      .getBoundingClientRect();
    const calendar = field
      .getByRole('button', {name: /Calendar/})
      .element()
      .getBoundingClientRect();
    const segments = [...group.querySelectorAll<HTMLElement>('[role="spinbutton"]')];

    expect(line.toJSON()).toEqual(restingBoxes[index]);
    expect(new Set(segments.map(segment => segment.getBoundingClientRect().top)).size).toBe(1);
    expect(segments.at(-1)!.getBoundingClientRect().right).toBeLessThanOrEqual(calendar.left);
    expect(calendar.right).toBeLessThanOrEqual(box.right);
    expect(box.left).toBeGreaterThanOrEqual(line.left);
    expect(box.right).toBeLessThanOrEqual(line.right);
    expect(reset.right).toBeLessThanOrEqual(line.right);
    expect(reset.top >= box.bottom).toBe(isWrapped);
    await userEvent.click(field.getByRole('spinbutton', {name: /hour/}));
    await userEvent.keyboard('{ArrowUp}');
    expect(
      page
        .getByRole('region', {name: `${name} line`})
        .element()
        .getBoundingClientRect()
        .toJSON()
    ).toEqual(restingBoxes[index]);
  }
  const zone = page.getByText('Los Angeles').element().getBoundingClientRect();
  const zonedField = page.getByRole('group', {name: 'Zoned'}).element().getBoundingClientRect();
  const zonedReset = page.getByRole('button', {name: 'Reset Zoned'}).element().getBoundingClientRect();
  expect(zone.top).toBeGreaterThanOrEqual(zonedField.bottom);
  expect(zone.right).toBeLessThanOrEqual(zonedReset.left);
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
