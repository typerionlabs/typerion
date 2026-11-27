import '#/index.css';
import {useLayoutEffect, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import type {DatePickerProps, DateRangePickerProps} from '#/DatePicker.tsx';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {LOCALE_PENDING_ATTRIBUTE} from '#/localeMark.ts';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {findSmallTargets} from '#/targetSize.fixture.ts';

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
/** The actual control-line width inside a 320px Preview, after its two page gutters. */
const CELL_LINE_PX = 264;
/** A phone's width, where the fields stack and their digit groups sit closest. */
const PHONE_LINE_PX = 320;

/** Past the pause after typing that sends a typed date. */
const TYPING_SETTLED_MS = 400;

/** The pause itself, which a typed date's timer waits. */
const TYPING_SETTLE_MS = 300;

/** Zones a day ahead of and behind most of the world, one of which is on another day than this one. */
const FAR_ZONES = ['Pacific/Kiritimati', 'Etc/GMT+12'];

const WEEKS_SHOWN = 6;
const MONTHS_TO_FEBRUARY = 8;
const DAYS_IN_WEEK = 7;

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
          <DatePicker {...LIFT_OFF} label={name} timeZone={timeZone} />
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
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const onChange = vi.fn();
  const screen = await render(<DatePicker {...LAUNCH} max="2026-10-28" onChange={onChange} />);

  await userEvent.click(screen.getByRole('spinbutton', {name: /day/}));
  await userEvent.keyboard('30');
  await vi.advanceTimersByTimeAsync(TYPING_SETTLED_MS);

  expect(onChange).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('group', {name: 'Launch'})).toHaveAttribute('data-invalid');
});

test('a range typed end first is sent start then end', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const onChange = vi.fn();
  const screen = await render(<DateRangePicker {...WEEK} onChange={onChange} />);

  await userEvent.click(screen.getByRole('spinbutton', {name: /day/}).first());
  await userEvent.keyboard('25');
  await vi.advanceTimersByTimeAsync(TYPING_SETTLED_MS);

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
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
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
  await vi.advanceTimersByTimeAsync(TYPING_SETTLED_MS);

  expect(onChange).toHaveBeenLastCalledWith('2026-03-08T03:30');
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

for (const [kind, Picker] of [
  ['date', (props: {isDisabled?: boolean; onChange: () => void}) => <DatePicker {...LAUNCH} {...props} />],
  ['range', (props: {isDisabled?: boolean; onChange: () => void}) => <DateRangePicker {...WEEK} {...props} />]
] as const) {
  test(`a ${kind} typed then disabled and enabled before it settles sends nothing, even on leaving`, async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const onChange = vi.fn();
    const screen = await render(<Picker onChange={onChange} />);
    const day = screen.getByRole('spinbutton', {name: /day/}).first();

    await userEvent.click(day);
    await userEvent.keyboard('20');
    await screen.rerender(<Picker onChange={onChange} isDisabled />);
    await screen.rerender(<Picker onChange={onChange} />);
    await vi.advanceTimersByTimeAsync(TYPING_SETTLED_MS);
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

test('a calendar button keeps its feedback after a mouse opens the picker', async () => {
  const screen = await render(<DatePicker {...LAUNCH} />);
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();

  await expectOverlayFeedback({
    trigger: screen.getByRole('button', {name: 'Calendar Launch'}),
    overlay: screen.getByRole('dialog'),
    pointer: 'mouse',
    treatment: 'pressed'
  });
});

test('single and range calendars keep six rows and their navigation still across months', async () => {
  const screen = await render(
    <>
      <DatePicker {...LAUNCH} />
      <DateRangePicker {...WEEK} />
    </>
  );

  for (const label of [LAUNCH.label, WEEK.label]) {
    await userEvent.click(screen.getByRole('button', {name: `Calendar ${label}`, exact: true}));
    const dialog = screen.getByRole('dialog', {name: label, exact: true});
    await expect.element(dialog.getByRole('grid', {name: /October 2026/})).toBeVisible();
    const previous = page.elementLocator(readCalendarButton(dialog.element(), 'previous'));
    const next = page.elementLocator(readCalendarButton(dialog.element(), 'next'));
    await userEvent.hover(previous);
    const resting = {
      height: readCalendarBox(dialog.element()).height,
      previous: readCalendarBox(previous.element()),
      next: readCalendarBox(next.element())
    };

    for (let step = 0; step < MONTHS_TO_FEBRUARY; step += 1) {
      await userEvent.click(previous);
      const context = `${label}, previous month ${step + 1}`;
      expect(dialog.element().querySelectorAll('tbody tr').length, context).toBe(WEEKS_SHOWN);
      expect(readCalendarBox(dialog.element()).height, context).toBe(resting.height);
      expect(readCalendarBox(previous.element()), context).toEqual(resting.previous);
      expect(readCalendarBox(next.element()), context).toEqual(resting.next);
    }

    await expect.element(dialog.getByRole('grid', {name: /February 2026/})).toBeVisible();
    const march = dialog.element().querySelectorAll('[data-outside-month]');
    expect(march.length, label).toBe(2 * DAYS_IN_WEEK);
    for (const day of march) {
      expect(day.getAttribute('aria-disabled'), label).toBe('true');
    }
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
  }
});

test('faint calendar days stay inert under a native pointer and keys use their own month', async () => {
  const screen = await render(
    <>
      <DatePicker {...LAUNCH} />
      <DateRangePicker {...WEEK} />
    </>
  );

  for (const label of [LAUNCH.label, WEEK.label]) {
    await userEvent.click(screen.getByRole('button', {name: `Calendar ${label}`, exact: true}));
    const dialog = screen.getByRole('dialog', {name: label, exact: true});
    await expect.element(dialog.getByRole('grid', {name: /October 2026/})).toBeVisible();
    const faint = dialog.getByRole('button', {name: /Sunday, September 27, 2026/});
    const own = dialog.getByRole('button', {name: /Wednesday, October 14, 2026/});
    await expect.element(faint).toHaveAttribute('data-outside-month', 'true');
    const ownResting = readDayBackground(own.element());
    await userEvent.hover(own);
    await expect.poll(() => readDayBackground(own.element())).not.toBe(ownResting);

    const faintResting = readDayBackground(faint.element());
    const box = readCalendarBox(faint.element());
    const point = {x: box.x + box.width / 2, y: box.y + box.height / 2};
    await cdp().send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...point});
    await expect.element(faint).not.toHaveAttribute('data-hovered');
    expect(readDayBackground(faint.element()), label).toBe(faintResting);
    await cdp().send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      clickCount: 1,
      ...point
    });
    try {
      await expect.element(faint).not.toHaveAttribute('data-pressed');
      expect(readDayBackground(faint.element()), label).toBe(faintResting);
    } finally {
      await cdp().send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        button: 'left',
        clickCount: 1,
        ...point
      });
    }
    await expect.element(dialog.getByRole('grid', {name: /October 2026/})).toBeVisible();

    dialog
      .getByRole('button', {name: /Thursday, October 1, 2026/})
      .element()
      .focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(dialog.getByRole('grid', {name: /September 2026/})).toBeVisible();
    expect(document.activeElement?.getAttribute('aria-label'), label).toMatch(/September 30, 2026/);
    expect(document.activeElement?.hasAttribute('data-outside-month'), label).toBe(false);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
  }
});

