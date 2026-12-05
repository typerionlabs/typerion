import {readFile} from 'node:fs/promises';

import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {compileDataCell} from '#/dataCells.ts';
import {readEmittedModule} from '#/emittedJavaScript.ts';
import type {EmittedModule} from '#/emittedJavaScript.ts';
import {computeNotebookExportCatalog} from '#/notebookExportCatalog.ts';
import type {PreparedNotebookImports} from '#/notebookImportBuild.ts';
import {computeImportedCellSpecifier} from '#/notebookImportModules.ts';
import {publishImportNotebook, readImportNotebook} from '#/notebookImports.fixture.ts';
import {computeBaseFiles, PROGRAM_ROOT} from '#/notebookProgram.ts';
import {compileSqlCell} from '#/sqlCells.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';

const EMPTY_MODULES = new Map<string, EmittedModule | undefined>();

function parse(source: string): EmittedModule {
  const module = readEmittedModule(source);
  if (module === undefined) {
    throw new Error('Expected valid emitted JavaScript.');
  }
  return module;
}

function notebook(source: string) {
  return readImportNotebook(`---\ntyperion: 1\n---\n${source}`);
}

function tsCells(...names: string[]): readonly Cell[] {
  return notebook(names.map(name => `\`\`\`ts {#${name}}\nexport {};\n\`\`\``).join('\n')).cells;
}

