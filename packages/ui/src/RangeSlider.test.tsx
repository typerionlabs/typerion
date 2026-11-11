import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {
  computePointAlong,
  dragMouse,
  emulateTouchScreen,
  pressMouse,
  releaseMouse,
  swipeFinger
} from '#/pointer.fixture.ts';
import {RangeSlider} from '#/RangeSlider.tsx';
import type {RangeSliderProps} from '#/RangeSlider.tsx';
import {SLIDER_VARS} from '#/theme/controlVars.ts';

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

test('a disabled pair has no editable or track controls', async () => {
  const screen = await render(
    <RangeSlider label="Years" value={[3, 7]} min={0} max={10} step={1} defaultValue={[2, 6]} isDisabled />
  );
  const low = screen.getByRole('slider', {name: 'Years, low'});
  const high = screen.getByRole('slider', {name: 'Years, high'});
  const track = screen.getByRole('group', {name: 'Years'}).element();

  await expect.element(low).toBeDisabled();
  await expect.element(high).toBeDisabled();
  await expect.element(screen.getByRole('textbox', {name: 'Years, low, typed'})).toBeDisabled();
  await expect.element(screen.getByRole('textbox', {name: 'Years, high, typed'})).toBeDisabled();
  await expect.element(screen.getByRole('button', {name: /reset/i})).toBeDisabled();
  await dragMouse(computePointAlong(track, 0.3), computePointAlong(track, 0.9));
  await expect.element(low).toHaveValue('3');
  await expect.element(high).toHaveValue('7');
  expect(track.contains(document.activeElement)).toBe(false);
});

test('disabling a held drag releases it, and re-enabling needs a new gesture', async () => {
  const screen = await render(<KeptRange {...YEARS} />);
  const track = screen.getByRole('group', {name: 'Years'}).element();
  const start = computePointAlong(track, 0.2);
  const end = computePointAlong(track, 0.9);
  await pressMouse(start);
  await screen.rerender(<KeptRange {...YEARS} isDisabled />);
  await screen.rerender(<KeptRange {...YEARS} />);

  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  await cdp().send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: (frame?.left ?? 0) + end.x * scale,
    y: (frame?.top ?? 0) + end.y * scale,
    button: 'left',
    buttons: 1
  });
  await releaseMouse(end);
  await expect.element(screen.getByRole('slider', {name: 'Years, low'})).toHaveValue('2');
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('6');

  await dragMouse(start, end);
  await expect.element(screen.getByRole('slider', {name: 'Years, high'})).toHaveValue('9');
});

test('disabling a held touch ends the pair drag until a fresh touch', async () => {
  await emulateTouchScreen();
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

test('a recorded thumb move is discarded if the pair hydrates disabled', async () => {
  const server = renderOnServer(<InitiallyDisabledRange />);
  const low = queryServerElement<HTMLInputElement>(server.container, 'input[aria-label="Years, low"]');
  low.disabled = false;
  low.focus();
  await userEvent.keyboard('{ArrowRight}');
  low.disabled = true;

  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));
  await expect.element(page.elementLocator(low)).toHaveValue('2');
  await expect.element(page.getByRole('textbox', {name: 'Years, low, typed'})).toHaveValue('2');
});

test('a refused pair cannot return in the first move after disabling', async () => {
  const screen = await render(<RefusingRange availability="enabled" admission="refuse" />);
  const low = screen.getByRole('textbox', {name: 'Years, low, typed'});
  const high = screen.getByRole('textbox', {name: 'Years, high, typed'});
  screen.getByRole('slider', {name: 'Years, low'}).element().focus();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(screen.getByRole('status')).toHaveTextContent('refused');
  await expect.element(low).toHaveValue('2');

  await screen.rerender(<RefusingRange availability="disabled" admission="refuse" />);
  await expect.element(screen.getByRole('status')).toHaveTextContent('refused');
  await screen.rerender(<RefusingRange availability="enabled" admission="accept" />);
  await userEvent.fill(high, '7');
  await userEvent.keyboard('{Enter}');
  await expect.element(low).toHaveValue('2');
  await expect.element(high).toHaveValue('7');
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

function InitiallyDisabledRange() {
  const [isDisabled, setIsDisabled] = useState(true);
  return (
    <>
      <button onClick={() => setIsDisabled(false)}>Enable</button>
      <KeptRange {...YEARS} isDisabled={isDisabled} />
    </>
  );
}

function RefusingRange({
  availability,
  admission
}: {
  readonly availability: 'enabled' | 'disabled';
  readonly admission: 'refuse' | 'accept';
}) {
  const [value, setValue] = useState<RangeSliderProps['value']>(YEARS.value);
  const [lastOutcome, setLastOutcome] = useState<'ready' | 'refused' | 'accepted'>('ready');
  return (
    <>
      <RangeSlider
        {...YEARS}
        value={value}
        isDisabled={availability === 'disabled'}
        onChange={next => {
          setLastOutcome(admission === 'accept' ? 'accepted' : 'refused');
          if (admission === 'accept') {
            setValue(next);
          }
        }}
      />
      <output>{lastOutcome}</output>
    </>
  );
}
