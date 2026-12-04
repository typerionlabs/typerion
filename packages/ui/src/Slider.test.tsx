import '#/index.css';
import {useEffect, useState} from 'react';
import {flushSync} from 'react-dom';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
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

/*
 * Tests.
 */

test('an arrow moves the slider once even when the page renders between the native move and its change', async () => {
  const onChange = vi.fn();
  const screen = await render(<RenderingOnInput onChange={onChange} />);
  const input = screen.getByRole('slider', {name: 'Speed'});

  (input.element() as HTMLInputElement).focus();
  await userEvent.keyboard('{ArrowRight}');

  expect(onChange.mock.calls).toEqual([[5]]);
  await expect.element(input).toHaveValue('5');
});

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

test('Enter before hydration commits a number even while its box keeps focus', async () => {
  const server = renderOnServer(<KeptSlider {...SPEED} />);
  const box = queryServerElement<HTMLInputElement>(server.container, 'input[type="text"]');

  await userEvent.fill(box, '7');
  await userEvent.keyboard('{Enter}');
  await server.hydrate();

  await expect.element(page.getByRole('slider', {name: 'Speed'})).toHaveValue('7');
  await expect.element(page.elementLocator(box)).toHaveFocus();
});

test('typing after an early Enter starts a new draft rather than committing it on hydration', async () => {
  const server = renderOnServer(<KeptSlider {...SPEED} />);
  const box = queryServerElement<HTMLInputElement>(server.container, 'input[type="text"]');

  await userEvent.fill(box, '7');
  await userEvent.keyboard('{Enter}');
  await userEvent.fill(box, '8');
  await server.hydrate();

  await expect.element(page.getByRole('slider', {name: 'Speed'})).toHaveValue('7');
  await expect.element(page.elementLocator(box)).toHaveValue('8');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('slider', {name: 'Speed'})).toHaveValue('8');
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
 * A slider whose page renders as soon as any input event starts, before the slider hears it, as a page
 * does when another listener's work flushes a pending render first.
 */
function RenderingOnInput({onChange}: {readonly onChange: (value: number) => void}) {
  const [value, setValue] = useState(SPEED.value);
  const [, setRenders] = useState(0);
  useEffect(() => {
    const render = (): void => flushSync(() => setRenders(count => count + 1));
    document.addEventListener('input', render, true);
    return () => document.removeEventListener('input', render, true);
  }, []);
  return (
    <Slider
      {...SPEED}
      value={value}
      onChange={next => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}
