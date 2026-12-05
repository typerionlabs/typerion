import {afterEach, describe, expect, onTestFailed, test} from 'vite-plus/test';

import {
  disposers,
  readExport,
  readFixture,
  runAndWait,
  runFixture,
  startRuntime
} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const SQL_TIMEOUT_MS = 120_000;

const BLOCKING_QUERY = 'select sum(i) as total from range(1000000000000) t(i)';

const QUERY_REQUESTED = 'sql-stop-query-requested';

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('authored SQL cells', () => {
  test.each([
    {
      source: "select * from read_csv_auto('https://example.test/rows.csv')",
      message:
        "Error: SQL cells can't read from a URL. Put the table in a data cell, or, if the site allows browser access, fetch it in a Python or TypeScript cell and query that cell."
    },
    {
      source: "select * from read_json('https:' || '//example.test/rows.json')",
      message:
        "Error: SQL cells can't read from a URL. Put the table in a data cell, or, if the site allows browser access, fetch it in a Python or TypeScript cell and query that cell."
    },
    {
      source: "select * from 'rows.csv'",
      message: 'Error: No files found that match the pattern "rows.csv"'
    },
    {
      source: 'select ST_Area(NULL)',
      message: "Error: ST_Area needs DuckDB's spatial extension, which isn't available in the browser."
    },
    {
      source: 'INSTALL spatial',
      message: "Error: SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
    },
    {
      source: 'LOAD json',
      message: "Error: SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
    },
    {
      source: "select * from read_parquet('data/rows.parquet')",
      message:
        "Error: Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
    },
    {
      source: "select * from 'rows.parquet'",
      message:
        "Error: Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
    },
    {source: 'select broken syntax from', message: 'Error: syntax error at end of input'}
  ])(
    'reports the SQL failure without a repeated error name or generated JavaScript location: $source',
    async ({source, message}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'query',
          language: 'sql',
          javascript: `import {query} from 'typerion:sql'; export const rows = await query(${JSON.stringify(source)});`
        }
      ]);
      const result = runtime.messages.find(message => message.type === 'cell-failed');
      expect(result).toMatchObject({type: 'cell-failed', error: message});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'read data and slider values and update TypeScript and Python readers reactively',
    async () => {
      const runtime = startRuntime();
      const results = await runFixture(runtime, 'sql');
      expect(results.every(result => result.type === 'cell-finished')).toBe(true);
      expect(results.find(result => result.name === 'chosen')).toMatchObject({
        display: {kind: 'table', rowCount: 2}
      });
      expect(results.find(result => result.name === 'chosen')).toMatchObject({
        columns: [
          {name: 'mission', type: 'text', hasBlank: false},
          {name: 'year', type: 'number', hasBlank: false},
          {name: 'launched', type: 'date', hasBlank: false}
        ]
      });
      const reader = results.find(result => result.name === 'reader');
      expect(reader?.type === 'cell-finished' ? reader.columns : reader).toBeUndefined();
      expect(
        runtime.messages.some(message => readExport(message, 'reader', 'names') === '"Juno, Perseverance"')
      ).toBe(true);
      runtime.host.setControl('controls', 0, 2020);
      await runtime.waitFor(message => readExport(message, 'reader', 'names') === '"Perseverance"');
      await runtime.waitFor(message => readExport(message, 'python-reader', 'first_year') === '2020');
      expect(
        await runtime.host.queryTable('chosen', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rows: [['Perseverance', '2020', '2020-07-30']], rowCount: 1});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'reads R data-frame values and returns query rows that R can read without losing their kinds',
    async () => {
      const runtime = startRuntime();
      const results = await runFixture(runtime, 'sql-r');
      expect(results.every(result => result.type === 'cell-finished')).toBe(true);
      const reader = results.find(result => result.name === 'reader');
      if (reader?.type !== 'cell-finished') {
        throw new Error('The R SQL reader did not finish.');
      }
      expect(reader.exports.map(value => [value.name, value.preview])).toEqual([
        ['name', '"b"'],
        ['value', '2'],
        ['year', '"2024"'],
        ['ok', 'false']
      ]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'retains known empty and all-null columns through R, SQL, Python and R worker codecs',
    async () => {
      const runtime = startRuntime();
      onTestFailed(() => {
        console.error('SQL roundtrip messages', JSON.stringify(runtime.messages));
      });
      const results = await runFixture(runtime, 'sql-schema-roundtrip');
      expect(results.every(result => result.type === 'cell-finished')).toBe(true);
      expect(
        await runtime.host.queryTable('summary', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [['0', '1', 'DOUBLE', 'DATE', 'BOOLEAN', 'DOUBLE', 'DATE']]
      });
      expect(
        await runtime.host.queryTable('native-summary', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [
          [
            '0',
            '0',
            'DOUBLE',
            'TIMESTAMP',
            'BOOLEAN',
            'VARCHAR',
            'DOUBLE',
            'DATE',
            'BOOLEAN',
            'VARCHAR',
            'JSON',
            'JSON',
            '0',
            'JSON',
            '1',
            '2',
            'true'
          ]
        ]
      });
      expect(
        await runtime.host.queryTable('deque-summary', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [['0', 'DOUBLE', 'DATE', 'BOOLEAN', 'VARCHAR']]
      });
      runtime.host.dropCells(['first']);
      const boundary = runtime.messages.length;
      runtime.host.setControl('controls', 0, 1);
      await runtime.waitFor(message => readExport(message, 'bridge', 'iteration') === '1');
      await runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'summary' &&
          runtime.messages.indexOf(message) >= boundary
      );
      await runtime.waitFor(message => readExport(message, 'deque-bridge', 'iteration') === '1');
      await runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'deque-summary' &&
          runtime.messages.indexOf(message) >= boundary
      );
      expect(
        await runtime.host.queryTable('summary', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [['0', '1', 'DOUBLE', 'DATE', 'BOOLEAN', 'DOUBLE', 'DATE']]
      });
      expect(
        await runtime.host.queryTable('deque-summary', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [['0', 'DOUBLE', 'DATE', 'BOOLEAN', 'VARCHAR']]
      });
      await runAndWait(runtime, [
        {name: 'first', language: 'python', source: "rows = []\n__all__ = ['rows']"},
        {
          name: 'reused',
          javascript: `
        import {rows} from 'cell:first';
        export const inheritedSchema = Object.hasOwn(rows, 'columnTypes');
      `
        }
      ]);
      expect(
        runtime.messages.some(message => readExport(message, 'reused', 'inheritedSchema') === 'false')
      ).toBe(true);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'finishing SQL does not end a concurrently suspended TypeScript cell’s signal tracking',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run(readFixture('sql-independent'));
      await runtime.waitFor(message => message.type === 'cell-finished' && message.name === 'chosen');
      runtime.host.setControl('controls', 1, 2);
      await runtime.waitFor(message => readExport(message, 'independent', 'doubled') === '4');
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const boundary = runtime.messages.length;
      runtime.host.setControl('controls', 1, 3);
      await runtime.waitFor(message => readExport(message, 'independent', 'doubled') === '6');
      expect(
        runtime.messages
          .slice(boundary)
          .some(message => message.type === 'cell-started' && message.name === 'chosen')
      ).toBe(false);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'queries typed empty data and unwritten SQL cells without loading unknown schemas',
    async () => {
      const runtime = startRuntime();
      const results = await runFixture(runtime, 'sql-empty');
      expect(results.every(result => result.type === 'cell-finished')).toBe(true);
      expect(
        await runtime.host.queryTable('counted', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rows: [['0', '0']]});
    },
    SQL_TIMEOUT_MS
  );

  test.each([
    {
      name: 'qualified path',
      source:
        'select cell.data.id as root_id, cell.main.data.id as export_id from cell.data cross join cell.main.data',
      error: /Ambiguous reference to table .*cell\..*data/
    },
    {
      name: 'unqualified column',
      source: 'select id from cell.data cross join cell.main.data',
      error: /Ambiguous reference to column name "id"/
    }
  ])(
    'reports native $name ambiguity as the SQL cell’s own readable error',
    async ({source, error}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'data',
          language: 'sql',
          javascript: `import {query} from 'typerion:sql'; export const rows = await query('select 1 as id');`
        },
        {name: 'main', javascript: 'export const data = [{id: 9}];'},
        {
          name: 'ambiguous',
          language: 'sql',
          javascript: `
            import {rows as root} from 'cell:data';
            import {data as exported} from 'cell:main';
            import {query} from 'typerion:sql';
            export const rows = await query(${JSON.stringify(source)}, {
              'cell.data': root,
              'cell.main.data': exported
            });
          `
        }
      ]);
      const failed = runtime.messages.filter(
        message => message.type === 'cell-failed' && message.name === 'ambiguous'
      );
      expect(failed).toHaveLength(1);
      const result = failed[0];
      if (result?.type !== 'cell-failed') {
        throw new Error('The ambiguous SQL cell did not report its failure.');
      }
      expect(result.error).toMatch(error);
      expect(
        runtime.messages.some(message => message.type === 'cell-finished' && message.name === 'ambiguous')
      ).toBe(false);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'pages every result row and keeps descriptor picks bounded with exclusion winning',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'large',
          language: 'sql',
          javascript: `
      import {query} from 'typerion:sql';
      import {table} from 'typerion:view';
      export const rows = await query('select range as id from range(10023)');
      export const picked = table(rows, {select: 'many', key: 'id'});
    `
        }
      ]);
      const query = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 100};
      const ids: number[] = [];
      for (let pageIndex = 0; pageIndex < 101; pageIndex += 1) {
        const page = await runtime.host.queryTable('large', {...query, pageIndex});
        expect(page?.rowCount).toBe(10023);
        ids.push(...(page?.rows.map(row => Number(row[0])) ?? []));
      }
      expect(ids).toEqual(Array.from({length: 10023}, (_, id) => id));
      runtime.host.setTableMatch(
        'large',
        {search: '', filters: [], includeRowIds: ['0'], exceptRowIds: ['0', '10022']},
        1
      );
      const picked = await runtime.host.queryTable('large', {...query, pageSize: 1, withPicks: true});
      expect(picked).toMatchObject({pagePicked: [false], pickedCount: {kept: 10021, total: 10021}});
      const sorted = await runtime.host.queryTable('large', {
        ...query,
        pageSize: 2,
        filters: [{kind: 'range', column: 'id', min: 10020}],
        sorting: [{column: 'id', isDescending: true}]
      });
      expect(sorted).toMatchObject({rows: [['10022'], ['10021']], rowCount: 3});
    },
    SQL_TIMEOUT_MS
  );

  test.each(['sql', 'typescript'] as const)(
    'stops the SQL query of a %s caller and permits a subsequent bound query',
    async language => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'warm',
          language: 'sql',
          javascript: `import {query} from 'typerion:sql'; export const rows = await query('select 1 as value');`
        }
      ]);
      const cell = {
        name: 'long',
        javascript: `
          import {query} from 'typerion:sql';
          const running = query(${JSON.stringify(BLOCKING_QUERY)});
          console.info(${JSON.stringify(QUERY_REQUESTED)});
          export const rows = await running;
        `
      };
      const runId = runtime.host.run([language === 'sql' ? {...cell, language} : cell]);
      await runtime.waitFor(
        message =>
          message.type === 'cell-log' &&
          message.name === cell.name &&
          message.entries.some(entry => entry.text.includes(QUERY_REQUESTED))
      );
      runtime.host.stopCell(cell.name);
      await runtime.waitFor(
        message => message.type === 'cell-failed' && message.runId === runId && message.name === cell.name
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      await runAndWait(runtime, [
        {
          name: 'recovered',
          language: 'sql',
          javascript: `
            import {query} from 'typerion:sql';
            const rows = await query('select value from cell.input', {'cell.input': [{value: 42}]});
            export const answer = rows[0]?.value;
          `
        }
      ]);
      expect(
        runtime.messages.find(message => message.type === 'cell-finished' && message.name === 'recovered')
      ).toMatchObject({exports: [{name: 'answer', preview: '42'}]});
      const outcomes = runtime.messages.filter(
        message =>
          (message.type === 'cell-failed' || message.type === 'cell-finished') &&
          message.runId === runId &&
          message.name === cell.name
      );
      expect(outcomes).toEqual([expect.objectContaining({type: 'cell-failed'})]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'dropping, replacing and renaming SQL cannot restore old output or remove surviving cells',
    async () => {
      const runtime = startRuntime();
      const cells = readFixture('sql').filter(cell => cell.name !== 'python-reader');
      runtime.host.run(cells);
      await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'chosen');
      runtime.host.dropCells(['chosen', 'reader']);
      expect(
        await runtime.host.queryTable('missions', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rowCount: 3});
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        cells[0]!,
        cells[1]!,
        {
          name: 'chosen',
          language: 'sql',
          javascript: `import {query} from 'typerion:sql'; import {table} from 'typerion:view'; export const rows = await query('select 99 as value'); table(rows);`
        }
      ]);
      expect(
        await runtime.host.queryTable('chosen', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rows: [['99']]});
      expect(
        runtime.messages
          .slice(boundary)
          .filter(message => message.type === 'cell-finished' && message.name === 'chosen')
      ).toHaveLength(1);
      expect(
        await runtime.host.queryTable('missions', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rowCount: 3});
      runtime.host.dropCells(['chosen']);
      await runAndWait(runtime, [
        cells[0]!,
        cells[1]!,
        {
          name: 'renamed',
          language: 'sql',
          javascript: `import {query} from 'typerion:sql'; import {table} from 'typerion:view'; export const rows = await query('select 7 as value'); table(rows);`
        }
      ]);
      expect(
        await runtime.host.queryTable('chosen', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toBeUndefined();
      expect(
        await runtime.host.queryTable('renamed', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({rows: [['7']]});
    },
    SQL_TIMEOUT_MS
  );
});
