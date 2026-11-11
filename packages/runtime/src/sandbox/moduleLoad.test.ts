import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {
  checkIsModuleLoadFailure,
  importModule,
  readModuleLoadFailure,
  readNpmPackage,
  STALL_MS
} from '#/sandbox/moduleLoad.ts';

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

describe('readModuleLoadFailure', () => {
  test('uses the actual failed URL rather than attributing a package from the cell imports', () => {
    expect(
      readModuleLoadFailure(
        new TypeError('Failed to fetch dynamically imported module: https://esm.sh/@scope/name@2.0.0')
      )
    ).toEqual({cause: 'package-load', package: {ecosystem: 'npm', name: '@scope/name'}});
  });

  test.each([
    'Failed to fetch dynamically imported module: blob:http://sandbox.localhost/1',
    'Importing a module script failed.'
  ])('leaves the package unnamed when the engine did not name its request: %s', message => {
    expect(readModuleLoadFailure(new TypeError(message))).toEqual({cause: 'package-load'});
  });

  test('does not turn an error thrown by loaded code into a package-load failure', () => {
    expect(
      readModuleLoadFailure(new TypeError('Cannot read properties of undefined at https://esm.sh/clsx@2.1.1'))
    ).toBeUndefined();
  });
});

describe('readNpmPackage', () => {
  test.each([
    ['https://esm.sh/clsx@2.1.1/es2022/clsx.mjs?target=es2022', 'clsx'],
    ['https://esm.sh/@scope/name@2.0.0?bundle', '@scope/name'],
    ['https://cdn.jsdelivr.net/npm/vega@6.2.0/build/vega.min.js', 'vega'],
    ['https://cdn.jsdelivr.net/npm/@scope/name@2.0.0/dist/main.js', '@scope/name']
  ])('names the package in a pinned CDN request: %s', (url, name) => {
    expect(readNpmPackage(url)).toEqual({ecosystem: 'npm', name});
  });

  test.each([
    'https://cdn.example/clsx@2.1.1',
    'https://esm.sh.example/clsx@2.1.1',
    'https://esm.sh@cdn.example/clsx@2.1.1',
    'http://esm.sh/clsx@2.1.1',
    'https://esm.sh:8443/clsx@2.1.1',
    'https://cdn.jsdelivr.net/gh/owner/repository@2.0.0/main.js',
    'https://esm.sh/node/buffer.mjs',
    'https://esm.sh/v135/clsx@2.1.1',
    'https://esm.sh/clsx',
    'https://esm.sh/@scope',
    'https://esm.sh/%40scope/name@2.0.0',
    'not a URL'
  ])('does not guess an npm name from another or ambiguous address: %s', url => {
    expect(readNpmPackage(url)).toBeUndefined();
  });
});

/*
 * Helpers.
 */

/** @sideEffect Creates a blob URL. */
function createModuleUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
}
