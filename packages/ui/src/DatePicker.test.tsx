import '#/index.css';
import {useLayoutEffect, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import type {DatePickerProps, DateRangePickerProps} from '#/DatePicker.tsx';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {LOCALE_PENDING_ATTRIBUTE} from '#/localeMark.ts';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {emulateTouchScreen, readTouchReach} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const LAUNCH: DatePickerProps = {
  label: 'Launch',
  value: '2026-10-26',
  defaultValue: '2026-10-26',
  onChange: () => undefined
};

const WEEK: DateRangePickerProps = {
  label: 'Week',
  value: ['2026-10-12', '2026-10-18'],
  defaultValue: ['2026-10-12', '2026-10-18'],
  onChange: () => undefined
};

const LIFT_OFF: DatePickerProps = {
  label: 'Lift-off',
  granularity: 'minute',
  value: '2026-10-29T09:00',
  defaultValue: '2026-10-29T09:00',
  onChange: () => undefined
};

/** Wider than a range's or a date and time's field beside its reset, and narrower. */
const WIDE_LINE_PX = 640;
const NARROW_LINE_PX = 240;

/** A date and time's field, `pickerField.dateTime`, and a date's, which a stacked field takes. */
const DATE_TIME_FIELD_PX = 232;
const DATE_FIELD_PX = 176;

/** A small control's face, `control.sm`, a calendar day's edge, and a finger's reach, `touchTarget`. */
const SMALL_FACE_PX = 28;
const DAY_PX = 36;
const TOUCH_TARGET_PX = 44;

/** Past the pause after typing that sends a typed date. */
const TYPING_SETTLED_MS = 400;

/** The pause itself, which a typed date's timer waits. */
const TYPING_SETTLE_MS = 300;

/** Zones a day ahead of and behind most of the world, one of which is on another day than this one. */
const FAR_ZONES = ['Pacific/Kiritimati', 'Etc/GMT+12'];

/*
 * Tests.
 */

for (const props of [LAUNCH, LIFT_OFF]) {
  test(`the woken picker writes "${props.label}" as the server did, in the same box`, async () => {
    const server = renderOnServer(<DatePicker {...props} />);
    const resting = queryServerElement<HTMLElement>(server.container, '[role="group"]');
    const restingText = resting.textContent;
    const restingWidth = resting.getBoundingClientRect().width;

    await server.hydrate();
    await expect.element(page.getByRole('spinbutton').first()).toBeInTheDocument();

    const woken = page.getByRole('group', {name: props.label}).element();
    expect(woken.textContent).toBe(restingText);
    expect(woken.getBoundingClientRect().width).toBe(restingWidth);
  });
}

test("the server's text is hidden while the reader's locale writes otherwise, keeping its box", async () => {
  document.documentElement.setAttribute(LOCALE_PENDING_ATTRIBUTE, '');
  onTestFinished(() => document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE));
  const server = renderOnServer(<DatePicker {...LAUNCH} />);

  const month = queryServerElement<HTMLElement>(server.container, '[data-type="month"]');

  expect(getComputedStyle(month).color).toBe('rgba(0, 0, 0, 0)');
  expect(month.getBoundingClientRect().width).toBeGreaterThan(0);
});

test("a date and time keeps its width on a wide line, and on a narrow one takes a date's with its time under its day", async () => {
  const screen = await render(
    <>
      <div style={{width: WIDE_LINE_PX}}>
        <DatePicker {...LIFT_OFF} label="Wide" />
      </div>
      <div style={{width: NARROW_LINE_PX}}>
        <DatePicker {...LIFT_OFF} label="Narrow" />
      </div>
    </>
  );

  for (const [name, width, isStacked] of [
    ['Wide', DATE_TIME_FIELD_PX, false],
    ['Narrow', DATE_FIELD_PX, true]
  ] as const) {
    const group = screen.getByRole('group', {name}).element();
    const top = (type: string) => group.querySelector(`[data-type="${type}"]`)!.getBoundingClientRect().top;
    expect(group.getBoundingClientRect().width).toBe(width);
    expect(top('hour') > top('month')).toBe(isStacked);
  }
});

test('a press on the calendar button before the page hydrates opens the calendar once it has loaded', async () => {
  const server = renderOnServer(<KeptDate {...LAUNCH} />);

  await userEvent.click(page.getByRole('button', {name: 'Calendar Launch'}));
  await server.hydrate();

  await expect.element(page.getByRole('dialog')).toBeVisible();
  await expect.element(page.getByRole('grid')).toBeInTheDocument();
});

test('a day picked from the calendar is sent at once, as an ISO day', async () => {
  const onChange = vi.fn();
  const screen = await render(<DatePicker {...LAUNCH} onChange={onChange} />);

  await userEvent.click(screen.getByRole('button', {name: /Calendar/}));
  await userEvent.click(page.getByRole('button', {name: /October 29, 2026/}));

  expect(onChange).toHaveBeenCalledWith('2026-10-29');
});

