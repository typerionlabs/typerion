import {describe, expect, test} from 'vite-plus/test';

import {loadChartFont} from '#/sandbox/display/chartFont.ts';
import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';

/*
 * Tests.
 */

describe('loadChartFont', () => {
  test.each([
    ['finds no face', () => Promise.resolve([])],
    [
      'fails to fetch a face',
      () => Promise.reject(new DOMException('A network error occurred.', 'NetworkError'))
    ]
  ])('is a load failure when the browser %s, so only a fresh frame tries again', async (_case, load) => {
    const failure = await loadChartFont({load} as unknown as FontFaceSet).catch((error: unknown) => error);

    expect(checkIsLoadFailure(failure)).toBe(true);
  });
});
