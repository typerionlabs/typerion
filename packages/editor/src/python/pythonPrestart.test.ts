import type {ReaderImports} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {listPythonCells} from '#/python/pythonPrestart.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Types.
 */

type CapturedNotebook = ReaderImports['notebooks'][number];

/*
 * Constants.
 */

const SHA256 = '0'.repeat(64);

/*
 * Tests.
 */

test('a cell needs Python when it is Python or reads one, however indirectly', () => {
  const cells = [
    cell('intro', 'md', 'Planets.'),
    cell('orbits', 'py', 'periods = [88, 225]'),
    cell('chart', 'ts', "import {periods} from 'cell:orbits';"),
    cell('summary', 'r', 'n <- length(cell.chart::periods)'),
    cell('unrelated', 'ts', 'export const a = 1;')
  ];

  expect([...listPythonCells(cells, undefined)]).toEqual(['orbits', 'chart', 'summary']);
});

test('a cell importing a notebook that runs Python, itself or through what it imports, needs Python', () => {
  const fits = notebook('typerion:lab/fits', 'python', {});
  const plots = notebook('typerion:lab/plots', 'ts', {'typerion:lab/fits': SHA256});
  const article = notebook('typerion:lab/article', 'ts', {'typerion:lab/plots': SHA256});
  const cells = [
    cell('direct', 'ts', "import {fit} from 'typerion:lab/fits';"),
    cell('through', 'ts', "import {plot} from 'typerion:lab/plots';"),
    cell('distant', 'ts', "import {plot} from 'typerion:lab/article';"),
    cell('use', 'ts', "import {plot} from 'cell:through';")
  ];
  const imports = graph(
    {direct: ['typerion:lab/fits'], through: ['typerion:lab/plots'], distant: ['typerion:lab/article']},
    [article, plots, fits]
  );

  expect([...listPythonCells(cells, imports)]).toEqual(['direct', 'through', 'distant', 'use']);
});

test('plain prose outside the runtime graph does not hide Python cells', () => {
  const fits = notebook('typerion:lab/fits', 'python', {});
  const cells = [
    cell('constructor', 'md', 'Planets.'),
    cell('orbits', 'py', 'answer = 42'),
    cell('reader', 'ts', "import {fit} from 'typerion:lab/fits';")
  ];
  const imports = graph({orbits: [], reader: ['typerion:lab/fits']}, [fits]);

  expect([...listPythonCells(cells, imports)]).toEqual(['orbits', 'reader']);
});

test('a notebook importing only a constants set or a TypeScript notebook needs no Python', () => {
  const tables = notebook('typerion:lab/tables', 'ts', {});
  const cells = [
    cell('light', 'ts', "import {speedOfLight} from 'typerion:constants/physics';"),
    cell('rows', 'ts', "import {rows} from 'typerion:lab/tables';")
  ];
  const imports = graph({light: ['typerion:constants/physics'], rows: ['typerion:lab/tables']}, [tables]);

  expect([...listPythonCells(cells, imports)]).toEqual([]);
  expect([...listPythonCells(cells, undefined)]).toEqual([]);
});

/*
 * Helpers.
 */

function cell(name: string, language: ArticleCell['cell']['language'], source: string): ArticleCell {
  return {id: name, cell: {name, language, source}};
}

/** A captured notebook of one cell in `language`, importing `imports`. */
function notebook(
  specifier: string,
  language: 'python' | 'ts',
  imports: Readonly<Record<string, string>>
): CapturedNotebook {
  const module = `${specifier}/cell`;
  return {
    specifier,
    sha256: SHA256,
    entryModule: module,
    cells: [capturedCell(module, language)],
    imports,
    moduleUrlByPackage: {}
  };
}

function capturedCell(module: string, language: 'python' | 'ts'): CapturedNotebook['cells'][number] {
  if (language === 'python') {
    return {module, cell: {name: 'cell'}, language, source: 'x = 1', imports: []};
  }
  return {module, cell: {name: 'cell'}};
}

function graph(
  importsByCell: Readonly<Record<string, readonly string[]>>,
  notebooks: readonly CapturedNotebook[]
): ReaderImports {
  return {imports: {}, importsByCell, modules: [], notebooks};
}
