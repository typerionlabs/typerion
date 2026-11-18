import {afterAll, describe, expect, test} from 'vite-plus/test';

import {disposers, readExport, startRuntime} from '#/runtimeHost.fixture.ts';
import {readPrintedEntries, readRunOutcome} from '#/sandbox/r/rOutput.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';

/*
 * Constants.
 */

/** Long enough to start the real R worker from its checked runtime files. */
const R_EXPORT_TIMEOUT_MS = 120_000;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('readRunOutcome', () => {
  test('reads raw SVG without chart backing and refuses invalid or oversized markup', () => {
    const markup = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="12" /></svg>';
    expect(readRunOutcome(list({svg: scalar(markup)}))).toMatchObject({display: {kind: 'svg', markup}});
    expect(() => readRunOutcome(list({svg: numeric(3)}))).toThrow('invalid SVG');
    expect(readRunOutcome(list({svg: scalar('x'.repeat(FIGURE_CAPS.svg.length + 1))}))).toMatchObject({
      error: expect.any(String)
    });
  });

  test("reads a run's error, or its shared values, with what only R can use by its class", () => {
    expect(readRunOutcome(list({error: strings('Error: no')}))).toEqual({error: 'Error: no'});
    expect(
      readRunOutcome(
        list({
          shared: list({
            total: list({t: strings('num'), v: {type: 'double', values: [2]}}),
            fit: list({t: strings('r')})
          }),
          classes: list({total: strings('numeric'), fit: strings('lm')})
        })
      )
    ).toEqual({
      exports: {total: 2},
      code: {fit: 'lm'},
      rShares: [
        {name: 'total', type: 'number'},
        {name: 'fit', type: 'R'}
      ]
    });
  });

  test('reads a Plotly figure and retains its native chart rows', () => {
    const figureJson = '{"data":[{"type":"pie"}],"layout":{}}';
    const outcome = readRunOutcome(
      list({
        plotly: object({
          figureJson: scalar(figureJson),
          plotlyVersion: scalar('2.25.2'),
          alt: scalar('Sales'),
          inkColors: object({ink: scalar('black'), grid: scalar('gray')}),
          rows: object({
            value: array(
              object({Label: scalar('A'), Value: list({t: strings('num'), v: {type: 'double', values: [2]}})})
            )
          })
        })
      })
    );
    expect(outcome).toMatchObject({
      display: {kind: 'plotly'},
      table: {rows: [{Label: 'A', Value: 2}]}
    });
  });

  test('keeps native SVG backing and typed columns even when no marks are visible', () => {
    const outcome = readRunOutcome(
      list({
        chart: object({
          figure: object({markup: scalar('<svg viewBox="0 0 10 10"/>'), marks: array()}),
          rows: object({
            value: object({
              rows: array(object({count: numeric(2)})),
              columnTypes: array(
                object({name: scalar('count'), type: scalar('number'), hasBlank: logical(false)})
              )
            })
          })
        })
      })
    );
    if ('error' in outcome || outcome.table === undefined) {
      throw new Error('The native SVG lost its backing table.');
    }
    expect(outcome.display).toEqual({kind: 'svg', markup: '<svg viewBox="0 0 10 10"/>', marks: []});
    expect(outcome.table.rows).toEqual([{count: 2}]);
    expect(readTableColumns(outcome.table.rows)).toEqual([{name: 'count', type: 'number', hasBlank: false}]);
  });

  test('keeps a native marks refusal distinct from a backing-data refusal', () => {
    const figure = object({
      markup: scalar('<svg viewBox="0 0 10 10"/>'),
      marksError: scalar('Too many marks.')
    });
    const withRows = readRunOutcome(
      list({
        chart: object({
          figure,
          rows: object({
            value: object({
              rows: array(object({count: numeric(2)})),
              columnTypes: array(
                object({name: scalar('count'), type: scalar('number'), hasBlank: logical(false)})
              )
            })
          })
        })
      })
    );
    expect(withRows).toMatchObject({
      display: {marksError: 'Too many marks.'},
      table: {rows: [{count: 2}]}
    });
    const withoutRows = readRunOutcome(
      list({chart: object({figure, rows: object({error: scalar('The data cannot be read.')})})})
    );
    expect(withoutRows).toMatchObject({
      display: {marksError: 'Too many marks.', dataError: 'The data cannot be read.'}
    });
    expect(withoutRows).not.toHaveProperty('table');
  });

  test.each([
    object({markup: scalar('<svg/>')}),
    object({markup: scalar('<svg/>'), marks: array(), marksError: scalar('No marks.')}),
    object({
      markup: scalar('<svg/>'),
      marks: array(object({x: scalar('bad'), y: numeric(0), lines: array()}))
    })
  ])('refuses malformed native SVG metadata instead of discarding it', figure => {
    expect(() =>
      readRunOutcome(
        list({chart: object({figure, rows: object({error: scalar('The data cannot be read.')})})})
      )
    ).toThrow();
  });

  test('reports an oversized native figure before the display parses its drawing', () => {
    const packet = (figureJson: string) =>
      object({
        figureJson: scalar(figureJson),
        plotlyVersion: scalar('2.25.2'),
        rows: object({value: array()})
      });
    const oversized = readRunOutcome(list({plotly: packet('x'.repeat(4 * 1024 * 1024 + 1))}));
    expect(oversized).toMatchObject({error: expect.any(String)});
  });

  test('reads empty tables and retains their column metadata', () => {
    const outcome = readRunOutcome(
      list({
        table: object({
          rows: array(),
          columnTypes: array(
            object({name: scalar('count'), type: scalar('number'), hasBlank: logical(false)})
          )
        })
      })
    );
    if ('error' in outcome || outcome.table === undefined) {
      throw new Error('Expected a table');
    }
    expect(outcome.table.rows).toEqual([]);
    expect(readTableColumns(outcome.table.rows)).toEqual([{name: 'count', type: 'number', hasBlank: false}]);
    expect(outcome.table.selection).toBeUndefined();
  });

  test.each([
    {selection: object({mode: scalar('one')}), expected: {mode: 'one'}},
    {selection: object({mode: scalar('many'), key: scalar('name')}), expected: {mode: 'many', key: 'name'}}
  ])('reads rows in order with selection $expected', ({selection, expected}) => {
    const outcome = readRunOutcome(
      list({
        table: object({
          rows: array(object({name: scalar('second')}), object({name: scalar('first')})),
          columnTypes: array(object({name: scalar('name'), type: scalar('text'), hasBlank: logical(false)})),
          selection
        })
      })
    );
    if ('error' in outcome || outcome.table === undefined) {
      throw new Error('Expected a table');
    }
    expect(outcome.table.rows).toEqual([{name: 'second'}, {name: 'first'}]);
    expect(readTableColumns(outcome.table.rows)).toEqual([{name: 'name', type: 'text', hasBlank: false}]);
    expect(outcome.table.selection).toEqual(expected);
  });

  test('reads rows without columns and does not publish a table on error', () => {
    const packet = object({rows: array(object({}), object({})), columnTypes: array()});
    const outcome = readRunOutcome(list({table: packet}));
    if ('error' in outcome || outcome.table === undefined) {
      throw new Error('Expected a table');
    }
    expect(outcome.table.rows).toEqual([{}, {}]);
    expect(readTableColumns(outcome.table.rows)).toEqual([]);
    expect(readRunOutcome(list({error: strings('failed'), table: scalar('invalid')}))).toEqual({
      error: 'failed',
      fileControls: undefined
    });
  });

  test.each([
    object({rows: array()}),
    object({rows: scalar('not rows'), columnTypes: array()}),
    object({rows: array(scalar('not a row')), columnTypes: array()}),
    object({
      rows: array(),
      columnTypes: array(object({name: scalar('bad'), type: scalar('wrong'), hasBlank: logical(false)}))
    }),
    object({rows: array(), columnTypes: array(), selection: object({mode: scalar('invalid')})}),
    object({
      rows: array(),
      columnTypes: array(),
      selection: object({mode: scalar('one'), key: logical(false)})
    })
  ])('rejects invalid table packets', packet => {
    expect(() => readRunOutcome(list({table: packet}))).toThrow(/R reported invalid|R reported an invalid/);
  });

  test('reads the package identified by an R failure', () => {
    expect(
      readRunOutcome(
        list({error: strings('Error: missing package'), package: strings('notapackagedynamicanywhere')})
      )
    ).toMatchObject({
      error: 'Error: missing package',
      package: {ecosystem: 'cran', name: 'notapackagedynamicanywhere'}
    });
  });

  test('reads the web address a failed read named, for the lane to word', () => {
    expect(
      readRunOutcome(
        list({
          error: strings('Error in file(file, "rt"): cannot open'),
          unread: strings('https://x.test/a.csv')
        })
      )
    ).toEqual({
      error: 'Error in file(file, "rt"): cannot open',
      fileControls: undefined,
      unread: 'https://x.test/a.csv'
    });
  });
  test.each(['shared', 'R-only'] as const)(
    'R export names preserve an own __proto__ entry for %s values',
    kind => {
      const exportName = '__proto__';
      const value =
        kind === 'shared'
          ? list({t: strings('num'), v: {type: 'double', values: [42]}})
          : list({t: strings('r')});
      const outcome = readRunOutcome(
        list({
          shared: list({
            [exportName]: value,
            ordinary: list({t: strings('num'), v: {type: 'double', values: [7]}})
          }),
          classes: list({[exportName]: strings('function')})
        })
      );
      if ('error' in outcome) {
        throw new Error(outcome.error);
      }
      const record = kind === 'shared' ? outcome.exports : outcome.code;
      expect(Object.hasOwn(record, exportName)).toBe(true);
      expect(record[exportName]).toBe(kind === 'shared' ? 42 : 'function');
      expect(outcome.exports.ordinary).toBe(7);
    }
  );

  test(
    'R export names reach genuine TypeScript and R consumers without dropping __proto__',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([
        {name: 'origin', language: 'r', source: "#' @export\n`__proto__` <- list(answer = 42)"},
        {
          name: 'consumer',
          javascript: "import {__proto__ as value} from 'cell:origin'; export const result = value.answer;"
        },
        {name: 'functions', language: 'r', source: "#' @export\n`__proto__` <- function() 7L"},
        {name: 'rpeer', language: 'r', source: "#' @export\nresult <- cell.functions::`__proto__`()"}
      ]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      for (const name of ['origin', 'functions']) {
        const origin = runtime.messages.find(
          message => message.type === 'cell-finished' && message.runId === runId && message.name === name
        );
        expect(origin).toMatchObject({
          exports: expect.arrayContaining([
            expect.objectContaining({name: '__proto__', preview: expect.any(String)})
          ])
        });
      }
      for (const [name, result] of [
        ['consumer', '42'],
        ['rpeer', '7']
      ] as const) {
        const finished = runtime.messages.find(
          message => message.type === 'cell-finished' && message.runId === runId && message.name === name
        );
        if (finished === undefined) {
          throw new Error(`The native ${name} consumer did not finish.`);
        }
        expect(readExport(finished, name, 'result')).toBe(result);
      }
    },
    R_EXPORT_TIMEOUT_MS
  );
});

