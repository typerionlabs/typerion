import {readFileSync} from 'node:fs';

import {expect, test, vi} from 'vite-plus/test';

import {instrumentPythonBoundaries, PYTHON_BOUNDARIES} from '#/pythonDiagnosticsBuild.fixture.ts';
import {reportMissingBoundaries, testPythonDiagnostics} from '#/pythonDiagnosticsRuntime.fixture.ts';

/*
 * Tests.
 */

test('every Python boundary retains its instrumentation seam', () => {
  for (const [file, boundaries] of Object.entries(PYTHON_BOUNDARIES)) {
    const source = readFileSync(new URL(`./sandbox/python/${file}`, import.meta.url), 'utf8');
    const result = instrumentPythonBoundaries(source, boundaries);
    expect(result.missing, `${file}: restore the missing or duplicate @python-diagnostics marker`).toEqual(
      []
    );
    for (const boundary of boundaries) {
      expect(result.code, `${file}: boundary not instrumented: ${boundary}`).toContain(
        `js.__typerionPythonTestStage('${boundary}'`
      );
    }
  }
  const seams = [
    ['sandbox/python/pythonLane.ts', /pythonDiagnostics\s*\?\.\s*workerCreated\(worker\)/, 'worker created'],
    [
      'sandbox/python/pythonWorker.ts',
      /pythonDiagnostics\s*\?\.\s*mark\('Pyodide started'\)/,
      'Pyodide started'
    ],
    [
      'sandbox/python/pythonWorker.ts',
      /pythonDiagnostics\s*\?\.\s*mark\('packages installed',\s*request.cellName\)/,
      'packages installed'
    ],
    [
      'sandbox/python/pythonWorker.ts',
      /loadPyodide\([^;]*?\(?\s*stage\s*\)?\s*=>\s*\{\s*pythonDiagnostics\s*\?\.\s*mark\(stage\)/,
      'cached assets callback'
    ],
    [
      '../../python/src/pyodide.ts',
      /onBoundary\s*\?\.\s*\('cached assets checked'\)/,
      'cached assets checked'
    ],
    ['sandbox/runtime.ts', /pythonDiagnostics\s*\?\.\s*messagePosted\(event\)/g, 'message posted to host'],
    ['pythonDiagnostics.fixture.ts', /stage: 'runtime frame created'/, 'runtime frame created'],
    ['pythonDiagnostics.fixture.ts', /stage: `host received \$\{message.type\}`/, 'host received']
  ] as const;
  for (const [file, pattern, boundary] of seams) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const expected = boundary === 'message posted to host' ? 2 : 1;
    expect(
      [...source.matchAll(new RegExp(pattern, 'g'))].length,
      `${file}: boundary not instrumented: ${boundary}`
    ).toBe(expected);
  }
});

test('missing and duplicate Python markers do not abort setup or invent a reached boundary', () => {
  const source = '    # @python-diagnostics: imports done\n    run_author()\n';
  const missing = instrumentPythonBoundaries(source, ['author code started']);
  expect(missing).toEqual({code: source, missing: ['author code started']});
  const duplicate = instrumentPythonBoundaries(source + source, ['imports done']);
  expect(duplicate).toEqual({code: source + source, missing: ['imports done']});
});

test('Python instrumentation survives changes to adjacent code and indentation', () => {
  const source =
    '\t# @python-diagnostics: author code started\t\n\tresult = await changed_call(  source  )\n';
  expect(instrumentPythonBoundaries(source, ['author code started'])).toEqual({
    code: "\tjs.__typerionPythonTestStage('author code started', cell_name)\n\tresult = await changed_call(  source  )\n",
    missing: []
  });
});

test('a missing boundary is reported separately from reached boundaries', () => {
  const postMessage = vi.fn();
  vi.stubGlobal('self', {postMessage});
  try {
    reportMissingBoundaries(['imports done']);
    testPythonDiagnostics.mark('packages installed', 'figure');
    expect(postMessage.mock.calls.map(([message]) => message)).toEqual([
      expect.objectContaining({stage: 'boundary not instrumented: imports done'}),
      expect.objectContaining({stage: 'packages installed', cell: 'figure'})
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
