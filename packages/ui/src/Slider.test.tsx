import '#/index.css';
import {act, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {computePointAlong, emulateTouchScreen, swipeFinger} from '#/pointer.fixture.ts';
import {Slider} from '#/Slider.tsx';
import type {SliderProps} from '#/Slider.tsx';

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

/*
 * Tests.
 */

test('a disabled slider needs no callback and its controls are unavailable', async () => {
  const {onChange: _onChange, ...props} = SPEED;
  const screen = await render(<Slider {...props} value={7} isDisabled />);

  await expect.element(screen.getByRole('slider', {name: 'Speed'})).toBeDisabled();
  await expect.element(screen.getByRole('textbox', {name: 'Speed, typed'})).toBeDisabled();
  await expect.element(screen.getByRole('button', {name: 'Reset Speed'})).toBeDisabled();
});

test('input captured before hydration is discarded if the slider hydrates disabled', async () => {
  function Page() {
    const [isDisabled, setDisabled] = useState(true);
    const [value, setValue] = useState(SPEED.value);
    return (
      <>
        <button onClick={() => setDisabled(false)}>Enable</button>
        <Slider {...SPEED} value={value} onChange={setValue} isDisabled={isDisabled} />
      </>
    );
  }
  const server = renderOnServer(<Page />);
  const input = queryServerElement<HTMLInputElement>(server.container, 'input[type="range"]');

  input.disabled = false;
  await userEvent.click(input, {position: {x: input.getBoundingClientRect().width - 2, y: 12}});
  input.disabled = true;
  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));

  await expect.element(page.elementLocator(input)).toHaveValue('4');
  await expect.element(page.getByRole('textbox', {name: 'Speed, typed'})).toHaveValue('4');
});

test('disabling a held touch ends its drag until a fresh touch', async () => {
  await emulateTouchScreen();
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
  await emulateTouchScreen();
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

test('a reversed slider moves with its thumb: the right arrow lowers it and up raises it', async () => {
  const screen = await render(<KeptSlider {...SPEED} isReversed />);
  const input = screen.getByRole('slider', {name: 'Speed'});

  await userEvent.click(input);
  await userEvent.keyboard('{End}{ArrowRight}');
  await expect.element(input).toHaveValue('9');

  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  await expect.element(input).toHaveValue('10');
  await expect.element(input).toHaveAttribute('aria-valuetext', '10 m/s');
});

test('a typed number moves the slider, held to its bounds, and text that is no number puts the value back', async () => {
  const onChange = vi.fn();
  const screen = await render(<Slider {...SPEED} onChange={onChange} />);
  const box = screen.getByRole('textbox', {name: 'Speed, typed'});

  await userEvent.fill(box, '25');
  await userEvent.keyboard('{Enter}');
  expect(onChange).toHaveBeenLastCalledWith(10);

  await userEvent.fill(box, 'fast');
  await userEvent.keyboard('{Enter}');
  await expect.element(box).toHaveValue('4');
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('a log slider moves by orders of magnitude, and no arrow key is dead on it', async () => {
  const screen = await render(
    <KeptSlider
      {...SPEED}
      label="Mass"
      min={0.01}
      max={100}
      step={undefined}
      value={1}
      defaultValue={1}
      scale="log"
    />
  );
  const input = screen.getByRole('slider', {name: 'Mass'});

  await userEvent.click(screen.getByRole('textbox', {name: 'Mass, typed'}));
  await userEvent.keyboard('{Tab}{ArrowRight}');

  await expect.element(input).toHaveAttribute('aria-valuetext', '1.1 m/s');
});

test('a press on the track before the page hydrates moves the slider, and survives hydration', async () => {
  const server = renderOnServer(<KeptSlider {...SPEED} />);
  const input = queryServerElement<HTMLInputElement>(server.container, 'input[type="range"]');

  await userEvent.click(input, {position: {x: input.getBoundingClientRect().width - 2, y: 12}});
  await server.hydrate();

  await expect.element(page.elementLocator(input)).toHaveValue('10');
  await expect.element(page.elementLocator(input)).toHaveAttribute('aria-valuetext', '10 m/s');
  await expect.element(page.getByRole('textbox', {name: 'Speed, typed'})).toHaveValue('10');
});

test('once the page has hydrated, a move that keeps its text keeps its value text', async () => {
  const server = renderOnServer(
    <KeptSlider
      {...SPEED}
      label="Mass"
      min={0.01}
      max={100}
      step={undefined}
      value={1}
      defaultValue={1}
      scale="log"
    />
  );
  await server.hydrate();
  const input = queryServerElement<HTMLInputElement>(server.container, 'input[type="range"]');

  // One log position up, which rounds back to the same value.
  setNativeValue(input, '501');

  await expect.element(page.elementLocator(input)).toHaveAttribute('aria-valuetext', '1 m/s');
});

test("a number typed before the page hydrates is read in the reader's locale", async () => {
  const restoreLanguage = pretendLanguage('de-DE');
  onTestFinished(restoreLanguage);
  const server = renderOnServer(<KeptSlider {...SPEED} step={undefined} />);
  const box = queryServerElement<HTMLInputElement>(server.container, 'input[type="text"]');

  box.focus();
  box.select();
  await userEvent.keyboard('1,5');
  box.blur();
  await server.hydrate();

  await expect.element(page.getByRole('slider', {name: 'Speed'})).toHaveValue('1.5');
});

test('typing still going on as the page hydrates is left for the reader to finish', async () => {
  const server = renderOnServer(<KeptSlider {...SPEED} step={undefined} />);
  const box = queryServerElement<HTMLInputElement>(server.container, 'input[type="text"]');

  box.focus();
  box.select();
  await userEvent.keyboard('0.');
  await server.hydrate();
  await expect.element(page.elementLocator(box)).toHaveValue('0.');
  await userEvent.keyboard('5{Enter}');

  await expect.element(page.getByRole('slider', {name: 'Speed'})).toHaveValue('0.5');
});

test('under a finger, a drag on the thumb moves the slider, and a swipe that starts on its track scrolls the page', async () => {
  await emulateTouchScreen();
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

/*
 * Helpers.
 */

/** The slider with its own value, as a page keeps it. */
function KeptSlider(props: SliderProps) {
  const [value, setValue] = useState(props.value);
  return <Slider {...props} value={value} onChange={setValue} />;
}

/**
 * Sets a native input's value as the browser does when the reader moves it, and says so.
 * @sideEffect Changes `input` and dispatches an input event.
 */
function setNativeValue(input: HTMLInputElement, value: string): void {
  // Through the prototype's setter, past the one React puts on the element, so React hears a change.
  Reflect.set(HTMLInputElement.prototype, 'value', value, input);
  input.dispatchEvent(new Event('input', {bubbles: true}));
}

/**
 * Makes the browser report `language` as the reader's, until the returned function puts it back.
 * @sideEffect Shadows `navigator.language`.
 */
function pretendLanguage(language: string): () => void {
  Object.defineProperty(navigator, 'language', {value: language, configurable: true});
  return () => {
    Reflect.deleteProperty(navigator, 'language');
  };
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
