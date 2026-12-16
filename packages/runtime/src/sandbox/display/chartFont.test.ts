import {expect, test, vi} from 'vite-plus/test';

import {CHART_FONT_WAIT_MS, loadChartFont, waitForChartFont} from '#/sandbox/display/chartFont.ts';
import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';

/*
 * Tests.
 */

test('a font download failure remains a load failure, so only a fresh frame tries again', async () => {
  const failure = new DOMException('A network error occurred.', 'NetworkError');
  vi.stubGlobal(
    'FontFace',
    class {
      load(): Promise<FontFace> {
        return Promise.reject(failure);
      }
    }
  );
  try {
    const reported = await loadChartFont(document.fonts).catch((error: unknown) => error);
    expect(checkIsLoadFailure(reported)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a font request that never settles lets the figure draw once the wait ends', async () => {
  vi.useFakeTimers();
  try {
    const settled = vi.fn();
    void waitForChartFont(new Promise<void>(() => undefined)).then(settled);
    await vi.advanceTimersByTimeAsync(CHART_FONT_WAIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test('a font that fails within the wait still fails the figure', async () => {
  const failure = new Error('The chart font didn’t load.');
  await expect(waitForChartFont(Promise.reject(failure))).rejects.toBe(failure);
});
