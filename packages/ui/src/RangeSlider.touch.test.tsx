import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {computePointAlong, readTouchReach, swipeFinger, tapFinger} from '#/pointer.fixture.ts';
import {RangeSlider} from '#/RangeSlider.tsx';
import type {RangeSliderProps} from '#/RangeSlider.tsx';

/*
 * Constants.
 */

const YEARS = {
  label: 'Years',
  value: [2, 6],
  onChange: () => undefined,
  min: 0,
  max: 10,
  step: 1,
  defaultValue: [2, 6]
} satisfies RangeSliderProps;

/** A chart pick's range over an axis whose bounds print long. */
const DAYS = {
  label: 'Day of the year',
  value: [-0.000001, 370],
  onChange: () => undefined,
  min: -0.000001,
  max: 370,
  defaultValue: [-0.000001, 370]
} satisfies RangeSliderProps;

/** The actual control line inside a 320px Preview, after its page gutters. */
const CONTROL_LINE_PX = 264;
const SWIPE_PX = 120;

/*
 * Tests.
 */

test("the pair's typed touch targets stay apart and inside their line", async () => {
  const screen = await render(
    <section aria-label="Range line" style={{width: CONTROL_LINE_PX}}>
      <RangeSlider {...YEARS} />
    </section>
  );
  await document.fonts.ready;
  const line = screen.getByRole('region', {name: 'Range line'}).element().getBoundingClientRect();
  const low = screen.getByRole('textbox', {name: 'Years, low, typed'}).element().getBoundingClientRect();
  const high = screen.getByRole('textbox', {name: 'Years, high, typed'}).element().getBoundingClientRect();

  expect(low.left).toBeGreaterThanOrEqual(line.left);
  expect(low.right).toBeLessThanOrEqual(high.left);
  expect(high.right).toBeLessThanOrEqual(line.right);
});

test('a pair and Reset too wide for their line wrap inside it, their touch reaches apart', async () => {
  const screen = await render(
    <section aria-label="Range line" style={{width: CONTROL_LINE_PX}}>
      <RangeSlider {...DAYS} />
    </section>
  );
  await document.fonts.ready;
  const region = screen.getByRole('region', {name: 'Range line'}).element();
  const line = region.getBoundingClientRect();
  const name = screen.getByText('Day of the year', {exact: true}).element().getBoundingClientRect();
  const high = screen.getByRole('textbox', {name: 'Day of the year, high, typed'}).element();
  const reset = screen.getByRole('button', {name: 'Reset Day of the year'}).element();
  const highBox = high.getBoundingClientRect();
  const resetBox = reset.getBoundingClientRect();
  const resetReach = (readTouchReach(reset).height - resetBox.height) / 2;

  expect(region.scrollWidth).toBe(CONTROL_LINE_PX);
  expect(name.right - name.left).toBeGreaterThan(0);
  expect(highBox.right).toBeLessThanOrEqual(line.right);
  expect(resetBox.right).toBeLessThanOrEqual(line.right);
  expect(resetBox.top - resetReach).toBeGreaterThanOrEqual(highBox.bottom);
});

test.each([0.2, 0.45, 0.6])(
  'a vertical swipe starting at %s of a range scrolls without editing',
  async along => {
    const container = document.createElement('div');
    container.style.paddingBlock = '40px 300vh';
    document.body.append(container);
    onTestFinished(() => {
      container.remove();
      window.scrollTo(0, 0);
    });
    const onChange = vi.fn();
    const screen = await render(<RangeSlider {...YEARS} onChange={onChange} />, {container});
    const track = screen.getByRole('group', {name: 'Years'}).element();
    const start = computePointAlong(track, along);
    await swipeFinger(start, {x: start.x + 4, y: start.y - SWIPE_PX});
    await expect.poll(() => window.scrollY).toBeGreaterThan(0);
    expect(onChange).not.toHaveBeenCalled();
    await expect.element(screen.getByRole('slider', {name: 'Years, low'})).toHaveValue('2');
    await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('6');
  }
);

test('a horizontal drag and a track tap move the nearer range thumb', async () => {
  const screen = await render(<KeptRange {...YEARS} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();
  await swipeFinger(computePointAlong(track, 0.6), computePointAlong(track, 0.9));
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('9');
  await tapFinger(track);
  await expect.element(screen.getByRole('slider', {name: 'Years, low'})).toHaveValue('5');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('disabling a held touch ends the pair drag until a fresh touch', async () => {
  const screen = await render(<KeptRange {...YEARS} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();
  const start = computePointAlong(track, 0.2);
  const end = computePointAlong(track, 0.9);
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const toScreen = (point: {x: number; y: number}) => ({
    x: (frame?.left ?? 0) + point.x * scale,
    y: (frame?.top ?? 0) + point.y * scale
  });

  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [toScreen(start)]});
  await expect.element(screen.getByRole('slider', {name: 'Years, low'})).toHaveFocus();
  await screen.rerender(<KeptRange {...YEARS} isDisabled />);
  await screen.rerender(<KeptRange {...YEARS} />);
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [toScreen(end)]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

  await expect.element(screen.getByRole('slider', {name: 'Years, low'})).toHaveValue('2');
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('6');
  await swipeFinger(start, end);
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('9');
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
        props.onChange?.(next);
      }}
    />
  );
}
