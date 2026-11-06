import '#/index.css';
import {lazy, Suspense, useId} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {useLazyPicker} from '#/lazyPicker.ts';
import {computePointAlong, pressMouse, releaseMouse} from '#/pointer.fixture.ts';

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
  return function Field() {
    const fieldId = useId();
    const {hostRef, isWanted, restingButton, pickerStart} = useLazyPicker(`${fieldId}-picker`, {
      name: 'Picker',
      labelId: `${fieldId}-label`,
      preload: () => load.promise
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
function OpenWhenAsked({isOpenAtStart}: {isOpenAtStart: boolean}) {
  return (
    <>
      <button type="button">Woken</button>
      {isOpenAtStart && (
        <div role="dialog" aria-label="Line">
          Picking
        </div>
      )}
    </>
  );
}
