import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {readMediaQuery, useMediaQuery} from '#/lib/mediaQuery.ts';

/*
 * Constants.
 */

const QUERY = '(prefers-contrast: more)';

/*
 * Tests.
 */

afterEach(() => vi.restoreAllMocks());

test('imperative and live readers reuse one query and live readers release their subscription', async () => {
  const media = Object.assign(new EventTarget(), {matches: false, media: QUERY}) as MediaQueryList;
  const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue(media);
  const add = vi.spyOn(media, 'addEventListener');
  const remove = vi.spyOn(media, 'removeEventListener');
  expect(readMediaQuery(QUERY)).toBe(media);
  const screen = await render(createElement(Preference));
  await expect.element(screen.getByRole('status')).toHaveTextContent('normal');
  expect(matchMedia).toHaveBeenCalledExactlyOnceWith(QUERY);

  Object.defineProperty(media, 'matches', {value: true, configurable: true});
  media.dispatchEvent(new Event('change'));

  await expect.element(screen.getByRole('status')).toHaveTextContent('more');
  await screen.unmount();
  expect(renderToString(createElement(Preference))).toContain('normal');
  expect(remove.mock.calls).toEqual(add.mock.calls);
});

/*
 * Helpers.
 */

function Preference() {
  const matches = useMediaQuery(QUERY);
  return createElement('span', {role: 'status'}, matches ? 'more' : 'normal');
}
