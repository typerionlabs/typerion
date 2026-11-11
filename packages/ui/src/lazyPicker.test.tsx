import '#/index.css';
import {lazy, Suspense, useId} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {useLazyPicker} from '#/lazyPicker.ts';
import {computePointAlong, pressMouse, releaseMouse} from '#/pointer.fixture.ts';
import type {ControlAvailability} from '#/types/controls.ts';

/*
 * Types.
 */

/** A picker's load the test lets finish when it chooses. */
type HeldLoad = {promise: Promise<void>; finish: () => void};

/*
 * Tests.
 */

test('a click on the field while the picker loads opens the picker once it has', async () => {
  const load = holdLoad();
  const Field = makeField(load);
  const screen = await render(<Field />);

  await userEvent.click(screen.getByRole('button', {name: 'Picker Line'}));
  load.finish();

  await expect.element(page.getByRole('dialog', {name: 'Line'})).toBeVisible();
});

test('a press on the field as the picker takes its place opens the picker as the press ends', async () => {
  const load = holdLoad();
  const Field = makeField(load);
  const screen = await render(<Field />);
  const onField = computePointAlong(screen.getByRole('button', {name: 'Picker Line'}).element(), 0.5);

  await pressMouse(onField);
  load.finish();
  await expect.element(screen.getByText('Woken')).toBeInTheDocument();
  await releaseMouse(onField);

  await expect.element(page.getByRole('dialog', {name: 'Line'})).toBeVisible();
});

test('a click while the picker loads, then disabling and enabling, opens nothing once it has', async () => {
  const load = holdLoad();
  const Field = makeField(load);
  const screen = await render(<Field availability="enabled" />);

  await userEvent.click(screen.getByRole('button', {name: 'Picker Line'}));
  await screen.rerender(<Field availability="disabled" />);
  await screen.rerender(<Field availability="enabled" />);
  load.finish();

  await expect.element(screen.getByText('Woken')).toBeInTheDocument();
  await expect.element(page.getByRole('dialog', {name: 'Line'})).not.toBeInTheDocument();
  await expect.element(screen.getByText('Woken')).not.toHaveFocus();
});

test('a press begun before disabling and enabling opens nothing as it ends on the woken picker', async () => {
  const load = holdLoad();
  const Field = makeField(load);
  const screen = await render(<Field availability="enabled" />);
  const onField = computePointAlong(screen.getByRole('button', {name: 'Picker Line'}).element(), 0.5);

  await pressMouse(onField);
  await screen.rerender(<Field availability="disabled" />);
  await screen.rerender(<Field availability="enabled" />);
  load.finish();
  await expect.element(screen.getByText('Woken')).toBeInTheDocument();
  await releaseMouse(onField);

  await expect.element(page.getByRole('dialog', {name: 'Line'})).not.toBeInTheDocument();
});

test('a disabled resting button is unavailable, and a press before hydration opens nothing', async () => {
  const load = holdLoad();
  const Field = makeField(load);
  const server = renderOnServer(<Field availability="disabled" />);
  const resting = queryServerElement<HTMLButtonElement>(server.container, 'button');

  await expect.element(page.elementLocator(resting)).toBeDisabled();
  // The head script skips a disabled button, so the press is recorded as if it were enabled.
  resting.disabled = false;
  await userEvent.click(resting);
  resting.disabled = true;
  await server.hydrate();
  load.finish();

  await expect.element(page.getByText('Woken')).toBeInTheDocument();
  await expect.element(page.getByRole('dialog', {name: 'Line'})).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

function holdLoad(): HeldLoad {
  const held = {finish: () => undefined as void};
  const promise = new Promise<void>(resolve => {
    held.finish = resolve;
  });
  return {promise, finish: () => held.finish()};
}

/** A field as a lazy picker's is drawn, whose picker loads when `load` finishes. */
function makeField(load: HeldLoad) {
  const Picker = lazy(() => load.promise.then(() => ({default: OpenWhenAsked})));
  return function Field({availability = 'enabled'}: {availability?: ControlAvailability}) {
    const fieldId = useId();
    const {hostRef, isWanted, restingButton, pickerStart} = useLazyPicker(`${fieldId}-picker`, {
      name: 'Picker',
      labelId: `${fieldId}-label`,
      preload: () => load.promise,
      availability
    });
    const resting = <button {...restingButton}>Resting</button>;
    return (
      <div>
        <span id={`${fieldId}-label`}>Line</span>
        <div ref={hostRef}>
          <Suspense fallback={resting}>{isWanted ? <Picker {...pickerStart} /> : resting}</Suspense>
        </div>
      </div>
    );
  };
}

/** A stand-in for a picker, which shows its popover when asked to open at the start. */
function OpenWhenAsked({
  isOpenAtStart,
  isFocusedAtStart
}: {
  isOpenAtStart: boolean;
  isFocusedAtStart: boolean;
}) {
  return (
    <>
      <button type="button" autoFocus={isFocusedAtStart}>
        Woken
      </button>
      {isOpenAtStart && (
        <div role="dialog" aria-label="Line">
          Picking
        </div>
      )}
    </>
  );
}
