import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {checkIsFatal, loadPyodide, readPackageFailures} from '#/sandbox/python/pyodide.ts';

/*
 * Constants.
 */

const CDN = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';

const CORE_FILES = [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json'
];

/** Long enough to download Pyodide from its CDN and start it. */
const PYODIDE_TEST_TIMEOUT_MS = 90_000;

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPyodide', () => {
  test("refuses a CDN's file that isn't the one pinned, before any of Pyodide runs", async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response('globalThis.ranPyodide = true;'));
    });

    await expect(loadPyodide()).rejects.toThrow("isn't the file Typerion pinned");
    expect(asked).toHaveLength(5);
    expect('ranPyodide' in globalThis).toBe(false);
  });

  // Downloads Pyodide and one package from jsDelivr, so it needs the network.
  test(
    'reaches the network only for its checked core files and the packages its lock holds to their hashes, live from the CDN',
    async () => {
      const networkFetch = globalThis.fetch;
      const fetched: {readonly url: string; readonly integrity: string | undefined}[] = [];
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
        fetched.push({url: input instanceof URL ? input.href : input, integrity: init?.integrity});
        return networkFetch(input, init);
      });
      performance.clearResourceTimings();

      const python = await loadPyodide();
      await python.loadPackagesFromImports('import six', {
        messageCallback: () => undefined,
        errorCallback: () => undefined
      });

      expect(python.runPython('import six\nsix.PY3')).toBe(true);
      const cdnFetches = fetched.filter(entry => entry.url.startsWith(CDN));
      expect(cdnFetches.slice(0, CORE_FILES.length)).toEqual(
        CORE_FILES.map(file => ({url: `${CDN}${file}`, integrity: undefined}))
      );
      const packages = cdnFetches.slice(CORE_FILES.length);
      expect(packages.map(entry => entry.url)).toEqual([`${CDN}six-1.17.0-py2.py3-none-any.whl`]);
      expect(packages.every(entry => entry.integrity?.startsWith('sha256-'))).toBe(true);
      const loadedFromCdn = performance
        .getEntriesByType('resource')
        .map(entry => entry.name)
        .filter(url => url.startsWith(CDN));
      expect(new Set(loadedFromCdn)).toEqual(new Set(cdnFetches.map(entry => entry.url)));
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});

describe('checkIsFatal', () => {
  test("tells Pyodide's fatal errors from a cell's own", () => {
    expect(checkIsFatal(Object.assign(new Error('trap'), {pyodide_fatal_error: true}))).toBe(true);
    expect(checkIsFatal(new Error('Pyodide already fatally failed and can no longer be used.'))).toBe(true);
    expect(checkIsFatal(new Error('ZeroDivisionError: division by zero'))).toBe(false);
    expect(checkIsFatal('Pyodide already fatally failed')).toBe(false);
  });
});

describe('readPackageFailures', () => {
  test('names each package that failed with its reason, and keeps every other line', () => {
    expect(
      readPackageFailures([
        'URI mismatch, attempting to load package six',
        'The following error occurred while loading numpy:',
        'Failed to fetch',
        'The following error occurred while loading pandas:'
      ])
    ).toEqual({
      failures: [
        "Python couldn't load numpy: Failed to fetch",
        "Python couldn't load pandas: Pyodide gave no reason."
      ],
      others: ['URI mismatch, attempting to load package six']
    });
  });
});
