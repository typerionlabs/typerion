import {describe, expect, it} from 'vite-plus/test';

import {readImportNotebook} from '#/notebookImports.fixture.ts';
import {readSqlCompletionCatalog} from '#/sqlCompletionCatalog.ts';

/*
 * Tests.
 */

describe('readSqlCompletionCatalog', () => {
  it('reads earlier data and stored SQL schemas in notebook order with normalized names', async () => {
    const notebook = readImportNotebook(
      [
        '---',
        'typerion: 1',
        '---',
        '```csv {#raw-data types="count:number"}',
        'name,count',
        'Milo,2',
        '```',
        '```sql {#first-query}',
        'select * from cell.raw_data',
        '```',
        '```sql {#target}',
        'select 1',
        '```',
        '```sql {#later}',
        'select 2',
        '```'
      ].join('\n')
    );
    const columns = [{name: 'total', type: 'number', hasBlank: false}] as const;
    const cells = notebook.cells.map(cell =>
      cell.name === 'first-query' && cell.language === 'sql' ? {...cell, columns} : cell
    );
    const result = await readSqlCompletionCatalog({...notebook, cells}, 'target');
    expect(
      result.tables.map(({name, cellName, exportName, kind}) => ({name, cellName, exportName, kind}))
    ).toEqual([
      {name: 'cell.raw_data', cellName: 'raw-data', exportName: 'rows', kind: 'data'},
      {name: 'cell.first_query', cellName: 'first-query', exportName: 'rows', kind: 'sql'}
    ]);
    expect(result.tables[0]?.columns).toEqual([
      {name: 'name', type: 'text', hasBlank: false},
      {name: 'count', type: 'number', hasBlank: false}
    ]);
    expect(result.tables[1]?.columns).toEqual(columns);
    expect(
      (await readSqlCompletionCatalog({...notebook, cells: cells.toReversed()}, 'target')).tables.map(
        table => table.name
      )
    ).toEqual(['cell.later']);
    expect((await readSqlCompletionCatalog(notebook, 'missing')).tables).toEqual([]);
  });

  it('keeps unclassified code exports as names and refreshes them from source', async () => {
    const notebook = readImportNotebook(
      [
        '---',
        'typerion: 1',
        '---',
        '```ts {#my-code}',
        'export const rows = []; export function calculate() {}',
        '```',
        '```py {#py-code}',
        '__all__ = ["threshold", "dataset"]',
        '```',
        '```r {#r-code}',
        "#' @export",
        'model <- 1',
        '```',
        '```sql {#target}',
        'select 1',
        '```'
      ].join('\n')
    );
    const exports = new Map([['my-code', {names: ['rows', 'calculate'], completeness: 'complete' as const}]]);
    const types = new Map([
      [
        'py-code',
        new Map([
          ['threshold', 'number | bigint | boolean'],
          ['dataset', 'number[]']
        ])
      ]
    ]);
    const result = await readSqlCompletionCatalog(notebook, 'target', exports, types);
    expect(result.tables).toEqual([]);
    expect(result.values).toEqual([
      {
        name: 'cell.py_code.threshold',
        cellName: 'py-code',
        exportName: 'threshold',
        kind: 'py',
        type: 'number | bigint | boolean'
      }
    ]);
    expect(result.names.map(({name, kind}) => ({name, kind}))).toEqual([
      {name: 'cell.my_code.rows', kind: 'ts'},
      {name: 'cell.my_code.calculate', kind: 'ts'},
      {name: 'cell.py_code.dataset', kind: 'py'},
      {name: 'cell.r_code.model', kind: 'r'}
    ]);
    const cells = notebook.cells.map(cell =>
      cell.name === 'my-code' ? {...cell, source: 'export const changed = 1;'} : cell
    );
    const updated = new Map([['my-code', {names: ['changed'], completeness: 'complete' as const}]]);
    expect(
      (await readSqlCompletionCatalog({...notebook, cells}, 'target', updated, types)).names.map(
        entry => entry.exportName
      )
    ).toEqual(['changed', 'dataset', 'model']);
  });
});
