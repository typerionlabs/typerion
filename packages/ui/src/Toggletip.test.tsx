import '#/index.css';
import {Component} from 'react';
import type {ReactNode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Link} from '#/Link.tsx';
import {Toggletip} from '#/Toggletip.tsx';

/*
 * Types.
 */

type CaughtProps = {onError: (error: Error) => void; children: ReactNode};

/*
 * Constants.
 */

/** The measure a tip's sentences wrap at, 16rem. */
const TIP_MEASURE_PX = 256;

/** Past the moment React Aria presses a control itself when the pointer lifts with no click. */
const PRESS_FALLBACK_MS = 150;

const TIP = 'You have 100 notebooks, the most an account holds. Delete one to make room.';

/*
 * Tests.
 */

test('a toggletip describes its control while closed, a click opens it at a measure, and another closes it', async () => {
  const screen = await render(
    <Toggletip tip={TIP}>
      <Button aria-disabled>New notebook</Button>
    </Toggletip>
  );
  const button = screen.getByRole('button', {name: 'New notebook'});
  await expect.element(button).toHaveAccessibleDescription(TIP);

  await userEvent.click(button, {force: true});
  const tooltip = screen.getByRole('tooltip', {includeHidden: true});
  await expect.element(tooltip).toHaveTextContent(TIP);
  expect(tooltip.element().getBoundingClientRect().width).toBeLessThanOrEqual(TIP_MEASURE_PX);
  await userEvent.click(button, {force: true});

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
});

test('the click outside that closes a toggletip does nothing else, then or later', async () => {
  const onPressBehind = vi.fn();
  const screen = await render(
    <>
      <Button onPress={onPressBehind}>Run</Button>
      <Toggletip tip={TIP}>
        <Button aria-disabled>New notebook</Button>
      </Toggletip>
    </>
  );
  await userEvent.click(screen.getByRole('button', {name: 'New notebook'}), {force: true});
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeVisible();

  await userEvent.click(screen.getByRole('button', {name: 'Run'}));

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  await wait(PRESS_FALLBACK_MS);
  expect(onPressBehind).not.toHaveBeenCalled();
});

test('a tap opens a toggletip, and the tap outside that closes it does nothing else', async () => {
  await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
  onTestFinished(async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
  });
  const onPressBehind = vi.fn();
  const screen = await render(
    <>
      <Button onPress={onPressBehind}>Run</Button>
      <Toggletip tip={TIP}>
        <Button aria-disabled>New notebook</Button>
      </Toggletip>
    </>
  );
  await tap(screen.getByRole('button', {name: 'New notebook'}).element());
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeVisible();

  await tap(screen.getByRole('button', {name: 'Run'}).element());

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  await wait(PRESS_FALLBACK_MS);
  expect(onPressBehind).not.toHaveBeenCalled();
});

test('Escape closes a toggletip a click opened', async () => {
  const screen = await render(
    <Toggletip tip={TIP}>
      <Button aria-disabled>New notebook</Button>
    </Toggletip>
  );
  await userEvent.click(screen.getByRole('button', {name: 'New notebook'}), {force: true});
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeVisible();

  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
});

test('a toggletip fails loudly around a control it could not describe', async () => {
  const errors: Error[] = [];
  await render(
    <>
      <Caught onError={error => errors.push(error)}>
        <Toggletip tip={TIP}>
          <Link href="/new">New notebook</Link>
        </Toggletip>
      </Caught>
      <Caught onError={error => errors.push(error)}>
        <Toggletip tip={TIP}>
          <Button aria-describedby="elsewhere">New notebook</Button>
        </Toggletip>
      </Caught>
    </>
  );

  await expect
    .poll(() => errors.map(error => error.message))
    .toEqual([
      'A toggletip describes one `Button`. Wrap the control in a `Button`.',
      'A toggletip describes its `Button`, so the button takes no `aria-describedby` of its own.'
    ]);
});

/*
 * Helpers.
 */

/** Reports what its children throw while rendering, and draws nothing in their place. */
class Caught extends Component<CaughtProps, {hasError: boolean}> {
  override state = {hasError: false};

  static getDerivedStateFromError() {
    return {hasError: true};
  }

  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  override render() {
    return this.state.hasError ? undefined : this.props.children;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Taps the middle of `element` with a finger, as a touch screen does.
 * @sideEffect Dispatches touch events to the page.
 */
async function tap(element: Element): Promise<void> {
  const box = element.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const point = {
    x: (frame?.left ?? 0) + (box.left + box.width / 2) * scale,
    y: (frame?.top ?? 0) + (box.top + box.height / 2) * scale
  };
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}
