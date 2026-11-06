import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {checkIsModuleLoadFailure, importModule, STALL_MS} from '#/sandbox/moduleLoad.ts';

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

describe('importModule', () => {
  test('fails as a load does once nothing has arrived for its budget, telling the caller first', async () => {
    vi.useFakeTimers();
    // Its graph is in, but its evaluation never ends, as a package's import that hangs does.
    const url = createModuleUrl('await new Promise(() => {});');
    const onStall = vi.fn();
    const loading = importModule(url, {fetched: new Promise(() => undefined), onStall});
    const failed = loading.catch((error: unknown) => ({error, isStalled: onStall.mock.calls.length > 0}));

    await vi.advanceTimersByTimeAsync(STALL_MS);

    const {error, isStalled} = (await failed) as {readonly error: unknown; readonly isStalled: boolean};
    expect(checkIsModuleLoadFailure(error)).toBe(true);
    expect(isStalled).toBe(true);
  });

  test('stops watching once the body begins, so a cell may wait as long as it likes', async () => {
    vi.useFakeTimers();
    const url = createModuleUrl('await new Promise(() => {});');
    const onStall = vi.fn();
    void importModule(url, {fetched: Promise.resolve(), onStall});

    await vi.advanceTimersByTimeAsync(2 * STALL_MS);

    expect(onStall).not.toHaveBeenCalled();
  });
});

describe('checkIsModuleLoadFailure', () => {
  test.each([
    'Failed to fetch dynamically imported module: blob:http://sandbox.localhost/1',
    'error loading dynamically imported module: blob:http://sandbox.localhost/1',
    'Importing a module script failed.'
  ])('knows a failed load in an engine’s words: %s', message => {
    expect(checkIsModuleLoadFailure(new TypeError(message))).toBe(true);
  });

  test('leaves a module that loaded and threw', () => {
    expect(checkIsModuleLoadFailure(new TypeError('points.map is not a function'))).toBe(false);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Creates a blob URL. */
function createModuleUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
}
