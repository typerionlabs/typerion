import {createSqlRunner} from '#/sandbox/sql/sqlRunner.ts';
import type {ViewScope} from '#/sandbox/viewApi.ts';

/*
 * Constants.
 */

const runner = createSqlRunner();

/** @sideEffect Binds every query to this cell run's lifetime. No engine files load until query is called. */
export function createSqlModule(
  scope: ViewScope,
  finishInputs?: () => void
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
        return runner.run(source, tables, parameters, controller.signal);
      } finally {
        finishInputs?.();
      }
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect Ends SQL's Worker and rejects its outstanding work when the runtime leaves. */
export function disposeSqlRuntime(): void {
  runner.dispose();
}