test('every digit group of a date, a date and time and a range is a target of at least 24 px or clear of its neighbours', async () => {
  const screen = await render(
    <div style={{width: PHONE_LINE_PX}}>
      <DatePicker {...LAUNCH} />
      <DatePicker {...LIFT_OFF} />
      <DateRangePicker {...WEEK} />
    </div>
  );
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();

  expect(await findSmallTargets(screen.container)).toEqual([]);
});

test('stacked phone date fields fill the line up to Reset before and after waking', async () => {
  const opening = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(opening.width, opening.height));
  await page.viewport(PHONE_LINE_PX, 844);
  const screen = await render(
    <div>
      <DatePicker {...LAUNCH} />
      <DatePicker {...LIFT_OFF} />
      <DateRangePicker {...WEEK} />
    </div>
  );
  for (const label of [LAUNCH.label, LIFT_OFF.label, WEEK.label]) {
    const reset = screen.getByRole('button', {name: `Reset ${label}`}).element();
    const line = reset.parentElement!;
    const field = line.firstElementChild!;
    const gap = Number.parseFloat(getComputedStyle(line).columnGap);
    expect(field.getBoundingClientRect().right).toBeCloseTo(reset.getBoundingClientRect().left - gap, 1);
    const before = field.getBoundingClientRect().width;
    await userEvent.click(screen.getByRole('button', {name: `Calendar ${label}`}));
    await expect.element(screen.getByRole('dialog')).toBeVisible();
    expect(field.getBoundingClientRect().width).toBe(before);
    await userEvent.keyboard('{Escape}');
  }
});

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

/** The day with its own value, as a page keeps it. */
function KeptDate(props: DatePickerProps) {
  const [day, setDay] = useState(props.value);
  return <DatePicker {...props} value={day} onChange={setDay} />;
}

/** @sideEffect Reads the element's layout. */
function readCalendarBox(element: Element) {
  const box = element.getBoundingClientRect();
  return {x: box.x, y: box.y, width: box.width, height: box.height};
}

/** @sideEffect Reads the day's computed background. */
function readDayBackground(element: Element): string {
  const style = getComputedStyle(element);
  return `${style.backgroundColor} ${style.backgroundImage}`;
}

/** @sideEffect Reads the calendar's navigation button. */
function readCalendarButton(dialog: Element, slot: 'previous' | 'next'): HTMLButtonElement {
  const button = dialog.querySelector<HTMLButtonElement>(`button[slot="${slot}"]`);
  if (button === null) {
    throw new Error(`The calendar has no ${slot} button.`);
  }
  return button;
}