test('a day typed past the max is marked invalid and not sent', async () => {
  const onChange = vi.fn();
  const screen = await render(<DatePicker {...LAUNCH} max="2026-10-28" onChange={onChange} />);

  await userEvent.click(screen.getByRole('spinbutton', {name: /day/}));
  await userEvent.keyboard('30');
  await wait(TYPING_SETTLED_MS);

  expect(onChange).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('group', {name: 'Launch'})).toHaveAttribute('data-invalid');
});

test('a range typed end first is sent start then end', async () => {
  const onChange = vi.fn();
  const screen = await render(<DateRangePicker {...WEEK} onChange={onChange} />);

  await userEvent.click(screen.getByRole('spinbutton', {name: /day/}).first());
  await userEvent.keyboard('25');
  await wait(TYPING_SETTLED_MS);

  expect(onChange).toHaveBeenLastCalledWith(['2026-10-18', '2026-10-25']);
});

test('a time in a fixed zone marks today as that zone has it', async () => {
  const localToday = writeToday(undefined);
  const zone = FAR_ZONES.find(candidate => writeToday(candidate) !== localToday)!;
  const zoneToday = writeToday(zone);
  const screen = await render(
    <DatePicker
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
  const onChange = vi.fn();
  const screen = await render(
    <DatePicker
      {...LIFT_OFF}
      value="2026-03-08T01:30"
      defaultValue="2026-03-08T01:30"
      timeZone="America/Los_Angeles"
      onChange={onChange}
    />
  );

  await userEvent.click(screen.getByRole('spinbutton', {name: /hour/}));
  await userEvent.keyboard('{ArrowUp}');
  await wait(TYPING_SETTLED_MS);

  expect(onChange).toHaveBeenLastCalledWith('2026-03-08T03:30');
});

test("on a touch screen the calendar's buttons keep their faces and reach a finger's size, and its days stay full size", async () => {
  await emulateTouchScreen();
  const screen = await render(<DatePicker {...LAUNCH} />);
  const calendar = screen.getByRole('button', {name: /Calendar/});
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();
  const takesTap = (button: Element) =>
    button.getBoundingClientRect().height === SMALL_FACE_PX &&
    readTouchReach(button).height === TOUCH_TARGET_PX &&
    readTouchReach(button).width === TOUCH_TARGET_PX;

  await userEvent.click(calendar);

  expect(takesTap(calendar.element())).toBe(true);
  expect(takesTap(page.getByRole('button', {name: 'Previous'}).element())).toBe(true);
  expect(
    page
      .getByRole('button', {name: /October 26, 2026/})
      .element()
      .getBoundingClientRect().width
  ).toBe(DAY_PX);
});

test('a range picked from the calendar is sent start then end', async () => {
  const onChange = vi.fn();
  const screen = await render(<DateRangePicker {...WEEK} onChange={onChange} />);

  await userEvent.click(screen.getByRole('button', {name: /Calendar/}));
  await userEvent.click(page.getByRole('button', {name: /October 20, 2026/}));
  await userEvent.click(page.getByRole('button', {name: /October 3, 2026/}));

  expect(onChange).toHaveBeenCalledWith(['2026-10-03', '2026-10-20']);
});

test('Reset sends the day the author set', async () => {
  const onChange = vi.fn();
  const screen = await render(<DatePicker {...LAUNCH} value="2026-11-03" onChange={onChange} />);

  await userEvent.click(screen.getByRole('button', {name: 'Reset Launch'}));

  expect(onChange).toHaveBeenCalledWith('2026-10-26');
});

test('a range stacks its end under its start where its line is too narrow for it and its reset', async () => {
  const screen = await render(
    <>
      <div style={{width: WIDE_LINE_PX}}>
        <DateRangePicker {...WEEK} label="Wide" />
      </div>
      <div style={{width: NARROW_LINE_PX}}>
        <DateRangePicker {...WEEK} label="Narrow" />
      </div>
    </>
  );

  const wide = screen.getByRole('group', {name: 'Wide'}).element();
  const narrow = screen.getByRole('group', {name: 'Narrow'}).element();
  expect(getComputedStyle(wide).display).toBe('inline-flex');
  expect(getComputedStyle(narrow).display).toBe('grid');
});

test('a day that is not on the calendar says so before it draws', async () => {
  await expect(render(<DatePicker {...LAUNCH} value="2026-02-30" />)).rejects.toThrow(
    'The date "Launch" needs a real ISO day, such as 2026-10-26, not "2026-02-30".'
  );
});

test("a range whose author's end comes before its start says so", async () => {
  await expect(render(<DateRangePicker {...WEEK} value={['2026-10-18', '2026-10-12']} />)).rejects.toThrow(
    'The dates "Week" end, 2026-10-12, before they start, 2026-10-18.'
  );
});

test('a disabled date and range need no callback, rest unavailable, and wake unavailable', async () => {
  await emulateTouchScreen();
  const {onChange: _date, ...launch} = LAUNCH;
  const {onChange: _range, ...week} = WEEK;
  const server = renderOnServer(
    <>
      <DatePicker {...launch} value="2026-11-03" isDisabled />
      <DateRangePicker {...week} isDisabled />
    </>
  );

  for (const resting of server.container.querySelectorAll('[role="group"]')) {
    expect(Number(getComputedStyle(resting).opacity)).toBeLessThan(1);
    expect(resting.querySelector('button')?.disabled).toBe(true);
  }
  await server.hydrate();
  await expect.element(page.getByRole('spinbutton').first()).toBeInTheDocument();

  for (const name of ['Launch', 'Week']) {
    const woken = page.getByRole('group', {name});
    expect(Number(getComputedStyle(woken.element()).opacity)).toBeLessThan(1);
    await expect.element(woken.getByRole('button', {name: /Calendar/})).toBeDisabled();
    await expect.element(page.getByRole('button', {name: `Reset ${name}`})).toBeDisabled();
  }
  for (const segment of page.getByRole('spinbutton').elements()) {
    expect(segment.getAttribute('aria-disabled')).toBe('true');
  }
});

for (const [kind, Picker] of [
  ['date', (props: {isDisabled?: boolean; onChange: () => void}) => <DatePicker {...LAUNCH} {...props} />],
  ['range', (props: {isDisabled?: boolean; onChange: () => void}) => <DateRangePicker {...WEEK} {...props} />]
] as const) {
  test(`a ${kind} typed then disabled and enabled before it settles sends nothing, even on leaving`, async () => {
    const onChange = vi.fn();
    const screen = await render(<Picker onChange={onChange} />);
    const day = screen.getByRole('spinbutton', {name: /day/}).first();

    await userEvent.click(day);
    await userEvent.keyboard('20');
    await screen.rerender(<Picker onChange={onChange} isDisabled />);
    await screen.rerender(<Picker onChange={onChange} />);
    await wait(TYPING_SETTLED_MS);
    await userEvent.click(document.body);

    expect(onChange).not.toHaveBeenCalled();
    await expect.element(day).not.toHaveTextContent('20');
  });
}

test('a typing timer that fires as disabling commits, before its effects run, sends nothing', async () => {
  const onChange = vi.fn();
  const settles: (() => void)[] = [];
  const realSetTimeout = window.setTimeout;
  const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((handler: () => void, ms?: number) => {
    if (ms === TYPING_SETTLE_MS) {
      settles.push(handler);
    }
    return realSetTimeout(handler, ms);
  }) as typeof setTimeout);
  onTestFinished(() => spy.mockRestore());
  const fireSettles = () => {
    for (const settle of settles) {
      settle();
    }
  };
  const screen = await render(
    <SettleOnDisable onChange={onChange} isDisabled={false} onDisable={fireSettles} />
  );

  await userEvent.click(screen.getByRole('spinbutton', {name: /day/}));
  await userEvent.keyboard('20');
  await screen.rerender(<SettleOnDisable onChange={onChange} isDisabled onDisable={fireSettles} />);

  expect(settles.length).toBeGreaterThan(0);
  expect(onChange).not.toHaveBeenCalled();
});

