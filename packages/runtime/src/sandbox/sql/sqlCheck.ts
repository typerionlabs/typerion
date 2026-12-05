/*
 * A query checked before it runs: DuckDB binds it against empty stand-in tables of the columns each
 * table declares, and never runs it. The host sends only a single `SELECT` that reads known tables, and
 * this module doesn't trust that: it parses the query without binding it, and checks nothing that isn't
 * one `SELECT` whose every table is a stand-in, so binding can't read a file or fetch a URL.
 */

import type {AsyncDuckDBConnection} from '@duckdb/duckdb-wasm';
import type {ResultColumn} from '@typerionlabs/format';
import {
  listSqlParameterMentions,
  readSqlExtensionProblem,
  SQL_CELL_CATALOG
} from '@typerionlabs/format/cells';

import {readSelectSyntax} from '#/sandbox/sql/pickPredicates.ts';
import {quoteSql, quoteSqlText, TYPE_BY_KIND} from '#/sandbox/sql/sqlValues.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';
import type {SqlCheckAnswer, SqlCheckProblem} from '#/schemas/messages.ts';

/*
 * Types.
 */

/** Each table a query reads, by the name it writes, with the columns that table declares. */
export type SqlCheckTables = Readonly<Record<string, readonly ResultColumn[]>>;

/*
 * Constants.
 */

const DEFAULT_SCHEMA = 'main';

const SEMICOLONS_AT_END = /;\s*$/;

/** DuckDB's error for a query it can't parse, which the run reports. */
const PARSER_ERROR_PATTERN = /^Parser Error:/;

/**
 * The errors a check shows, each a name the query uses that doesn't exist, with that name. Any other
 * error, such as a type DuckDB can't cast, may come of a stand-in's types differing from a run's, so it
 * waits for the run.
 */
const NOT_FOUND_PATTERNS: readonly RegExp[] = [
  /Referenced column "([^"]+)" not found/,
  /does not have a column named "([^"]+)"/,
  /Table with name ([^\s!]+) does not exist/,
  /Function with name ([^\s!(]+) does not exist/
];

/** The only names a check's tables may have: a cell's table, as a query writes it. */
const CELL_TABLE_NAME = /^cell\.[A-Za-z_]\w*$/i;

/**
 * A row for each thing an earlier run authored that a query could reach besides its stand-ins: a macro
 * or a view, temporary or not, which binding expands and could read a file or a URL, another database,
 * a `cell` schema that would shadow the stand-ins, or an extension setting that lets binding download
 * one. Each catalog function is named in full, and nothing else is a function, so an authored macro of
 * the same name can't answer for it.
 */
const AUTHORED_REACH_SQL = `select 1 from system.main.duckdb_functions() where not internal
union all select 1 from system.main.duckdb_views() where not internal
union all select 1 from system.main.duckdb_databases() where not internal and database_name <> 'memory'
union all select 1 from system.main.duckdb_schemas() where schema_name = 'cell'
union all select 1 from system.main.duckdb_settings()
  where (name = 'autoload_known_extensions' or name = 'autoinstall_known_extensions') and value = 'true'
union all select 1 from system.main.duckdb_settings() where name = 'custom_extension_repository' and value <> ''
limit 1`;

const BINDS: SqlCheckAnswer = {outcome: 'binds'};

const UNCHECKED: SqlCheckAnswer = {outcome: 'unchecked'};

/** The kinds of relation a check never binds, since binding one can read a file or fetch a URL. */
const REFUSED_RELATIONS: ReadonlySet<string> = new Set(['TABLE_FUNCTION', 'SHOW_REF', 'COLUMN_DATA']);

const BASE_TABLE = 'BASE_TABLE';

/*
 * Helpers.
 */

/**
 * Whether `source` binds against stand-ins of `tables`, what doesn't exist when it doesn't, or
 * `unchecked` when it isn't a query this checks or a newer check replaced it. The stand-ins live in a
 * `cell` catalog attached for this check alone, which a run never shares, since the runner does one at
 * a time.
 * @sideEffect Attaches, fills and detaches the `cell` catalog. Only a failed detach throws, as a
 * `SqlCheckCleanupError`, so the caller retires the engine rather than leave stand-ins behind.
 */
export async function checkSqlQuery(
  connection: AsyncDuckDBConnection,
  source: string,
  tables: SqlCheckTables,
  signal: AbortSignal
): Promise<SqlCheckAnswer> {
  if (!Object.keys(tables).every(name => CELL_TABLE_NAME.test(name))) {
    return UNCHECKED;
  }
  const rewritten = rewriteParameters(source).replace(SEMICOLONS_AT_END, '');
  const syntax = await readSelectSyntax(connection, rewritten, signal).catch(() => undefined);
  if (syntax === undefined || !checkReadsOnlyTables(syntax, tables)) {
    return UNCHECKED;
  }
  if (signal.aborted || (await checkHasAuthoredReach(connection))) {
    return UNCHECKED;
  }
  const isAttached = await connection.query(`attach ':memory:' as ${quoteSql(SQL_CELL_CATALOG)}`).then(
    () => true,
    () => false
  );
  if (!isAttached) {
    return UNCHECKED;
  }
  try {
    const isReady = await createStandIns(connection, tables).then(
      () => true,
      () => false
    );
    return isReady ? await bindQuery(connection, rewritten, source) : UNCHECKED;
  } finally {
    await connection.query(`detach ${quoteSql(SQL_CELL_CATALOG)}`).catch((error: unknown) => {
      throw new SqlCheckCleanupError(error);
    });
  }
}

/** A check that couldn't detach its stand-ins, which leaves the engine unsafe to share. */
export class SqlCheckCleanupError extends Error {
  constructor(cause: unknown) {
    super('A SQL check could not remove its stand-in tables.', {cause});
  }
}

