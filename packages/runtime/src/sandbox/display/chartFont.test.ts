import {expect, test, vi} from 'vite-plus/test';

import {loadChartFont} from '#/sandbox/display/chartFont.ts';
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