for (const pointer of ['mouse', 'touch'] as const) {
  test(`a calendar button keeps its feedback after a ${pointer} opens the picker`, async () => {
    const screen = await render(<DatePicker {...LAUNCH} />);
    await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();

    await expectOverlayFeedback({
      trigger: screen.getByRole('button', {name: 'Calendar Launch'}),
      overlay: screen.getByRole('dialog'),
      property: 'backgroundColor',
      pointer,
      treatment: 'hover'
    });
  });
}

/*
 * Helpers.
 */

/** The day, beside a probe that runs `onDisable` as the disabling commits, after the day's own layout. */
function SettleOnDisable({
  onChange,
  isDisabled,
  onDisable
}: {
  onChange: (value: string) => void;
  isDisabled: boolean;
  onDisable: () => void;
}) {
  return (
    <>
      <DatePicker {...LAUNCH} onChange={onChange} isDisabled={isDisabled} />
      <OnDisable isDisabled={isDisabled} onDisable={onDisable} />
    </>
  );
}

function OnDisable({isDisabled, onDisable}: {isDisabled: boolean; onDisable: () => void}) {
  useLayoutEffect(() => {
    if (isDisabled) {
      onDisable();
    }
  }, [isDisabled, onDisable]);
  return undefined;
}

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

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** The day with its own value, as a page keeps it. */
function KeptDate(props: DatePickerProps) {
  const [day, setDay] = useState(props.value);
  return <DatePicker {...props} value={day} onChange={setDay} />;
}
