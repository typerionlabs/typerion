import {describe, expect, test} from 'vite-plus/test';

import {checkOwnsViewFrame, computeFrameUrl, readFrameTheme, readRuntimeFileSource} from '#/frames.ts';

/*
 * Tests.
 */

describe('checkOwnsViewFrame', () => {
  test('distinguishes an empty owned shell from an absent or undefined shell', () => {
    const cell = {name: 'view', javascript: ''};

    expect(checkOwnsViewFrame(cell)).toBe(false);
    expect(checkOwnsViewFrame({...cell, viewShell: undefined})).toBe(false);
    expect(checkOwnsViewFrame({...cell, viewShell: {html: '', css: ''}})).toBe(true);
  });
});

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

describe('readRuntimeFileSource', () => {
  test('reads the shared origin only from a runtime frame URL that names it, and the CDNs otherwise', () => {
    const options = {appOrigin: 'http://127.0.0.1:5173', theme: 'light'} as const;
    const shared = computeFrameUrl('runtime', 'http://sandbox.localhost:5174', {
      ...options,
      runtimeFiles: 'shared'
    });
    const cdn = computeFrameUrl('runtime', 'http://sandbox.localhost:5174', {
      ...options,
      runtimeFiles: 'cdn'
    });

    expect(readRuntimeFileSource(shared)).toBe('shared');
    expect(readRuntimeFileSource(cdn)).toBe('cdn');
    expect(new URL(cdn).searchParams.has('runtime-files')).toBe(false);
    expect(readRuntimeFileSource(`${cdn}&runtime-files=other`)).toBe('cdn');
  });
});
