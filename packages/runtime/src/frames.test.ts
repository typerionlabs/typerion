import {describe, expect, test} from 'vite-plus/test';

import {computeFrameUrl, readFrameTheme} from '#/frames.ts';

/*
 * Tests.
 */

describe('readFrameTheme', () => {
  test('reads the theme a frame URL names', () => {
    const url = computeFrameUrl('view', 'http://sandbox.localhost:5174', {
      appOrigin: 'http://127.0.0.1:5173',
      theme: 'dark'
    });

    expect(readFrameTheme(url)).toBe('dark');
  });

  test.each(['', '?theme=sepia', '?theme=dark%3B%20color%3A%20red'])('reads no theme from "%s"', search => {
    expect(readFrameTheme(`http://sandbox.localhost:5174/view.html${search}`)).toBeUndefined();
  });
});
