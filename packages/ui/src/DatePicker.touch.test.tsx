import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import type {DatePickerProps, DateRangePickerProps} from '#/DatePicker.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {readTouchReach} from '#/pointer.fixture.ts';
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

const LIFT_OFF: DatePickerProps = {
  label: 'Lift-off',
  granularity: 'minute',
  value: '2026-10-29T09:00',
  defaultValue: '2026-10-29T09:00',
  onChange: () => undefined
};

const WEEK: DateRangePickerProps = {
  label: 'Week',
  value: ['2026-10-12', '2026-10-18'],
  defaultValue: ['2026-10-12', '2026-10-18'],
  onChange: () => undefined
};

/** A small control's face, `control.sm`, a calendar day's edge, and a finger's reach, `touchTarget`. */
const SMALL_FACE_PX = 28;
const DAY_PX = 36;
const TOUCH_TARGET_PX = 44;
/** A phone's width, where the fields stack and their digit groups sit closest. */
const PHONE_LINE_PX = 320;

/*
 * Tests.
 */

test("on a touch screen the calendar's buttons keep their faces and reach a finger's size, and its days stay full size", async () => {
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

test('a disabled date and range need no callback, rest unavailable, and wake unavailable', async () => {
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

test('a calendar button keeps its feedback after a finger opens the picker', async () => {
  const screen = await render(<DatePicker {...LAUNCH} />);
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();

  await expectOverlayFeedback({
    trigger: screen.getByRole('button', {name: 'Calendar Launch'}),
    overlay: screen.getByRole('dialog'),
    property: 'backgroundColor',
    pointer: 'touch',
    treatment: 'hover'
  });
});

test('on a touch screen every digit group is a target of at least 24 px or clear of its neighbours', async () => {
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
