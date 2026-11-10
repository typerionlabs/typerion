import {expect, test} from 'vite-plus/test';

import {listPythonImports} from '#/imports.ts';
import {loadPyodide} from '#/pyodide.ts';

const NATIVE_TEST_TIMEOUT_MS = 90_000;

test(
  'native Python and import discovery agree on NFKC-compatible identifiers',
  async () => {
    const source = [
      'import ｊｓｏｎ as encoder',
      'from 𝐣𝐬𝐨𝐧 import loads as decode',
      'decode(encoder.dumps({"answer": 42}))["answer"]'
    ].join('\n');
    const imports = listPythonImports(source);

    expect(imports).toEqual([
      {module: 'json', from: source.indexOf('ｊｓｏｎ'), to: source.indexOf('ｊｓｏｎ') + 4},
      {module: 'json', from: source.indexOf('𝐣𝐬𝐨𝐧'), to: source.indexOf('𝐣𝐬𝐨𝐧') + 8}
    ]);
    const python = await loadPyodide();
    expect(python.runPython(source)).toBe(42);
  },
  NATIVE_TEST_TIMEOUT_MS
);
