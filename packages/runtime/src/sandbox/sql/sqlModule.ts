import type {DataFileReader} from '#/sandbox/dataFiles.ts';
import type {SqlCheckTables} from '#/sandbox/sql/sqlCheck.ts';
import {createSqlRunner} from '#/sandbox/sql/sqlRunner.ts';
import type {ViewScope} from '#/sandbox/viewApi.ts';
import type {SqlCheckAnswer} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const runner = createSqlRunner();

/** @sideEffect Binds every query to this cell run's lifetime. */
export function createSqlModule(
  scope: ViewScope,
  finishInputs?: () => void,
  files?: DataFileReader
): Readonly<Record<string, unknown>> {
  return {
    query: (
      source: string,
      tables: Readonly<Record<string, unknown>> = {},
      parameters: Readonly<Record<string, unknown>> = {}
    ) => {
      const controller = new AbortController();
      scope.addDisposer(() =>
        controller.abort(new Error('This cell run ended before its SQL query finished.'))
      );
      try {
        return runner.run(source, tables, parameters, controller.signal, files);
      } finally {
        finishInputs?.();
      }
    }
  };
}

/*
 * Helpers.
 */

/**
 * What DuckDB finds of a query against empty stand-ins of `tables`, in turn with every run. Loads the
 * engine on the first call.
 * @sideEffect Queues work on the shared SQL engine.
 */
export function checkSqlSource(
  source: string,
  tables: SqlCheckTables,
  signal: AbortSignal
): Promise<SqlCheckAnswer> {
  return runner.check(source, tables, signal);
}

/** @sideEffect Starts loading SQL's engine and Worker, once, before any query asks for them. */
export function warmSqlRuntime(): void {
  runner.warm();
}

/** @sideEffect Ends SQL's Worker and rejects its outstanding work when the runtime leaves. */
export function disposeSqlRuntime(): void {
  runner.dispose();
}
