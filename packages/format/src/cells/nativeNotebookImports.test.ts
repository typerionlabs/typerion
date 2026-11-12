import {describe, expect, it} from 'vite-plus/test';

import {
  computeNativeNotebookPath,
  listNativeImports,
  listPythonNotebookImports,
  listRNotebookImports
} from '#/cells/nativeNotebookImports.ts';

/*
 * Tests.
 */

describe('native notebook imports', () => {
  it("spells a person's notebook under handle and the library's by its workspace, both ways", () => {
    const source = [
      'from typerion.handle.milo.my_data import readings',
      'from typerion.examples.stars import stars',
      'from typerion.view import table',
      'from typerion.handle.view import oops',
      'from typerion.signal.extra import nothing',
      'import typerion.lab.core as core',
      'import typerion.lab.plain',
      'from typerion.Lab.core import peak',
      'from typerion.lab.2d import grid'
    ].join('\n');

    const found = listPythonNotebookImports(source);

    expect(found.map(({specifier, path}) => [specifier, path])).toEqual([
      ['typerion:@milo/my-data', 'typerion.handle.milo.my_data'],
      ['typerion:examples/stars', 'typerion.examples.stars'],
      ['typerion:lab/core', 'typerion.lab.core'],
      ['typerion:lab/plain', 'typerion.lab.plain']
    ]);
    expect(found.map(({specifier}) => computeNativeNotebookPath(specifier))).toEqual(
      found.map(({path}) => path)
    );
    expect(found.map(({from, to}) => source.slice(from, to))).toEqual(found.map(({path}) => path));
  });

  it('lists the cells a cell reads first, then each notebook it imports once, in the order it first names them', () => {
    const python = [
      'from typerion.lab.fits import peak',
      'from cell.base import base',
      'import typerion.handle.milo.data as data',
      'from typerion.lab.fits import label',
      'from cell.other import x'
    ].join('\n');

    expect(listNativeImports(python, 'python')).toEqual([
      'cell:base',
      'cell:other',
      'typerion:lab/fits',
      'typerion:@milo/data'
    ]);
    expect(listNativeImports('x <- typerion.lab.fits::peak + cell.base::base', 'r')).toEqual([
      'cell:base',
      'typerion:lab/fits'
    ]);
  });

  it("reads an R cell's notebook reads where they are, never in a string or a comment", () => {
    const source = [
      'x <- typerion.examples.stars::stars',
      '# typerion.examples.hidden::nope',
      'y <- "typerion.examples.quoted::nope"',
      'z <- typerion.handle.milo.forecasts:::readings'
    ].join('\n');

    const found = listRNotebookImports(source);

    expect(found.map(({specifier, from, to}) => [specifier, source.slice(from, to)])).toEqual([
      ['typerion:examples/stars', 'typerion.examples.stars'],
      ['typerion:@milo/forecasts', 'typerion.handle.milo.forecasts']
    ]);
  });
});