/**
 * Whether DuckDB's parse of a query is one statement whose every table is a stand-in, and that names no
 * table function, file or URL.
 */
function checkReadsOnlyTables(syntax: string, tables: SqlCheckTables): boolean {
  const parsed: unknown = JSON.parse(syntax);
  const statements: unknown = readField(parsed, 'statements');
  if (!Array.isArray(statements) || statements.length !== 1) {
    return false;
  }
  const allowed = new Set(Object.keys(tables).map(name => name.toLowerCase()));
  return checkRelations(statements, allowed);
}

/** @sideEffect Asks DuckDB's catalog what an earlier run left in it. */
/** A catalog that can't be read, as when an authored macro breaks DuckDB's own, counts as reached. */
async function checkHasAuthoredReach(connection: AsyncDuckDBConnection): Promise<boolean> {
  return connection.query(AUTHORED_REACH_SQL).then(
    result => result.numRows > 0,
    () => true
  );
}

/** @sideEffect Prepares and closes the query, which binds it without running it. */
async function bindQuery(
  connection: AsyncDuckDBConnection,
  sql: string,
  source: string
): Promise<SqlCheckAnswer> {
  try {
    const prepared = await connection.prepare(sql);
    await prepared.close().catch(() => undefined);
    return BINDS;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const problem = readSqlExtensionProblem(source, message) ?? readProblem(error);
    return problem === undefined ? UNCHECKED : {outcome: 'problem', problem};
  }
}

function checkRelations(value: unknown, allowed: ReadonlySet<string>): boolean {
  if (Array.isArray(value)) {
    return value.every(item => checkRelations(item, allowed));
  }
  if (value === null || typeof value !== 'object') {
    return true;
  }
  const type = readField(value, 'type');
  if (typeof type === 'string' && REFUSED_RELATIONS.has(type)) {
    return false;
  }
  if (type === BASE_TABLE && !allowed.has(readTableName(value))) {
    return false;
  }
  return Object.values(value).every(child => checkRelations(child, allowed));
}

/**
 * A parsed table's name as a stand-in's: `cell.<table>`, written as a schema and a table. Any other
 * layout, such as a catalog or a quoted path, names nothing a check creates, so it reads as no name.
 */
function readTableName(table: object): string {
  const [catalog, schema, name] = ['catalog_name', 'schema_name', 'table_name'].map(field =>
    readField(table, field)
  );
  if (catalog !== '' || typeof schema !== 'string' || typeof name !== 'string') {
    return '';
  }
  return `${schema}.${name}`.toLowerCase();
}

/** A parameter has no value before its cell runs, so each binds as an unset variable, which is null. */
function rewriteParameters(source: string): string {
  return listSqlParameterMentions(source)
    .toReversed()
    .reduce(
      (sql, mention) =>
        `${sql.slice(0, mention.from)}getvariable(${quoteSqlText(mention.name)})${sql.slice(mention.to)}`,
      source
    );
}

/** @sideEffect Creates an empty table for each of `tables` in the attached `cell` catalog. */
async function createStandIns(connection: AsyncDuckDBConnection, tables: SqlCheckTables): Promise<void> {
  for (const [name, columns] of Object.entries(tables)) {
    const [, table = ''] = name.split('.');
    const qualified = `${quoteSql(SQL_CELL_CATALOG)}.${quoteSql(DEFAULT_SCHEMA)}.${quoteSql(table)}`;
    const columnList = columns
      .map(column => `${quoteSql(column.name)} ${TYPE_BY_KIND[column.type]}`)
      .join(', ');
    await connection.query(`create table if not exists ${qualified} (${columnList})`);
  }
}

/** A name DuckDB couldn't find, in its words, or nothing for any other error, which the run reports. */
function readProblem(error: unknown): SqlCheckProblem | undefined {
  const message = error instanceof Error ? error.message : String(error);
  if (PARSER_ERROR_PATTERN.test(message)) {
    return undefined;
  }
  const name = readMissingName(message)?.slice(0, MAX_TEXT_LENGTH);
  if (name === undefined) {
    return undefined;
  }
  return {message: cleanMessage(message).slice(0, MAX_ERROR_LENGTH), name};
}

/** The column, table or function an error says doesn't exist, as the query names it. */
function readMissingName(message: string): string | undefined {
  for (const pattern of NOT_FOUND_PATTERNS) {
    const name = pattern.exec(message)?.[1];
    if (name !== undefined) {
      return name.split('.').at(-1);
    }
  }
  return undefined;
}

/**
 * DuckDB's message in the query's terms. Its excerpt of the statement is dropped, since the statement
 * wraps the query in what the runtime adds, and a cell's table is named as the query names it, not
 * with the schema DuckDB keeps it in. The kind of error DuckDB starts with, such as `Binder Error`, is
 * its own jargon, so it goes too.
 */
function cleanMessage(message: string): string {
  const lines = message.split('\n');
  const kept = lines.filter(
    (line, index) => !/^LINE \d+:/.test(line) && !/^LINE \d+:/.test(lines[index - 1] ?? '')
  );
  return kept
    .join('\n')
    .replace(/^[A-Z][A-Za-z ]* Error: /, '')
    .replaceAll(`"${SQL_CELL_CATALOG}"."${DEFAULT_SCHEMA}".`, `${SQL_CELL_CATALOG}.`)
    .replaceAll(`${SQL_CELL_CATALOG}.${DEFAULT_SCHEMA}.`, `${SQL_CELL_CATALOG}.`)
    .trim();
}

function readField(value: unknown, field: string): unknown {
  return value !== null && typeof value === 'object' ? Reflect.get(value, field) : undefined;
}
