import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {computePointAlong, swipeFinger} from '#/pointer.fixture.ts';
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

/** The actual control line inside a 320px Preview, after its page gutters. */
const CONTROL_LINE_PX = 264;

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

test('under a finger, a swipe that starts beside the thumbs leaves the pair as it was', async () => {
  const onChange = vi.fn();
  const screen = await render(<RangeSlider {...YEARS} onChange={onChange} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();
  const between = computePointAlong(track, 0.45);

  await swipeFinger(between, {x: between.x + 40, y: between.y - 80});
  expect(onChange).not.toHaveBeenCalled();

  await swipeFinger(computePointAlong(track, 0.6), computePointAlong(track, 0.9));
  expect(onChange).toHaveBeenLastCalledWith([2, 9]);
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
