import type * as DuckDB from '@duckdb/duckdb-wasm/blocking';
import type {DuckDBConnection} from '@duckdb/duckdb-wasm/blocking';
import type {Problem} from '@typerionlabs/compiler/check';
import type {Notebook} from '@typerionlabs/format';
import {
  blankSqlStringsAndComments,
  findSqlCapabilityProblem,
  listSqlFunctionMentions,
  readSqlExtensionProblem
} from '@typerionlabs/format/cells';
import {isQueryCell} from '@typerionlabs/format/languages';

/*
 * Constants.
 */

const JSON_EXTENSION = /exists in the json extension\b/;

/** A macro can replace an extension function, so a changed catalog needs the runtime's own check. */
const CATALOG_STATEMENT = /(?:^|;)\s*(?:create|alter|drop)\b/i;

/*
 * Helpers.
 */

/**
 * Asks the pinned engine about function names, never authored expressions or relations.
 * @sideEffect Loads DuckDB's local Wasm and prepares constant-only catalog probes.
 */
export async function checkSqlExtensions(
  notebook: Notebook,
  mainModule: string,
  loadBindings: () => typeof DuckDB
): Promise<readonly Problem[]> {
  const hasAuthoredCatalog = notebook.cells.some(
    cell => isQueryCell(cell) && CATALOG_STATEMENT.test(blankSqlStringsAndComments(cell.source))
  );
  if (hasAuthoredCatalog) {
    return [];
  }
  const calls = notebook.cells.flatMap(cell => {
    if (!isQueryCell(cell) || findSqlCapabilityProblem(cell.source) !== undefined) {
      return [];
    }
    return listSqlFunctionMentions(cell.source).map(({name, from, to}) => ({cell, name, from, to}));
  });
  if (calls.length === 0) {
    return [];
  }
  const bindings = loadBindings();
  const engine = await bindings.createDuckDB(
    {mvp: {mainModule, mainWorker: ''}, eh: {mainModule, mainWorker: ''}},
    new bindings.VoidLogger(),
    bindings.NODE_RUNTIME
  );
  await engine.instantiate();
  engine.open({maximumThreads: 1});
  const connection = engine.connect();
  try {
    connection.query(
      'set global autoinstall_known_extensions=false; set global autoload_known_extensions=false'
    );
    const messages = new Map<string, string | undefined>();
    return calls.flatMap(({cell, name, from, to}): readonly Problem[] => {
      const folded = name.toLowerCase();
      if (!messages.has(folded)) {
        messages.set(folded, readExtensionError(connection, name));
      }
      const error = messages.get(folded);
      const problem =
        error === undefined ? undefined : readSqlExtensionProblem(cell.source.slice(from, to), error);
      if (problem === undefined) {
        return [];
      }
      const before = cell.source.slice(0, from);
      return [
        {
          cell: cell.name,
          line: before.split('\n').length,
          column: from - before.lastIndexOf('\n'),
          severity: 'error',
          language: 'sql',
          message: problem.message
        }
      ];
    });
  } finally {
    connection.close();
    engine.reset();
  }
}

/** Only an unavailable extension counts. JSON is available in the browser's pinned engine. */
function readExtensionError(connection: DuckDBConnection, name: string): string | undefined {
  const identifier = `"${name.replaceAll('"', '""')}"`;
  for (const sql of [`select ${identifier}(NULL)`, `select * from ${identifier}(NULL)`]) {
    try {
      connection.prepare(sql).close();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        !JSON_EXTENSION.test(message) &&
        readSqlExtensionProblem(`${identifier}(NULL)`, message) !== undefined
      ) {
        return message;
      }
    }
  }
  return undefined;
}
