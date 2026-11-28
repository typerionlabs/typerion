import type {PythonBuiltinPackage} from '@typerionlabs/python';
import {PYODIDE_CORE_FILES, PYODIDE_URL, PYODIDE_VERSION} from '@typerionlabs/python/distribution';
import {expect, test} from 'vitest';

import {listPyodideAssets} from '#/testAssets.ts';

/*
 * Tests.
 */

test('lists the core files by their base64 pins, then each package and its dependencies once by its hex pin', () => {
  const distribution = {
    packages: new Map([
      ['pandas', createPackage('pandas', ['numpy', 'six', 'prompt_toolkit'])],
      ['numpy', createPackage('numpy', [])],
      ['six', createPackage('six', [])],
      ['prompt-toolkit', createPackage('prompt-toolkit', [])],
      ['unasked', createPackage('unasked', [])]
    ])
  };

  const assets = listPyodideAssets(distribution, ['six', 'pandas', 'prompt-toolkit']);

  expect(assets.slice(0, Object.keys(PYODIDE_CORE_FILES).length)).toEqual(
    Object.values(PYODIDE_CORE_FILES).map(file =>
      expect.objectContaining({
        name: file.name,
        url: `${PYODIDE_URL}${file.name}`,
        sha256: file.sha256,
        encoding: 'base64'
      })
    )
  );
  expect(assets.slice(Object.keys(PYODIDE_CORE_FILES).length)).toEqual(
    ['numpy', 'pandas', 'prompt-toolkit', 'six'].map(name => ({
      name: `${name}.whl`,
      url: `${PYODIDE_URL}${name}.whl`,
      sha256: `${name}-hex`,
      encoding: 'hex'
    }))
  );
});

test('names a package the catalog lacks, whether asked for or depended on', () => {
  const distribution = {packages: new Map([['pandas', createPackage('pandas', ['gone'])]])};

  expect(() => listPyodideAssets(distribution, ['missing'])).toThrow(
    `Pyodide ${PYODIDE_VERSION}'s catalog has no package missing.`
  );
  expect(() => listPyodideAssets(distribution, ['pandas'])).toThrow(
    `Pyodide ${PYODIDE_VERSION}'s catalog has no package gone.`
  );
});

/*
 * Helpers.
 */

function createPackage(name: string, depends: readonly string[]): PythonBuiltinPackage {
  return {
    name,
    version: '1.0.0',
    sha256: `${name}-hex`,
    fileName: `${name}.whl`,
    imports: [name],
    depends: [...depends]
  };
}
