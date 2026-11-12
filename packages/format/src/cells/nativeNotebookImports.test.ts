import {describe, expect, it} from 'vite-plus/test';

import {
  computeNativeNotebookPath,
  listNativeImportedNames,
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

  it('lists the names a cell always takes from a notebook, never one a comment or a branch names', () => {
    const python = [
      'from typerion.lab.peaks import (peak,  # scale later (maybe)',
      '    rows as data)',
      'def later():',
      '    from typerion.lab.peaks import scale',
      'if False:',
      '    from typerion.lab.peaks import arrow'
    ].join('\n');
    const r = [
      'x <- typerion.lab.peaks::peak',
      'f <- function(v) typerion.lab.peaks::scale(v)',
      'g <- \\(v) typerion.lab.peaks::arrow(v)',
      'if (FALSE) typerion.lab.peaks::model()',
      'h <- function(v) {',
      '  typerion.lab.peaks::helper(v)',
      '}'
    ].join('\n');

    const pythonNames = listNativeImportedNames(python, 'python');
    const rNames = listNativeImportedNames(r, 'r');

    expect(pythonNames.map(({name, from, to}) => [name, python.slice(from, to)])).toEqual([
      ['peak', 'peak'],
      ['rows', 'rows']
    ]);
    expect(rNames.map(({name, from, to}) => [name, r.slice(from, to)])).toEqual([['peak', 'peak']]);
  });

  it("lists the names a cell takes from another cell, by that cell's address", () => {
    const python = 'from cell.peak_fits import (peak,\n    rows as data)\nfrom cell import peak_fits';
    const r = 'x <- cell.peak_fits::peak';

    expect(
      listNativeImportedNames(python, 'python').map(({specifier, name, from, to}) => [
        specifier,
        name,
        python.slice(from, to)
      ])
    ).toEqual([
      ['cell:peak-fits', 'peak', 'peak'],
      ['cell:peak-fits', 'rows', 'rows']
    ]);
    expect(listNativeImportedNames(r, 'r').map(({specifier, name}) => [specifier, name])).toEqual([
      ['cell:peak-fits', 'peak']
    ]);
  });

  it('never judges an import a string holds, and still judges a real one right after it', () => {
    const python = [
      '"""How this cell uses the notebook:',
      'from typerion.lab.peaks import scale',
      '"""',
      'from typerion.lab.peaks import peak',
      "note = 'from typerion.lab.peaks import arrow'"
    ].join('\n');

    expect(
      listNativeImportedNames(python, 'python').map(({name, from, to}) => [name, python.slice(from, to)])
    ).toEqual([['peak', 'peak']]);
  });

  it("never judges an R read in a function's body on the line after its head", () => {
    const r = ['f <- function(v)', '  typerion.lab.peaks::scale(v)', 'x <- typerion.lab.peaks::peak'].join(
      '\n'
    );

    expect(listNativeImportedNames(r, 'r').map(({name}) => name)).toEqual(['peak']);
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
