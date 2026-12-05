import {createRequire} from 'node:module';

import * as DuckDB from '@duckdb/duckdb-wasm/blocking';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {checkSqlExtensions} from '#/sqlExtensions.ts';

/*
 * Tests.
 */

test('uses the engine’s extension catalog without binding authored arguments or file readers', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`sql {#query}
select "ST_Area"(arbitrary_expression), ST_Read('https://example.test/private.csv')
\`\`\`
\`\`\`sql {#json}
select json_extract('{}', '$.name'), made_up_function(1)
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('The SQL fixture did not parse.');
  }
  const mainModule = createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm');
  expect(await checkSqlExtensions(read.notebook, mainModule, () => DuckDB)).toEqual([
    {
      cell: 'query',
      line: 1,
      column: 8,
      language: 'sql',
      severity: 'error',
      message: "ST_Area needs DuckDB's spatial extension, which isn't available in the browser."
    },
    {
      cell: 'query',
      line: 1,
      column: 41,
      language: 'sql',
      severity: 'error',
      message: "ST_Read needs DuckDB's spatial extension, which isn't available in the browser."
    }
  ]);
});

test('leaves a function that authored SQL could replace to the runtime catalog', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`sql {#define}
select 1; create macro ST_Area(x) as x
\`\`\`
\`\`\`sql {#query}
select ST_Area(7)
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('The SQL fixture did not parse.');
  }
  const mainModule = createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm');
  expect(await checkSqlExtensions(read.notebook, mainModule, () => DuckDB)).toEqual([]);
});

test('does not treat quoted columns or relation aliases as extension functions', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`csv {#data}
old ST_Area(
7
\`\`\`
\`\`\`sql {#quoted}
select "old ST_Area(" from cell.data
\`\`\`
\`\`\`sql {#alias}
select value from range(1) ST_Area(value)
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('The SQL fixture did not parse.');
  }
  const mainModule = createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm');
  expect(await checkSqlExtensions(read.notebook, mainModule, () => DuckDB)).toEqual([]);
});