describe('computeNotebookExportCatalog', () => {
  it('follows sibling stars and retains an anonymous default only at its declaring cell', async () => {
    const modules = new Map([
      ['base', parse('export default function() {}\nexport const value = 1;')],
      ['middle', parse("export * from 'cell:base';")],
      ['top', parse("export * from 'cell:middle'; export const own = 1;")]
    ]);
    const result = await computeNotebookExportCatalog(
      tsCells('base', 'middle', 'top'),
      modules,
      EMPTY_MODULES,
      []
    );
    expect(result.cells.get('base')).toEqual({names: ['default', 'value'], completeness: 'complete'});
    expect(result.cells.get('top')).toEqual({names: ['own', 'value'], completeness: 'complete'});
  });

  it('follows captured imported cells and entry modules using their real scoped IDs', async () => {
    const source =
      '---\ntyperion: 1\n---\n```ts {#base}\nexport const imported = 1;\n```\n```ts {#entry}\nexport * from "cell:base";\n```\n';
    const parsed = readImportNotebook(source);
    const snapshot = await publishImportNotebook(source);
    const base = computeImportedCellSpecifier('typerion:book', snapshot.sha256, 'base');
    const entry = computeImportedCellSpecifier('typerion:book', snapshot.sha256, 'entry');
    const publicEntry = computeImportedCellSpecifier('typerion:book', snapshot.sha256, '_exports');
    const owner: Pick<PreparedNotebookImports['nodes'][number], 'node' | 'modules'> = {
      node: {
        key: 'book',
        specifier: 'typerion:book',
        snapshot,
        notebook: parsed,
        entryCell: 'entry',
        sourceImports: [],
        imports: new Map()
      },
      modules: [base, entry].map((specifier, index) => ({
        cell: index === 0 ? 'base' : 'entry',
        specifier,
        source: '',
        originalSource: '',
        sourceEdits: []
      }))
    };
    const modules = new Map([
      [base, parse('export const imported = 1;')],
      [entry, parse(`export * from '${base}';`)],
      [publicEntry, parse(`export * from '${entry}';`)]
    ]);
    const result = await computeNotebookExportCatalog([], EMPTY_MODULES, modules, [owner]);
    expect(result.modules.get(publicEntry)).toEqual({names: ['imported'], completeness: 'complete'});
  });

  it('uses imported native source names when the emitted declaration has no values', async () => {
    const source = '---\ntyperion: 1\n---\n```py {#native}\nvalue = 1\n__all__ = ["value"]\n```\n';
    const snapshot = await publishImportNotebook(source);
    const specifier = computeImportedCellSpecifier('typerion:book', snapshot.sha256, 'native');
    const owner: Pick<PreparedNotebookImports['nodes'][number], 'node' | 'modules'> = {
      node: {
        key: 'book',
        specifier: 'typerion:book',
        snapshot,
        notebook: readImportNotebook(source),
        entryCell: 'native',
        sourceImports: [],
        imports: new Map()
      },
      modules: [{cell: 'native', specifier, source: '', originalSource: '', sourceEdits: []}]
    };
    const result = await computeNotebookExportCatalog(
      [],
      EMPTY_MODULES,
      new Map([[specifier, parse('export {};')]]),
      [owner]
    );
    expect(result.modules.get(specifier)).toEqual({names: ['value'], completeness: 'complete'});
  });

  it('keeps direct names but treats external stars and possible collisions as partial', async () => {
    const modules = new Map([
      ['known', parse('export const known = 1;')],
      ['top', parse("export const direct = 1; export * from 'cell:known'; export * from 'external';")]
    ]);
    const result = await computeNotebookExportCatalog(tsCells('known', 'top'), modules, EMPTY_MODULES, []);
    expect(result.cells.get('top')).toEqual({names: ['direct'], completeness: 'partial'});
  });

  it('deduplicates identical targets, omits ambiguous names, and honors direct exports', async () => {
    const modules = new Map([
      ['one', parse('export const shared = 1, first = 2;')],
      ['two', parse('export const shared = 3, second = 4;')],
      ['repeat', parse("export * from 'cell:one'; export * from 'cell:one';")],
      ['ambiguous', parse("export * from 'cell:one'; export * from 'cell:two';")],
      ['resolved', parse("export const shared = 0; export * from 'cell:one'; export * from 'cell:two';")]
    ]);
    const result = await computeNotebookExportCatalog(
      tsCells('one', 'two', 'repeat', 'ambiguous', 'resolved'),
      modules,
      EMPTY_MODULES,
      []
    );
    expect(result.cells.get('repeat')).toEqual({names: ['shared', 'first'], completeness: 'complete'});
    expect(result.cells.get('ambiguous')).toEqual({names: ['first', 'second'], completeness: 'partial'});
    expect(result.cells.get('resolved')).toEqual({
      names: ['shared', 'first', 'second'],
      completeness: 'complete'
    });
  });

  it('terminates cycles without claiming a complete catalog', async () => {
    const modules = new Map([
      ['a', parse("export const a = 1; export * from 'cell:b';")],
      ['b', parse("export const b = 2; export * from 'cell:a';")]
    ]);
    const result = await computeNotebookExportCatalog(tsCells('a', 'b'), modules, EMPTY_MODULES, []);
    expect(result.cells.get('a')).toEqual({names: ['a', 'b'], completeness: 'partial'});
    expect(result.cells.get('b')).toEqual({names: ['b'], completeness: 'partial'});
  });

  it('uses native source exports and actual emitted data and SQL values, not Row types', async () => {
    const book = notebook(
      '```py {#python}\nhidden = 1\nvisible = 2\n__all__ = ["visible"]\n```\n```r {#rvalues}\n#\' @export\nresult <- 1\nhidden <- 2\n```\n```csv {#data key="id"}\nid,name\n1,A\n```\n```sql {#query}\n-- empty\n```\n'
    );
    const data = book.cells.find(cell => cell.language === 'data');
    if (data === undefined || data.language !== 'data') {
      throw new Error('Expected a data cell.');
    }
    const dataModule = await emit(compileDataCell(data).typescript, 'data');
    const sqlModule = await emit(compileSqlCell('-- empty', undefined, []).typescript, 'query');
    const modules = new Map([
      ['python', parse('export {};')],
      ['rvalues', parse('export {};')],
      ['data', dataModule],
      ['query', sqlModule]
    ]);
    const result = await computeNotebookExportCatalog(book.cells, modules, EMPTY_MODULES, []);
    expect(result.cells.get('python')).toEqual({names: ['visible'], completeness: 'complete'});
    expect(result.cells.get('rvalues')).toEqual({names: ['result'], completeness: 'complete'});
    expect(result.cells.get('data')).toEqual({names: ['rows', 'byKey', 'byId'], completeness: 'complete'});
    expect(result.cells.get('query')).toEqual({names: ['rows'], completeness: 'complete'});
  });
});

async function emit(typescript: string, name: string): Promise<EmittedModule> {
  const checker = await loadTsrsChecker(await readFile(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
  const files = computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''}).files;
  const session = checker.startSession(PROGRAM_ROOT, files);
  try {
    const path = `${PROGRAM_ROOT}/cells/${name}.ts`;
    session.open(path, typescript);
    const result = await session.check([path]);
    const javascript = result.emitted.get(`${PROGRAM_ROOT}/out/cells/${name}.js`);
    if (javascript === undefined) {
      throw new Error(`Expected emitted JavaScript for ${name}.`);
    }
    return parse(javascript);
  } finally {
    session.dispose();
  }
}
