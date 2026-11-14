import {expect, onTestFinished, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';

/*
 * Constants.
 */

const OFF_SCREEN_PX = 10_000;
const LOOK_AHEAD_PX = 200;

/*
 * Tests.
 */

test('reaches a row before it enters the viewport and retires it after that first arrival', async () => {
  const row = document.createElement('div');
  row.textContent = 'Deferred row';
  row.style.marginTop = `${OFF_SCREEN_PX}px`;
  document.body.append(row);
  row.style.marginBottom = `${OFF_SCREEN_PX}px`;
  const onReach = vi.fn();
  const observer = createNearScreenObserver(document, onReach);
  onTestFinished(() => {
    observer.disconnect();
    row.remove();
    window.scrollTo(0, 0);
  });
  observer.observe(row);
  await settleViewport();
  expect(onReach).not.toHaveBeenCalled();

  window.scrollTo(0, row.offsetTop - window.innerHeight - LOOK_AHEAD_PX);
  await expect.poll(() => onReach.mock.calls).toEqual([[row]]);
  expect(row.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  window.scrollTo(0, 0);
  await settleViewport();
  row.scrollIntoView();
  await settleViewport();
  expect(onReach).toHaveBeenCalledExactlyOnceWith(row);
});

/*
 * Helpers.
 */

/** @sideEffect Waits for native intersection delivery after layout. */
async function settleViewport(): Promise<void> {
  const {promise, resolve} = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  await promise;
}
