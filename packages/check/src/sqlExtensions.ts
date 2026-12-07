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
 * Types.
 */

type SqlScope = {query: boolean; relations: boolean; operand: boolean};

/*
 * Constants.
 */

const JSON_EXTENSION = /exists in the json extension\b/;

/** A macro can replace an extension function, so a changed catalog needs the runtime's own check. */
const CATALOG_STATEMENT = /(?:^|;)\s*(?:create|alter|drop)\b/i;

const SQL_TOKEN = /"(?:[^"]|"")*"|[A-Za-z_\u0080-\uFFFF][A-Za-z_0-9$\u0080-\uFFFF]*|[^\s]/g;
const QUERY_START = /^(?:;|select)$/;
const RELATION_END =
  /^(?:where|on|using|group|order|having|qualify|window|limit|offset|union|except|intersect|select)$/;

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
    const tableCalls = listTableCallPositions(cell.source);
    return listSqlFunctionMentions(cell.source).map(({name, from, to}) => ({
      cell,
      name,
      from,
      to,
      position: tableCalls.has(from) ? ('table' as const) : ('expression' as const)
    }));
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
    return calls.flatMap(({cell, name, from, to, position}): readonly Problem[] => {
      const key = `${position}:${name.toLowerCase()}`;
      if (!messages.has(key)) {
        messages.set(key, readExtensionError(connection, name, position));
      }
      const error = messages.get(key);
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
          message: problem.message,
          code: 'sql-capability'
        }
      ];
    });
  } finally {
    connection.close();
    engine.reset();
  }
}

/** Only an unavailable extension counts. JSON is available in the browser's pinned engine. */
function readExtensionError(
  connection: DuckDBConnection,
  name: string,
  position: 'table' | 'expression'
): string | undefined {
  const identifier = `"${name.replaceAll('"', '""')}"`;
  const sql = position === 'table' ? `select * from ${identifier}(NULL)` : `select ${identifier}(NULL)`;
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
  return undefined;
}

/** FROM lists and JOIN operands are relations. Function arguments start a separate expression scope. */
function listTableCallPositions(source: string): ReadonlySet<number> {
  const positions = new Set<number>();
  const scopes: SqlScope[] = [{query: true, relations: false, operand: false}];
  for (const token of blankSqlStringsAndComments(source).matchAll(SQL_TOKEN)) {
    const scope = scopes[scopes.length - 1]!;
    const word = token[0].toLowerCase();
    if (word === '(') {
      scopes.push({query: false, relations: scope.operand, operand: scope.operand});
      scope.operand = false;
    } else if (word === ')') {
      if (scopes.length > 1) {
        scopes.pop();
      }
    } else if (advanceSqlScope(scope, word)) {
      positions.add(token.index);
    }
  }
  return positions;
}

function advanceSqlScope(scope: SqlScope, word: string): boolean {
  if (QUERY_START.test(word)) {
    scope.query = true;
    scope.relations = false;
    scope.operand = false;
  } else if ((word === 'from' && scope.query) || word === 'join') {
    scope.relations = true;
    scope.operand = true;
  } else if (RELATION_END.test(word)) {
    scope.relations = false;
    scope.operand = false;
  } else if (word === ',' && scope.relations) {
    scope.operand = true;
  } else if (word !== 'lateral') {
    const operand = scope.operand;
    scope.operand = false;
    return operand;
  }
  return false;
}
