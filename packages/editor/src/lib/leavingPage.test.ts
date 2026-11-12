import {afterEach, expect, test} from 'vitest';

import {checkIsLeaving, followLeavingPage, subscribeLeaving} from '#/lib/leavingPage.ts';

/*
 * Constants.
 */

const [SOURCE] = Object.values(
  import.meta.glob<string>('./leavingPage.ts', {query: '?raw', import: 'default', eager: true})
);

/*
 * Tests.
 */

afterEach(() => {
  followLeavingPage()();
});

test('a route module that fails to load as the page is left is let go, so the router never reloads over the navigation', () => {
  followLeavingPage();
  window.dispatchEvent(new Event('beforeunload'));

  expect(checkIsLeaving()).toBe(true);
  expect(firePreloadError()).toBe('prevented');
});

test('a route module that fails while the reader stays is left to the router, whose reload recovers a module a deploy removed', () => {
  followLeavingPage();

  expect(checkIsLeaving()).toBe(false);
  expect(firePreloadError()).toBe('left to the router');
});

test.for(['pointerdown', 'keydown', 'pageshow'])(
  'a reader still here after a %s, as after a download or a cancelled prompt, gets the router back',
  type => {
    followLeavingPage();
    window.dispatchEvent(new Event('beforeunload'));
    window.dispatchEvent(new Event(type));

    expect(checkIsLeaving()).toBe(false);
    expect(firePreloadError()).toBe('left to the router');
  }
);

test('a subscriber hears the page start and stop being left, so a hidden error page shows again', () => {
  followLeavingPage();
  const heard: boolean[] = [];
  const stop = subscribeLeaving(() => heard.push(checkIsLeaving()));
  window.dispatchEvent(new Event('beforeunload'));
  window.dispatchEvent(new Event('pointerdown'));
  stop();
  window.dispatchEvent(new Event('beforeunload'));

  expect(heard).toEqual([true, false]);
});

test('following twice registers once, and stopping lets every later failure reach the router', () => {
  const stop = followLeavingPage();

  expect(followLeavingPage()).toBe(stop);
  stop();
  window.dispatchEvent(new Event('beforeunload'));
  expect(checkIsLeaving()).toBe(false);
  expect(firePreloadError()).toBe('left to the router');
});

test("the module imports nothing, so a host's router carries nothing else on every first load", () => {
  expect(SOURCE).toContain('export function followLeavingPage');
  expect(SOURCE).not.toMatch(/^\s*(?:import|export\s.*\sfrom)\b/m);
});

/*
 * Helpers.
 */

/** Fires Vite's preload failure as its helper does, and says what became of it. */
function firePreloadError(): 'prevented' | 'left to the router' {
  const isDispatched = window.dispatchEvent(new Event('vite:preloadError', {cancelable: true}));
  return isDispatched ? 'left to the router' : 'prevented';
}
