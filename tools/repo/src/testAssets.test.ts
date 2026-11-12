import {homedir} from 'node:os';
import {join} from 'node:path';

import type {PythonBuiltinPackage} from '@typerionlabs/python';
import {PYODIDE_CORE_FILES, PYODIDE_URL, PYODIDE_VERSION} from '@typerionlabs/python/distribution';
import {expect, test} from 'vitest';

import {listPyodideAssets, readAssetsRoot} from '#/testAssets.ts';

/*
 * Tests.
 */

test('lists the core files by their base64 pins, then each package and its dependencies once by its hex pin', () => {
  const distribution = {
    packages: new Map([
      ['pandas', createPackage('pandas', ['numpy', 'six'])],
      ['numpy', createPackage('numpy', [])],
      ['six', createPackage('six', [])],
      ['unasked', createPackage('unasked', [])]
    ])
  };

  const assets = listPyodideAssets(distribution, ['six', 'pandas']);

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
    ['numpy', 'pandas', 'six'].map(name => ({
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

test('keeps the cache in the folder TYPERION_TEST_ASSETS names, else under the home folder', () => {
  expect(readAssetsRoot({TYPERION_TEST_ASSETS: '/runs/assets'})).toBe('/runs/assets');
  expect(readAssetsRoot({})).toBe(join(homedir(), '.cache', 'typerion-test-assets'));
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
