import {expect, test, vi} from 'vite-plus/test';

import {createRuntimeFilesPortOpener} from '#/runtimeFilesFrame.ts';

/*
 * Tests.
 */

test('forgets a frame that never says it is the page, removes it, and waits before trying the origin again', async () => {
  const createElement = vi.spyOn(document, 'createElement');
  try {
    // This test page's own origin serves no runtime files page, so the frame loads and stays quiet.
    const openPort = createRuntimeFilesPortOpener(window.location.origin);
    expect(await openPort()).toBeUndefined();
    expect(document.querySelectorAll('iframe[title="Runtime files"]')).toHaveLength(0);
    expect(await openPort()).toBeUndefined();
    expect(createElement.mock.calls.filter(([tag]) => tag === 'iframe')).toHaveLength(1);
  } finally {
    createElement.mockRestore();
  }
});

test('refuses a runtime files origin that is not an origin', () => {
  expect(() => createRuntimeFilesPortOpener('https://runtime.example/files/')).toThrow(
    'The runtime files origin must be an origin'
  );
});
