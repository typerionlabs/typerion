import {describe, expect, test} from 'vite-plus/test';

import {readExport, readShownColumnNames, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RunCell} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const R_TABLE_BRIDGE_TIMEOUT_MS = 120_000;
const QUERY = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 10};
const PICKER_SOURCE = `data <- data.frame(id = c("b", "a", "c"), value = c(10L, 20L, 30L),
  day = as.Date(c("2024-01-02", "2024-01-01", "2024-01-03")), kind = factor(c("B", "A", "C")))
data$model <- I(list(function() 10L, function() 20L, function() 30L))
#' @export
selected <- typerion::table(data, select = "many", key = "id")
stopifnot(is.data.frame(selected), inherits(selected$day, "Date"), is.factor(selected$kind))
if (nrow(selected) > 0) stopifnot(selected$model[[1]]() == selected$value[[1]])
#' @export
answer <- paste(selected$id, collapse = ",")`;

/*
 * Tests.
 */

describe('native R table bridge', () => {
  test(
    'loads the built asset under the sandbox policy and releases consecutive native bodies',
    async () => {
      await withRuntime(async runtime => {
        for (const name of ['first', 'second']) {
          await runAndWait(runtime, [
            {
              name,
              language: 'r',
              source: `data <- data.frame(id = c("a", "b"), value = c(10L, 20L))
picked <- typerion::table(data, select = "many", key = "id")
stopifnot(is.data.frame(picked), nrow(picked) == 0L, identical(names(picked), names(data)))
#' @export
answer <- paste(class(picked), nrow(picked), paste(names(picked), collapse = ","), sep = ":")`
            }
          ]);
          expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
          expect(readAnswer(runtime, name)).toBe('"data.frame:0:id,value"');
        }
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );

  test(
    'captures display-only frames at the call and preserves rows without readable columns',
    async () => {
      await withRuntime(async runtime => {
        await runAndWait(runtime, [
          {
            name: 'plain',
            language: 'r',
            source: `data <- data.frame(name = c("Earth", "Mars"), value = c(1L, 2L))
returned <- typerion::table(data)
data$name[[1]] <- "Changed"
#' @export
answer <- is.null(returned)`
          },
          {
            name: 'empty_columns',
            language: 'r',
            source: `data <- structure(list(), class = "data.frame", row.names = c("first", "second"))
typerion::table(data)`
          },
          {
            name: 'opaque_columns',
            language: 'r',
            source: `data <- data.frame(row.names = c("first", "second"))
data$model <- I(list(function() 1, function() 2))
typerion::table(data)`
          },
          {
            name: 'matrix_column',
            language: 'r',
            source: `data <- data.frame(id = 1:2)
data$model <- I(matrix(1:4, nrow = 2))
#' @export
shared <- data
picked <- typerion::table(data, select = "many", key = "id")
#' @export
answer <- is.matrix(picked$model) && nrow(picked$model) == 0L`
          }
        ]);
        expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
        expect(readAnswer(runtime, 'plain')).toBe('true');
        expect(await runtime.host.queryTable('plain', QUERY)).toMatchObject({
          rows: [
            ['Earth', '1'],
            ['Mars', '2']
          ],
          rowCount: 2
        });
        for (const name of ['empty_columns', 'opaque_columns']) {
          expect(await runtime.host.queryTable(name, QUERY)).toMatchObject({
            rows: [['first'], ['second']],
            rowCount: 2
          });
        }
        expect(readAnswer(runtime, 'matrix_column')).toBe('true');
        expect(await runtime.host.queryTable('matrix_column', QUERY)).toMatchObject({
          rows: [['1'], ['2']],
          rowCount: 2
        });
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );

  test(
    'leads row names other than the default as a rowname column',
    async () => {
      await withRuntime(async runtime => {
        const cases = [
          {name: 'default_names', call: 'data.frame(x = 1:2)', columns: ['x'], first: '1'},
          {
            name: 'row_names',
            call: 'data.frame(x = 1:2, row.names = c("a", "b"))',
            columns: ['rowname', 'x'],
            first: 'a'
          },
          {
            name: 'transposed',
            call: 'as.data.frame(t(data.frame(x = 1:2, y = 3:4)))',
            columns: ['rowname', 'V1', 'V2'],
            first: 'x'
          },
          {
            name: 'filtered',
            call: 'data.frame(x = 1:3)[2:3, , drop = FALSE]',
            columns: ['rowname', 'x'],
            first: '2'
          },
          {
            name: 'summary',
            call: 'as.data.frame(summary(data.frame(x = 1:2)))',
            columns: ['Var1', 'Var2', 'Freq'],
            first: ''
          }
        ];
        await runAndWait(
          runtime,
          cases.map(({name, call}): RunCell => ({name, language: 'r', source: `typerion::table(${call})`}))
        );
        expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
        for (const {name, columns, first} of cases) {
          const page = await runtime.host.queryTable(name, QUERY);
          expect({name, columns: readShownColumnNames(runtime, name), first: page?.rows[0]?.[0]}).toEqual({
            name,
            columns,
            first
          });
        }
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );

  test(
    'returns original native rows in table order and preserves pick arrays and optional match fields',
    async () => {
      await withRuntime(async runtime => {
        const cells = [
          {name: 'picker', language: 'r', source: PICKER_SOURCE},
          {
            name: 'reader',
            language: 'r',
            source: "#' @export\nanswer <- paste(cell.picker::selected$id, collapse = ',')"
          }
        ] satisfies readonly RunCell[];
        await runAndWait(runtime, cells);
        expect(readAnswer(runtime, 'picker')).toBe('""');
        runtime.host.setTableSelection('picker', ['c', 'b'], 1);
        await expect.poll(() => readAnswer(runtime, 'reader'), {timeout: 10_000}).toBe('"b,c"');
        expect(await runtime.host.queryTable('picker', {...QUERY, withPicks: true})).toMatchObject({
          pagePicked: [true, false, true],
          pickedCount: {kept: 2, total: 2}
        });
        runtime.host.setTableSelection('picker', ['a'], 2);
        await expect.poll(() => readAnswer(runtime, 'reader'), {timeout: 10_000}).toBe('"a"');
        runtime.host.setTableMatch(
          'picker',
          {
            search: '',
            filters: [{column: 'value', kind: 'range', min: 20}],
            exceptRowIds: ['c'],
            includeRowIds: ['b']
          },
          3
        );
        await expect.poll(() => readAnswer(runtime, 'reader'), {timeout: 10_000}).toBe('"b,a"');
        runtime.host.setTableMatch(
          'picker',
          {
            search: '',
            filters: [{column: 'value', kind: 'range', max: 10}],
            exceptRowIds: []
          },
          4
        );
        await expect.poll(() => readAnswer(runtime, 'reader'), {timeout: 10_000}).toBe('"b"');
        runtime.host.setTableSelection('picker', [], 5);
        await expect.poll(() => readAnswer(runtime, 'reader')).toBe('""');
        expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
        runtime.host.dropCells(['picker', 'reader']);
        expect(await runtime.host.queryTable('picker', QUERY)).toBeUndefined();
        await runAndWait(runtime, cells);
        expect(readAnswer(runtime, 'picker')).toBe('""');
        expect(await runtime.host.queryTable('picker', {...QUERY, withPicks: true})).toMatchObject({
          pagePicked: [false, false, false],
          pickedCount: {kept: 0, total: 0}
        });
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );

  test(
    'one returns NULL without picks and the latest whole-row pick as a native frame',
    async () => {
      await withRuntime(async runtime => {
        await runAndWait(runtime, [
          {
            name: 'one',
            language: 'r',
            source: `data <- data.frame(name = c("Earth", "Mars"), value = c(1L, 2L))
picked <- typerion::table(data, select = "one")
#' @export
answer <- if (is.null(picked)) "none" else paste(picked$name, nrow(picked), sep = ":")`
          }
        ]);
        expect(readAnswer(runtime, 'one')).toBe('"none"');
        const page = await runtime.host.queryTable('one', {...QUERY, withRowIds: {}});
        const rowIds = page?.pageRowIds;
        if (rowIds === undefined) {
          throw new Error('The R table did not publish its row identities.');
        }
        runtime.host.setTableSelection('one', rowIds, 1);
        await runtime.waitFor(message => readExport(message, 'one', 'answer') === '"Mars:1"');
        expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );

  test(
    'refuses invalid keys and duplicate calls clearly, then cleans up for the next body',
    async () => {
      await withRuntime(async runtime => {
        for (const [source, message] of [
          [
            'typerion::table(data.frame(id = c("a", "a")), select = "many", key = "id")',
            'Rows 1 and 2 have the same id, "a". A key names one row, so each row needs its own.'
          ],
          [
            'typerion::table(data.frame(id = "a"), select = "many", key = "missing")',
            'key "missing" is not a column of this table. Its columns are id.'
          ],
          [
            'typerion::table(data.frame(id = "a"), select = "several")',
            'select takes "one" or "many", not "several".'
          ],
          [
            'typerion::table(data.frame(id = "a"), select = NA_character_)',
            'select takes "one" or "many", not NA_character_.'
          ],
          [
            'typerion::table(data.frame(id = "a"), select = "many", key = NA_character_)',
            'key names a column, as a string, not NA_character_.'
          ],
          ['typerion::table(data.frame(id = "a"), key = "id")', 'select takes "one" or "many", not NULL.'],
          ['typerion::table(list(id = "a"))', 'table takes a data frame.'],
          [
            'typerion::table(data.frame(id = "a")); typerion::table(data.frame(id = "b"))',
            'This cell already shows a table. Put the second table in its own cell.'
          ]
        ] as const) {
          const since = runtime.messages.length;
          await runAndWait(runtime, [{name: 'refused', language: 'r', source}]);
          const result = runtime.messages.slice(since).find(event => event.type === 'cell-failed');
          expect(result).toMatchObject({type: 'cell-failed', error: expect.stringContaining(message)});
          expect(await runtime.host.queryTable('refused', QUERY)).toBeUndefined();
        }
        await runAndWait(runtime, [
          {name: 'recovered', language: 'r', source: 'typerion::table(data.frame(id = "live"))'}
        ]);
        expect(await runtime.host.queryTable('recovered', QUERY)).toMatchObject({
          rows: [['live']],
          rowCount: 1
        });
      });
    },
    R_TABLE_BRIDGE_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Runs the native host scenario and releases its runtime frame. */
async function withRuntime(body: (runtime: Runtime) => Promise<void>): Promise<void> {
  const runtime = startRuntime();
  try {
    await body(runtime);
  } finally {
    runtime.host.dispose();
    runtime.frame.remove();
  }
}

function readAnswer(runtime: Runtime, name: string): string | undefined {
  return runtime.messages.flatMap(message => readExport(message, name, 'answer') ?? []).at(-1);
}
