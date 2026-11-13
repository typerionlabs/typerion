import '#/index.css';
import {act, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {computePointAlong, swipeFinger} from '#/pointer.fixture.ts';
import {Slider} from '#/Slider.tsx';
import type {SliderProps} from '#/Slider.tsx';
import {readThumbPx} from '#/sliderInput.ts';
import {SLIDER_VARS} from '#/theme/controlVars.ts';

/*
 * Constants.
 */

const SPEED: SliderProps = {
  label: 'Speed',
  value: 4,
  onChange: () => undefined,
  min: 0,
  max: 10,
  step: 1,
  defaultValue: 4,
  unit: 'm/s'
};

/** Far enough for any browser to take a swipe as a scroll. */
const SWIPE_PX = 120;
const TOUCH_TARGET_PX = 44;
const THUMB_NUDGE_PX = 4;

/*
 * Tests.
 */

test("a typed value's full touch target stays clear of its track", async () => {
  const screen = await render(<Slider {...SPEED} />);
  await document.fonts.ready;
  const typed = screen.getByRole('textbox', {name: 'Speed, typed'}).element().getBoundingClientRect();
  const track = screen.getByRole('slider', {name: 'Speed'}).element().getBoundingClientRect();

  expect(typed.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(typed.bottom).toBeLessThanOrEqual(track.top);
});

test('disabling a held touch ends its drag until a fresh touch', async () => {
  const onChange = vi.fn();
  const screen = await render(<Slider {...SPEED} value={0} onChange={onChange} />);
  const input = screen.getByRole('slider', {name: 'Speed'}).element();
  const start = computePointAlong(input, 0.02);
  const end = computePointAlong(input, 0.98);
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const toScreen = (point: {x: number; y: number}) => ({
    x: (frame?.left ?? 0) + point.x * scale,
    y: (frame?.top ?? 0) + point.y * scale
  });

  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [toScreen(start)]});
  await expect.element(page.elementLocator(input)).toHaveAttribute('data-pressed', '');
  await screen.rerender(<Slider {...SPEED} value={0} onChange={onChange} isDisabled />);
  await expect.element(page.elementLocator(input)).not.toHaveAttribute('data-pressed');
  await screen.rerender(<Slider {...SPEED} value={0} onChange={onChange} />);
  onChange.mockClear();
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [toScreen(end)]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  expect(onChange).not.toHaveBeenCalled();

  await swipeFinger(start, end);
  expect(onChange).toHaveBeenLastCalledWith(10);
});

test('a touch held through hydration cannot resume after disabling the slider', async () => {
  function Page() {
    const [isDisabled, setDisabled] = useState(false);
    const [value, setValue] = useState(0);
    return (
      <>
        <button name="disable" onClick={() => setDisabled(true)}>
          Disable
        </button>
        <button name="enable" onClick={() => setDisabled(false)}>
          Enable
        </button>
        <Slider {...SPEED} value={value} onChange={setValue} isDisabled={isDisabled} />
      </>
    );
  }
  const server = renderOnServer(<Page />);
  const input = queryServerElement<HTMLInputElement>(server.container, 'input[type="range"]');
  const start = computePointAlong(input, 0.02);
  const end = computePointAlong(input, 0.98);
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const toScreen = (point: {x: number; y: number}) => ({
    x: (frame?.left ?? 0) + point.x * scale,
    y: (frame?.top ?? 0) + point.y * scale
  });

  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [toScreen(start)]});
  await server.hydrate();
  const continued = computePointAlong(input, 0.4);
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [toScreen(continued)]});
  await expect.element(page.elementLocator(input)).toHaveValue('4');
  await act(async () =>
    queryServerElement<HTMLButtonElement>(server.container, 'button[name="disable"]').click()
  );
  await expect.element(page.elementLocator(input)).toBeDisabled();
  await act(async () =>
    queryServerElement<HTMLButtonElement>(server.container, 'button[name="enable"]').click()
  );
  await expect.element(page.elementLocator(input)).toBeEnabled();
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [toScreen(end)]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

  await expect.element(page.elementLocator(input)).toHaveValue('4');
  await swipeFinger(continued, end);
  await expect.element(page.elementLocator(input)).toHaveValue('10');
});

test('under a finger, a drag on the thumb moves the slider, and a swipe that starts on its track scrolls the page', async () => {
  const onChange = vi.fn();
  const screen = await render(<Slider {...SPEED} value={0} onChange={onChange} />, {
    container: makePageScroll()
  });
  const input = screen.getByRole('slider', {name: 'Speed'}).element();

  await swipeFinger(computePointAlong(input, 0.02), computePointAlong(input, 0.98));
  expect(onChange).toHaveBeenLastCalledWith(10);
  onChange.mockClear();

  const onTrack = computePointAlong(input, 0.7);
  await swipeFinger(onTrack, {x: onTrack.x, y: onTrack.y - SWIPE_PX});
  await expect.poll(() => window.scrollY).toBeGreaterThan(0);
  expect(onChange).not.toHaveBeenCalled();
});

test('a touch lost to another window stops writing until a fresh touch', async () => {
  const screen = await render(<KeptSlider />);
  const input = screen.getByRole('slider', {name: 'Speed'}).element();
  const start = computePointAlong(input, 0.02);
  const end = computePointAlong(input, 0.98);
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const toScreen = (point: {x: number; y: number}) => ({
    x: (frame?.left ?? 0) + point.x * scale,
    y: (frame?.top ?? 0) + point.y * scale
  });
  try {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [toScreen(start)]});
    await expect.element(page.elementLocator(input)).toHaveAttribute('data-pressed', '');
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [toScreen(end)]});
    await expect.element(page.elementLocator(input)).toHaveValue('0');
    await expect.element(page.elementLocator(input)).not.toHaveAttribute('data-pressed');
  } finally {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    window.dispatchEvent(new Event('focus'));
  }

  await swipeFinger(start, end);
  await expect.element(page.elementLocator(input)).toHaveValue('10');
});

// The input's computed halo exposes the thumb's paint while native thumb styles remain opaque.
test('a finger rings the thumb while dragging and leaves no hover ring after release', async () => {
  const screen = await render(<KeptSlider />);
  await document.fonts.ready;
  const input = screen.getByRole('slider', {name: 'Speed'}).element();
  const box = input.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const start = {
    x: (frame?.left ?? 0) + (box.left + readThumbPx() / 2) * scale,
    y: (frame?.top ?? 0) + (box.top + box.height / 2) * scale
  };
  const readShadow = () => getComputedStyle(input).getPropertyValue(SLIDER_VARS.halo);
  const rest = readShadow();

  try {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [start]});
    await cdp().send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x: start.x + THUMB_NUDGE_PX * scale, y: start.y}]
    });
    await expect.poll(readShadow).not.toBe(rest);
  } finally {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  }
  await expect.poll(readShadow).toBe(rest);
});

/*
 * Helpers.
 */

function KeptSlider() {
  const [value, setValue] = useState(0);
  return <Slider {...SPEED} value={value} onChange={setValue} />;
}

/**
 * A container with room below it, so the page can scroll.
 * @sideEffect Adds the container to the document, and removes it after the test.
 */
function makePageScroll(): HTMLElement {
  const container = document.createElement('div');
  container.style.paddingBlock = '40px 300vh';
  document.body.append(container);
  onTestFinished(() => {
    container.remove();
    window.scrollTo(0, 0);
  });
  return container;
}
