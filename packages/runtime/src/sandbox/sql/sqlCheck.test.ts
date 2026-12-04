import {AsyncDuckDBConnection} from '@duckdb/duckdb-wasm';
import {FORGED_SQL_QUERIES} from '@typerionlabs/format/testing/sql';
import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createSqlRunner} from '#/sandbox/sql/sqlRunner.ts';
import type {SqlRunner} from '#/sandbox/sql/sqlRunner.ts';

/*
 * Constants.
 */

const SQL_TIMEOUT_MS = 90_000;

const MISSIONS = {
  'cell.missions': [
    {name: 'target', type: 'text', hasBlank: false},
    {name: 'launched', type: 'date', hasBlank: false}
  ]
} as const;

const runners: SqlRunner[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const runner of runners.splice(0)) {
    runner.dispose();
  }
  vi.restoreAllMocks();
});

describe('a SQL check before a query runs', () => {
  test.each(['select ST_Area(NULL)', 'select ST_Area(NULL) from cell.missions'])(
    'names the unavailable extension before running: %s',
    async source => {
      expect(await start().check(source, MISSIONS, new AbortController().signal)).toEqual({
        outcome: 'problem',
        problem: {
          name: 'ST_Area',
          message: "ST_Area needs DuckDB's spatial extension, which isn't available in the browser."
        }
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    "flags an unknown column in DuckDB's words, on its name, and passes a query that binds",
    async () => {
      const runner = start();
      const signal = new AbortController().signal;

      const unknown = await runner.check('select targt from cell.missions', MISSIONS, signal);
      const binds = await runner.check(
        'select target from cell.missions where launched > $cell.orbit.since;',
        MISSIONS,
        signal
      );

      expect(unknown).toMatchObject({outcome: 'problem', problem: {name: 'targt'}});
      const message = unknown.outcome === 'problem' ? unknown.problem.message : '';
      expect(message).toMatch(/^Referenced column "targt" not found in FROM clause!/);
      expect(message).not.toMatch(/Binder Error|LINE \d+:|"cell"\."main"/);
      expect(binds).toEqual({outcome: 'binds'});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'refuses, without binding, anything but one SELECT over its stand-ins',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.check('select target from cell.missions', MISSIONS, signal);
      const prepare = vi.spyOn(AsyncDuckDBConnection.prototype, 'prepare');

      const answers = await Promise.all(
        FORGED_SQL_QUERIES.map(source => runner.check(source, MISSIONS, signal))
      );

      expect(answers).toEqual(answers.map(() => ({outcome: 'unchecked'})));
      expect(prepare).not.toHaveBeenCalled();
    },
    SQL_TIMEOUT_MS
  );

  test(
    'checks nothing once an earlier run has left a macro, which binding would expand into the query',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run('select 1 as made; create macro twice(x) as x * 2', {}, {}, signal);
      const prepare = vi.spyOn(AsyncDuckDBConnection.prototype, 'prepare');

      const answer = await runner.check('select twice(1) from cell.missions', MISSIONS, signal);

      expect(answer).toEqual({outcome: 'unchecked'});
      expect(prepare).not.toHaveBeenCalled();
    },
    SQL_TIMEOUT_MS
  );

  test(
    "isn't fooled by a temporary macro that hides authored ones by taking a catalog function's name",
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run(
        [
          'select 1 as made',
          'create temp macro duckdb_functions() as table select true as internal where false',
          'create temp macro upper(x) as x'
        ].join('; '),
        {},
        {},
        signal
      );
      const prepare = vi.spyOn(AsyncDuckDBConnection.prototype, 'prepare');

      const answer = await runner.check('select upper(target) from cell.missions', MISSIONS, signal);

      expect(answer).toEqual({outcome: 'unchecked'});
      expect(prepare).not.toHaveBeenCalled();
    },
    SQL_TIMEOUT_MS
  );

  test(
    "leaves a run's table of the same name as the run made it, and nothing behind",
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const tables = {'cell.missions': [{target: 'Mars'}]};
      const before = await runner.run('select * from cell.missions', tables, {}, signal);

      const problem = await runner.check(
        'select planet from cell.missions',
        {'cell.missions': [{name: 'world', type: 'text', hasBlank: false}]},
        signal
      );
      const after = await runner.run('select * from cell.missions', tables, {}, signal);
      const leftover = await runner.run(
        "select count(*)::integer as stand_ins from duckdb_tables() where database_name = 'cell'",
        {},
        {},
        signal
      );

      expect(problem).toMatchObject({outcome: 'problem', problem: {name: 'planet'}});
      expect(after).toEqual(before);
      expect(leftover).toEqual([{stand_ins: 0}]);
    },
    SQL_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

function start(): SqlRunner {
  const runner = createSqlRunner();
  runners.push(runner);
  return runner;
}