describe('readPrintedEntries', () => {
  test('logs standard output, and tells warnings from messages on standard error', () => {
    expect(
      readPrintedEntries([
        {type: 'stdout', data: '[1] 2'},
        {type: 'stderr', data: 'hello'},
        {type: 'stderr', data: 'Warning: careful'},
        {type: 'prompt', data: '> '},
        {type: 'stdout', data: 3}
      ])
    ).toEqual([
      {level: 'log', text: '[1] 2'},
      {level: 'info', text: 'hello'},
      {level: 'warn', text: 'Warning: careful'}
    ]);
  });
});

/*
 * Helpers.
 */

function list(members: Readonly<Record<string, unknown>>): {
  readonly type: string;
  readonly names: string[];
  readonly values: unknown[];
} {
  return {type: 'list', names: Object.keys(members), values: Object.values(members)};
}

function strings(...values: string[]): {readonly type: string; readonly values: string[]} {
  return {type: 'character', values};
}

function object(members: Readonly<Record<string, unknown>>) {
  return list({
    t: strings('object'),
    names: strings(...Object.keys(members)),
    values: listValues(Object.values(members))
  });
}

function array(...values: unknown[]) {
  return list({t: strings('array'), values: listValues(values)});
}

function listValues(values: readonly unknown[]) {
  return {type: 'list', values};
}

function scalar(value: string) {
  return list({t: strings('chr'), v: strings(value)});
}

function numeric(value: number) {
  return list({t: strings('num'), v: {type: 'double', values: [value]}});
}

function logical(value: boolean) {
  return list({t: strings('lgl'), v: {type: 'logical', values: [value]}});
}
