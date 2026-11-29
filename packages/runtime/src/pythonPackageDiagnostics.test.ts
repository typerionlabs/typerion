import {loadPyodide} from '@typerionlabs/python/pyodide';
import {expect, test} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import {observePythonPackageInstallation} from '#/pythonPackageDiagnostics.fixture.ts';

/*
 * Constants.
 */

const PYTHON_READY_MS = 90_000;
const BODY_FAILURE = 'The diagnostic probe refused the wheel body.';
const SIX_WHEEL = /\/six-[^/]+\.whl$/;

/*
 * Tests.
 */

test(
  'names an unsettled wheel body and preserves package failure and subsequent installation',
  async () => {
    const python = await loadPyodide();
    const fetchFile = globalThis.fetch;
    const reading = createBarrier<void>();
    const body = createBarrier<void>();
    const trace = {marks: [] as string[]};
    const errors = new Set<string>();
    globalThis.fetch = async (input, init) => {
      const response = await fetchFile(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (SIX_WHEEL.test(new URL(url).pathname)) {
        response.arrayBuffer = async () => {
          reading.resolve();
          await body.promise;
          throw new Error(BODY_FAILURE);
        };
      }
      return response;
    };
    try {
      observePythonPackageInstallation(python, stage => {
        trace.marks = [...trace.marks, stage];
      });
      const installing = python.loadPackage('six', {
        messageCallback: () => undefined,
        errorCallback: message => errors.add(message)
      });
      await reading.promise;
      expect(trace.marks).toContain('SDK download started: six');
      expect(trace.marks.some(stage => stage.startsWith('package body started: six-'))).toBe(true);
      expect(trace.marks).not.toContain('SDK download finished: six');
      expect(trace.marks).not.toContain('SDK install started: six');

      body.resolve();
      await installing;
      expect([...errors]).toContain(BODY_FAILURE);
      expect(trace.marks).toContain('SDK download failed: six');
      expect(trace.marks.some(stage => stage.startsWith('package body failed: six-'))).toBe(true);
      expect(trace.marks).not.toContain('SDK install started: six');

      globalThis.fetch = fetchFile;
      await python.loadPackage('six', {messageCallback: () => undefined});
      expect(python.runPython('import six\nsum(six.moves.range(3))')).toBe(3);
      expect(trace.marks).toContain('SDK install finished: six');
      expect(trace.marks.some(stage => stage.startsWith('package unpack finished: six-'))).toBe(true);
      expect(trace.marks).toContain('package import finished: six');
      expect(trace.marks.some(stage => stage.startsWith('boundary not instrumented:'))).toBe(false);
    } finally {
      body.resolve();
      globalThis.fetch = fetchFile;
    }
  },
  PYTHON_READY_MS
);
