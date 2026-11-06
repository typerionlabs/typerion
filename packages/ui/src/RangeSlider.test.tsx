import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {computePointAlong, dragMouse, emulateTouchScreen, swipeFinger} from '#/pointer.fixture.ts';
import {RangeSlider} from '#/RangeSlider.tsx';
import type {RangeSliderProps} from '#/RangeSlider.tsx';
import {SLIDER_VARS} from '#/theme/controlVars.ts';

/*
 * Constants.
 */

const YEARS: RangeSliderProps = {
  label: 'Years',
  value: [2, 6],
  onChange: () => undefined,
  min: 0,
  max: 10,
  step: 1,
  defaultValue: [2, 6]
};

/*
 * Tests.
 */

test('a thumb dragged past the other takes its place, so the pair reads low then high, and focus follows it', async () => {
  const onChange = vi.fn();
  const screen = await render(<KeptRange {...YEARS} onChange={onChange} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();

  await dragMouse(computePointAlong(track, 0.2), computePointAlong(track, 0.98));

  expect(onChange).toHaveBeenLastCalledWith([6, 10]);
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveFocus();
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('10');
});

test('a reversed pair fills from the left thumb to the right one, which are high then low', async () => {
  const screen = await render(<RangeSlider {...YEARS} isReversed />);
  const track = screen.getByRole('group', {name: 'Years'}).element() as HTMLElement;

  expect(track.style.getPropertyValue(SLIDER_VARS.lowAt)).toBe('0.4');
  expect(track.style.getPropertyValue(SLIDER_VARS.highAt)).toBe('0.8');
});

test("a number typed past the other end swaps the ends, and a reversed thumb's right arrow lowers it", async () => {
  const onChange = vi.fn();
  const screen = await render(<KeptRange {...YEARS} isReversed onChange={onChange} />);

  await userEvent.fill(screen.getByRole('textbox', {name: 'Years, low, typed'}), '9');
  await userEvent.keyboard('{Enter}');
  expect(onChange).toHaveBeenLastCalledWith([6, 9]);

  (screen.getByRole('slider', {name: 'Years, high'}).element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(onChange).toHaveBeenLastCalledWith([6, 8]);
});

test('a thumb moved before the page hydrates keeps its move through hydration', async () => {
  const server = renderOnServer(<KeptRange {...YEARS} />);
  const high = queryServerElement<HTMLInputElement>(server.container, 'input[aria-label="Years, high"]');

  high.focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  await server.hydrate();

  await expect.element(page.elementLocator(high)).toHaveValue('8');
  await expect.element(page.getByRole('textbox', {name: 'Years, high, typed'})).toHaveValue('8');
});

test('both ends moved before the page hydrates keep their moves, by thumb or typed', async () => {
  const server = renderOnServer(<KeptRange {...YEARS} />);
  const low = queryServerElement<HTMLInputElement>(server.container, 'input[aria-label="Years, low"]');
  const high = queryServerElement<HTMLInputElement>(server.container, 'input[aria-label="Years, high"]');

  low.focus();
  await userEvent.keyboard('{ArrowLeft}');
  high.focus();
  await userEvent.keyboard('{ArrowRight}');
  await server.hydrate();

  await expect.element(page.elementLocator(low)).toHaveValue('1');
  await expect.element(page.elementLocator(high)).toHaveValue('7');
});

test('both ends typed before the page hydrates keep what was typed', async () => {
  const server = renderOnServer(<KeptRange {...YEARS} />);
  const [lowBox, highBox] = server.container.querySelectorAll<HTMLInputElement>('input[type="text"]');

  for (const [box, typed] of [
    [lowBox, '0'],
    [highBox, '9']
  ] as const) {
    box?.focus();
    box?.select();
    await userEvent.keyboard(typed);
  }
  highBox?.blur();
  await server.hydrate();

  await expect.element(page.getByRole('slider', {name: 'Years, low'})).toHaveValue('0');
  await expect.element(page.getByRole('slider', {name: 'Years, high'})).toHaveValue('9');
});

test('under a finger, a swipe that starts beside the thumbs leaves the pair as it was', async () => {
  await emulateTouchScreen();
  const onChange = vi.fn();
  const screen = await render(<RangeSlider {...YEARS} onChange={onChange} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();
  const between = computePointAlong(track, 0.45);

  await swipeFinger(between, {x: between.x + 40, y: between.y - 80});
  expect(onChange).not.toHaveBeenCalled();

  await swipeFinger(computePointAlong(track, 0.6), computePointAlong(track, 0.9));
  expect(onChange).toHaveBeenLastCalledWith([2, 9]);
});

/*
 * Helpers.
 */

/** The pair with its own value, as a page keeps it. */
function KeptRange(props: RangeSliderProps) {
  const [value, setValue] = useState(props.value);
  return (
    <RangeSlider
      {...props}
      value={value}
      onChange={next => {
        setValue(next);
        props.onChange(next);
      }}
    />
  );
}
