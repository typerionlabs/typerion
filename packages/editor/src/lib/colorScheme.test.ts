import {afterEach, expect, test, vi} from 'vitest';

import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';

/*
 * Tests.
 */

afterEach(() => {
  document.documentElement.classList.remove('dark', 'light');
  vi.restoreAllMocks();
});

test("a page the design system pins to a scheme paints its frames in that scheme, whatever the system's", () => {
  document.documentElement.classList.add('dark');
  expect(readFrameTheme()).toBe('dark');

  document.documentElement.classList.replace('dark', 'light');
  expect(readFrameTheme()).toBe('light');
});

test('system changes respect the pinned theme and subscriptions stop after disposal', async () => {
  const media = Object.assign(new EventTarget(), {matches: false}) as MediaQueryList;
  vi.spyOn(window, 'matchMedia').mockReturnValue(media);
  const onChange = vi.fn();
  const stop = subscribeToFrameTheme(onChange);
  Object.defineProperty(media, 'matches', {value: true, configurable: true});
  media.dispatchEvent(new Event('change'));
  expect(onChange).toHaveBeenLastCalledWith('dark');

  document.documentElement.classList.add('light');
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith('light'));
  stop();
  onChange.mockClear();
  document.documentElement.classList.remove('light');
  media.dispatchEvent(new Event('change'));
  await Promise.resolve();
  expect(onChange).not.toHaveBeenCalled();
});
