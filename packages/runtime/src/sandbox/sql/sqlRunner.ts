import type {
  AsyncDuckDBConnection,
  AsyncPreparedStatement,
  ScriptTokens,
  TokenType
} from '@duckdb/duckdb-wasm';
import type {ResultColumn} from '@typerionlabs/format';
import {
  describeSqlCapabilityError,
  findSqlCapabilityProblem,
  listSqlTableMentions,
  SQL_CELL_CATALOG
} from '@typerionlabs/format/cells';
import type {SqlTableMention} from '@typerionlabs/format/cells';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';
import * as v from 'valibot';

import {checkIsDataPath, normalizeDataPath} from '#/sandbox/dataFiles.ts';
import type {DataFileReader} from '#/sandbox/dataFiles.ts';
import {computeOutOfMemorySentence} from '#/sandbox/outOfMemory.ts';
import {readTransportPick} from '#/sandbox/pickTransport.ts';
import {checkIsSignal} from '#/sandbox/signals.ts';
import {loadSqlDatabase} from '#/sandbox/sql/duckdb.ts';
import type {SqlDatabase} from '#/sandbox/sql/duckdb.ts';
import {readSelectSyntax, rewritePickPredicates} from '#/sandbox/sql/pickPredicates.ts';
import {checkSqlQuery, SqlCheckCleanupError} from '#/sandbox/sql/sqlCheck.ts';
import type {SqlCheckTables} from '#/sandbox/sql/sqlCheck.ts';
import {
  categoryComparisonName,
  computeBinding,
  computeCategoryComparisonBinding,
  convertSqlRow,
  planSqlColumn,
  quoteSql,
  quoteSqlText,
  readInputColumns,
  computePickPredicates,
  rewriteSqlParameters,
  toInputRows
} from '#/sandbox/sql/sqlValues.ts';
import type {ColumnPlan, InputColumn} from '#/sandbox/sql/sqlValues.ts';
import {attachTableColumns, checkTableColumnNames} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';
import type {SqlCheckAnswer} from '#/schemas/messages.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Types.
 */

export type SqlRunner = {
  readonly run: (
    source: string,
    tables: Readonly<Record<string, unknown>>,
    parameters: Readonly<Record<string, unknown>>,
    signal: AbortSignal,
    /** The notebook's files, which a query reads by their paths, such as `FROM 'data/stars.csv'`. */
    files?: DataFileReader
  ) => Promise<readonly TableRow[]>;
  /** Binds a query against empty stand-ins of `tables` without running it, in turn with every run. */
  readonly check: (source: string, tables: SqlCheckTables, signal: AbortSignal) => Promise<SqlCheckAnswer>;
  /** Starts loading the engine ahead of the first query, so its download overlaps earlier cells' work. */
  readonly warm: () => void;
  readonly dispose: () => void;
};

type Opened = SqlDatabase & {readonly connection: AsyncDuckDBConnection};

type SqlTableBinding = {
  readonly name: string;
  readonly value: unknown;
  readonly schema: string | undefined;
  readonly qualified: string;
};

type SqlTableBindings = {
  readonly tables: ReadonlyMap<string, SqlTableBinding>;
  readonly rootSchema: string | undefined;
};

type SqlGeneration = {opening: Promise<Opened> | undefined; failure: Error | undefined};

type QueryResources = {
  isAttached: boolean;
  searchPath: string | undefined;
  readonly bound: Set<string>;
  readonly files: Set<string>;
  readonly statements: Set<AsyncPreparedStatement>;
};

type QueryFailure = {hasError: boolean; error: unknown; cleanupError: Error | undefined};

/*
 * Constants.
 */

const SEMICOLON_BYTE = 59;
const OPERATOR_TOKEN: TokenType.OPERATOR = 3;
const COMMENT_TOKEN: TokenType.COMMENT = 5;
const MAX_PICK_SCRIPT_SIZE = 16 * 1024 * 1024;
const DEFAULT_SQL_SCHEMA = 'main';
const SQL_IDENTIFIER_ASCII_CASE_PATTERN = /[A-Z]/g;
// Colons distinguish root data from every valid cell name without changing authored SQL paths.
const PRIVATE_ROOT_SCHEMA = 'typerion:rows';
const NON_SELECT_SERIALIZATION = {
  type: 'not implemented',
  message: 'Only SELECT statements can be serialized to json!'
};

/** How DuckDB 1.32.0 says a table function found no file, which names the path or pattern it read. */
const MISSING_FILES = /^No files found that match the pattern "(.+)"$/;

/** The one wildcard DuckDB-wasm reads in a registered file's name: any run of characters, `/` included. */
const GLOB_WILDCARD = '*';

/** A path is registered under each spelling a query used, with or without `./`. */
const SPELLINGS_PER_PATH = 2;

/** A notebook with no files still looks once, so a `data/` path it names fails as an unlisted file. */
const MIN_REGISTER_ROUNDS = 1;

/** How DuckDB says it ran out of memory, before and after its error type is cut from the front. */
const OUT_OF_MEMORY_PATTERN = /Out of Memory Error|failed to allocate data of size|malloc of size \d+ failed/;

/**
 * DuckDB set its own limit at 3 GB in a desktop browser, measured on 2026-11-03. Its own words list
 * settings a notebook can't change, so the sentence replaces them.
 */
const OUT_OF_MEMORY_SENTENCE = computeOutOfMemorySentence(
  'SQL',
  3,
  'Narrow the query, such as with a where or a limit.'
);

/*
 * Schemas.
 */

/** DuckDB-wasm's error for a statement it couldn't bind, as JSON in the error's message. */
const ioErrorSchema = v.looseObject({exception_type: v.literal('IO'), exception_message: v.string()});

const syntaxResultSchema = v.variant('error', [
  v.looseObject({error: v.literal(false)}),
  v.looseObject({error: v.literal(true), error_type: v.string(), error_message: v.string()})
]);

const searchPathSchema = v.object({
  path: v.string(),
  database_name: v.string(),
  schema_name: v.string()
});

/** @sideEffect Owns the lazy SQL engine and its temporary catalog. */
export function createSqlRunner(): SqlRunner {
  const lifetime = new AbortController();
  const state: {generation: SqlGeneration; tail: Promise<unknown>; isDisposed: boolean} = {
    generation: {opening: undefined, failure: undefined},
    tail: Promise.resolve(),
    isDisposed: false
  };
  const read = (generation: SqlGeneration): Promise<Opened> => {
    if (generation.failure !== undefined) {
      return Promise.reject(generation.failure);
    }
    generation.opening ??= open(generation).catch((error: unknown) => {
      throw failGeneration(generation, error);
    });
    return generation.opening;
  };
  const open = async (generation: SqlGeneration): Promise<Opened> => {
    const opened = await loadSqlDatabase(lifetime.signal);
    void opened.failed.catch((error: unknown) => {
      failGeneration(generation, error);
    });
    if (state.isDisposed) {
      opened.dispose();
      throw new Error('This SQL runtime was disposed.');
    }
    try {
      const connection = await Promise.race([opened.database.connect(), opened.failed]);
      return {...opened, connection};
    } catch (error) {
      opened.dispose();
      throw error;
    }
  };
  /**
   * Queues `work` after everything asked before it, on the engine as it stands then, which it opens on
   * first use. A failed engine is replaced for work asked after the failure.
   * @sideEffect Extends the queue, and may load the engine.
   */
  const enqueue = <Value>(
    signal: AbortSignal,
    work: (opened: Opened, generation: SqlGeneration) => Promise<Value>
  ): Promise<Value> => {
    if (state.generation.failure !== undefined) {
      state.generation = {opening: undefined, failure: undefined};
    }
    // An invocation owns this generation even when another query has not finished starting it.
    const generation = state.generation;
    const operation = state.tail.then(async () => {
      signal.throwIfAborted();
      if (state.isDisposed) {
        throw new Error('This SQL runtime was disposed.');
      }
      const opened = await read(generation);
      signal.throwIfAborted();
      return work(opened, generation);
    });
    state.tail = operation.catch(() => undefined);
    return untilAborted(operation, [signal, lifetime.signal]);
  };
  return {
    run: (source, tables, parameters, signal, files) => {
      const capability = findSqlCapabilityProblem(source);
      if (capability !== undefined) {
        return Promise.reject(createSqlFailure(capability.message));
      }
      const values = readValues(parameters);
      const inputs = readValues(tables);
      return enqueue(signal, (opened, generation) => {
        const failure: QueryFailure = {hasError: false, error: undefined, cleanupError: undefined};
        return Promise.race([
          runQuery(opened, source, inputs, values, signal, failure, files, error => {
            failGeneration(generation, error);
            opened.dispose();
          }),
          opened.failed.catch((error: unknown) => {
            const stopped = failGeneration(generation, error);
            if (failure.cleanupError !== undefined) {
              throw failure.cleanupError;
            }
            if (failure.hasError) {
              throw new Error(
                `${cleanSqlError(failure.error)}\nSQL stopped during cleanup: ${cleanSqlError(stopped)}`
              );
            }
            throw stopped;
          })
        ]);
      }).catch((error: unknown) => {
        throw createSqlFailure(describeSqlError(source, error));
      });
    },
    check: (source, tables, signal) =>
      enqueue(signal, async (opened, generation) => {
        try {
          return await checkSqlQuery(opened.connection, source, tables, signal);
        } catch (error) {
          if (!(error instanceof SqlCheckCleanupError)) {
            return {outcome: 'unchecked'};
          }
          // A check that couldn't clean up retires the engine, so the next run starts from nothing.
          failGeneration(generation, error);
          opened.dispose();
          throw error;
        }
      }),
    warm: () => {
      // A failed engine is replaced by the next query, which reports its own failure.
      if (state.isDisposed || state.generation.failure !== undefined) {
        return;
      }
      void read(state.generation).catch(() => undefined);
    },
    dispose: () => {
      state.isDisposed = true;
      lifetime.abort(new Error('This SQL runtime was disposed.'));
      void state.generation.opening?.then(
        opened => opened.dispose(),
        () => undefined
      );
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect Creates and drops the catalog and registered files belonging only to this query. */
async function runQuery(
  opened: Opened,
  source: string,
  tables: Readonly<Record<string, unknown>>,
  parameters: Readonly<Record<string, unknown>>,
  signal: AbortSignal,
  failure: QueryFailure,
  files: DataFileReader | undefined,
  retire: (error: Error) => void
): Promise<readonly TableRow[]> {
  const {connection} = opened;
  const bindings = readTableBindings(tables);
  const rewritten = rewriteSqlParameters(source, parameters).replace(/;\s*$/, '');
  checkTableMentions(source, bindings);
  const resources: QueryResources = {
    isAttached: false,
    searchPath: undefined,
    bound: new Set(),
    files: new Set(),
    statements: new Set()
  };
  const cancel = (): void => {
    void connection.cancelSent().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, {once: true});
  let result: readonly TableRow[] | undefined;
  try {
    signal.throwIfAborted();
    await checkPickStatements(opened, source, tables, parameters, signal);
    await connection.query(`attach ':memory:' as ${quoteSql(SQL_CELL_CATALOG)}`);
    resources.isAttached = true;
    await bindInputTables(opened, bindings, resources, signal);
    await bindParameters(connection, parameters, resources, signal);
    await runSourceStatements(opened, source, rewritten, parameters, signal, {files, resources});
    const plans = await describeResult(connection, signal);
    result = await readResult(connection, plans, signal);
  } catch (error) {
    failure.hasError = true;
    failure.error = error;
  }
  signal.removeEventListener('abort', cancel);
  const errors = await cleanQueryResources(opened, resources);
  if (errors.length > 0) {
    await retireAfterCleanupFailure(opened, errors, failure, retire);
  }
  if (result === undefined) {
    throw failure.error;
  }
  return result;
}

function checkTableMentions(source: string, bindings: SqlTableBindings): void {
  for (const mention of listSqlTableMentions(source)) {
    const name = readCellTableMention(mention);
    if (name !== undefined && !bindings.tables.has(foldSqlName(name))) {
      throw new Error(`SQL table \`${name}\` has no data. Run its source cell first.`);
    }
  }
}

function readCellTableMention(mention: SqlTableMention): string | undefined {
  const catalog = mention.parts[0];
  if (catalog === undefined || mention.parts.length < 2) {
    return undefined;
  }
  if (foldSqlName(catalog.text) !== SQL_CELL_CATALOG) {
    return undefined;
  }
  return mention.parts.map(part => part.text).join('.');
}

/** @sideEffect Binds input tables under their native cell catalog paths. */
async function bindInputTables(
  opened: Opened,
  bindings: SqlTableBindings,
  resources: QueryResources,
  signal: AbortSignal
): Promise<void> {
  if (bindings.rootSchema !== undefined) {
    await configureTableSearchPath(opened.connection, resources, bindings.rootSchema);
  }
  for (const table of bindings.tables.values()) {
    signal.throwIfAborted();
    await bindInputTable(opened, table, resources);
  }
}

/** @sideEffect Validates an input and creates its owning schema before materialization. */
async function bindInputTable(
  opened: Opened,
  table: SqlTableBinding,
  resources: QueryResources
): Promise<void> {
  const rows = checkRows(table.name, table.value);
  const columns = readInputColumns(rows, table.name);
  if (columns.length === 0 || columns.length > MAX_TABLE_COLUMNS) {
    throw new Error(`SQL tables need between 1 and ${MAX_TABLE_COLUMNS} columns.`);
  }
  if (table.schema !== undefined) {
    await opened.connection.query(`create schema if not exists ${table.schema}`);
  }
  await materializeInputTable(opened, table, rows, columns, resources);
}

/** @sideEffect Creates a typed table, retaining registered input files until their drop succeeds. */
async function materializeInputTable(
  opened: Opened,
  table: SqlTableBinding,
  rows: readonly TableRow[],
  columns: readonly InputColumn[],
  resources: QueryResources
): Promise<void> {
  const {connection, database} = opened;
  if (rows.length === 0) {
    await connection.query(
      `create table ${table.qualified} (${columns.map(column => `${quoteSql(column.name)} ${column.type}`).join(', ')})`
    );
    return;
  }
  const file = `typerion-sql-input-${table.name}.json`;
  resources.files.add(file);
  await database.registerFileText(file, JSON.stringify(toInputRows(rows, columns)));
  const typed = columns
    .map(
      column =>
        `${quoteSqlText(column.name)}: ${quoteSqlText(column.type === 'BLOB' ? 'VARCHAR' : column.type)}`
    )
    .join(', ');
  const selected = columns
    .map(column => {
      const name = quoteSql(column.name);
      return column.type === 'BLOB' ? `from_hex(${name}) as ${name}` : name;
    })
    .join(', ');
  await connection.query(
    `create table ${table.qualified} as select ${selected} from read_json(${quoteSqlText(file)}, format='array', columns={${typed}})`
  );
  await database.dropFile(file);
  resources.files.delete(file);
}

/** @sideEffect Tracks prepared statements and bound variables until their cleanup succeeds. */
async function bindParameters(
  connection: AsyncDuckDBConnection,
  parameters: Readonly<Record<string, unknown>>,
  resources: QueryResources,
  signal: AbortSignal
): Promise<void> {
  for (const [name, value] of Object.entries(parameters)) {
    signal.throwIfAborted();
    const comparison = computeCategoryComparisonBinding(value);
    const bindings = [
      [name, computeBinding(name, value)] as const,
      ...(comparison === undefined ? [] : [[categoryComparisonName(name, parameters), comparison] as const])
    ];
    for (const [variable, binding] of bindings) {
      const statement = await connection.prepare(
        `set variable ${quoteSql(variable)} = ${binding.expression}`
      );
      resources.statements.add(statement);
      await statement.query(...binding.values);
      resources.bound.add(variable);
      await statement.close();
      resources.statements.delete(statement);
    }
  }
}

/** @sideEffect Reads and bounds the result schema before opening its data stream. */
async function describeResult(
  connection: AsyncDuckDBConnection,
  signal: AbortSignal
): Promise<readonly ColumnPlan[]> {
  const described: TableRow[] = [];
  await sendStatement(connection, 'describe __typerion_result', signal, row => {
    described.push(row);
  });
  const plans = described.map(column =>
    planSqlColumn(String(column.column_name), String(column.column_type))
  );
  if (plans.length > MAX_TABLE_COLUMNS) {
    throw new Error(`A SQL result shows at most ${MAX_TABLE_COLUMNS} columns.`);
  }
  return plans;
}

/** @sideEffect Drains the result stream and preserves column metadata on converted rows. */
async function readResult(
  connection: AsyncDuckDBConnection,
  plans: readonly ColumnPlan[],
  signal: AbortSignal
): Promise<readonly TableRow[]> {
  signal.throwIfAborted();
  const stream = await connection.send(
    `select ${plans.map(plan => plan.select).join(', ')} from __typerion_result`
  );
  const rows: TableRow[] = [];
  for await (const batch of stream) {
    signal.throwIfAborted();
    for (const row of batch) {
      rows.push(convertSqlRow(row.toJSON(), plans));
    }
  }
  const columnTypes: readonly ResultColumn[] = plans.map(plan => ({
    name: plan.name,
    type: plan.type,
    hasBlank: rows.some(row => row[plan.name] === null)
  }));
  return attachTableColumns(rows, columnTypes);
}

/** @sideEffect Retires an unclean connection before reporting the query and cleanup failures. */
async function retireAfterCleanupFailure(
  opened: Opened,
  errors: readonly string[],
  failure: QueryFailure,
  retire: (error: Error) => void
): Promise<never> {
  let cleanupMessage = errors.join('\n');
  try {
    await Promise.race([opened.connection.close(), opened.failed]);
  } catch (error) {
    cleanupMessage += `\nClosing the SQL connection failed: ${cleanSqlError(error)}`;
  }
  const cleanupError = new Error(`SQL cleanup failed:\n${cleanupMessage}`);
  const message = failure.hasError
    ? `${cleanSqlError(failure.error)}\n${cleanupError.message}`
    : cleanupError.message;
  const reported = new Error(message);
  failure.cleanupError = reported;
  retire(reported);
  throw reported;
}

/** @sideEffect Checks pick-dependent scripts before binding or executing authored SQL. */
async function checkPickStatements(
  opened: Opened,
  source: string,
  tables: Readonly<Record<string, unknown>>,
  parameters: Readonly<Record<string, unknown>>,
  signal: AbortSignal
): Promise<void> {
  const hasTablePick = Object.values(tables).some(value => readTransportPick(value) !== undefined);
  const hasParameterPick = Object.values(parameters).some(value => readTransportPick(value) !== undefined);
  if (!hasTablePick && !hasParameterPick) {
    return;
  }
  await readSelectSyntax(opened.connection, rewriteSqlParameters(source, parameters), signal);
}

/**
 * Validates the script with DuckDB before executing any authored statement, and registers the
 * notebook's files it reads.
 * @sideEffect Registers files in `resources`, and runs the statements.
 */
async function runSourceStatements(
  opened: Opened,
  source: string,
  rewritten: string,
  parameters: Readonly<Record<string, unknown>>,
  signal: AbortSignal,
  reads: {readonly files: DataFileReader | undefined; readonly resources: QueryResources}
): Promise<void> {
  await validateSourceScript(opened.connection, rewritten, signal);
  signal.throwIfAborted();
  const tokens = await opened.database.tokenize(source);
  const statements = splitStatements(source, tokens);
  if (reads.files !== undefined) {
    for (const statement of statements) {
      await registerDataFiles(
        opened,
        rewriteSqlParameters(statement, parameters),
        reads.files,
        reads.resources,
        signal
      );
    }
  }
  const prepared = await prepareSourceStatements(opened.connection, statements, parameters, source, signal);
  for (const statement of prepared) {
    await sendStatement(opened.connection, statement, signal);
  }
}

/**
 * Registers each of the notebook's files the statement reads, which DuckDB names as it binds it: a path
 * it reads in place of a table, a path a table function such as `read_csv` found no file at, or a
 * pattern such as `data/*.csv`. Each round registers a file not yet registered or ends, so the lock's
 * size bounds it. A name DuckDB can't bind for another reason is left for the run to report.
 * @sideEffect Registers file buffers, and adds them to `resources`.
 */
async function registerDataFiles(
  opened: Opened,
  statement: string,
  files: DataFileReader,
  resources: QueryResources,
  signal: AbortSignal
): Promise<void> {
  const rounds = Math.max(MIN_REGISTER_ROUNDS, files.listPaths().length * SPELLINGS_PER_PATH);
  for (let round = 0; round < rounds; round += 1) {
    const names = await listStatementFiles(opened.connection, statement);
    const fresh = names
      .flatMap(name => planDataFiles(name, files))
      .filter(file => !resources.files.has(file.name));
    if (fresh.length === 0) {
      return;
    }
    for (const file of fresh) {
      signal.throwIfAborted();
      const bytes = await files.read(file.name);
      if (!resources.files.has(file.name)) {
        // DuckDB-wasm transfers the buffer to its Worker, so it gets a copy of the shared bytes.
        await opened.database.registerFileBuffer(file.name, bytes.slice());
        resources.files.add(file.name);
      }
    }
  }
}

async function listStatementFiles(
  connection: AsyncDuckDBConnection,
  statement: string
): Promise<readonly string[]> {
  try {
    return await connection.getTableNames(statement);
  } catch (error) {
    const pattern = readMissingFilePattern(error);
    return pattern === undefined ? [] : [pattern];
  }
}

function readMissingFilePattern(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const parsed = v.safeParse(ioErrorSchema, parseJson(error.message));
  return parsed.success ? MISSING_FILES.exec(parsed.output.exception_message)?.[1] : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The files `name` reads, each under the name DuckDB looks it up by. A pattern reads every listed path
 * it matches as DuckDB-wasm matches a registered file's name, where `*` is the only wildcard.
 */
function planDataFiles(name: string, files: DataFileReader): readonly {readonly name: string}[] {
  const pattern = normalizeDataPath(name);
  if (!pattern.includes(GLOB_WILDCARD)) {
    return checkIsDataPath(name) ? [{name}] : [];
  }
  const spelling = name.slice(0, name.length - pattern.length);
  const matcher = new RegExp(`^${pattern.split(GLOB_WILDCARD).map(escapeRegExp).join('.*')}$`);
  return files
    .listPaths()
    .filter(path => matcher.test(path))
    .map(path => ({name: `${spelling}${path}`}));
}

async function validateSourceScript(
  connection: AsyncDuckDBConnection,
  rewritten: string,
  signal: AbortSignal
): Promise<void> {
  const validation: TableRow[] = [];
  await sendStatement(
    connection,
    `select system.main.json_serialize_sql(${quoteSqlText(`create or replace temp view __typerion_result as ${rewritten}`)}) as syntax`,
    signal,
    row => {
      validation.push(row);
    }
  );
  const syntax = validation[0]?.syntax;
  if (typeof syntax !== 'string' || syntax.length > MAX_ERROR_LENGTH) {
    throw new Error("SQL's parser returned a result the runtime can't read.");
  }
  const parsed = v.safeParse(syntaxResultSchema, JSON.parse(syntax));
  if (!parsed.success) {
    throw new Error("SQL's parser returned a result the runtime can't read.");
  }
  // DuckDB parses the whole script before refusing the wrapper's CREATE VIEW syntax tree.
  if (
    parsed.output.error &&
    !(
      parsed.output.error_type === NON_SELECT_SERIALIZATION.type &&
      parsed.output.error_message === NON_SELECT_SERIALIZATION.message
    )
  ) {
    throw new Error(parsed.output.error_message);
  }
}

async function prepareSourceStatements(
  connection: AsyncDuckDBConnection,
  statements: readonly string[],
  parameters: Readonly<Record<string, unknown>>,
  source: string,
  signal: AbortSignal
): Promise<readonly string[]> {
  const predicates = computePickPredicates(source, parameters);
  const hasPickPredicates = predicates.bounds.size > 0 || predicates.categories.size > 0;
  const size = {value: 0};
  const prepared: string[] = [];
  for (const [index, statement] of statements.entries()) {
    const statementPredicates = computePickPredicates(statement, parameters);
    const sql = await rewritePickPredicates(
      connection,
      rewriteSqlParameters(statement, parameters),
      statementPredicates,
      signal
    );
    size.value += sql.length;
    if (hasPickPredicates && size.value > MAX_PICK_SCRIPT_SIZE) {
      throw new Error('This query is too large to filter with chart picks. Shorten it.');
    }
    prepared.push(index === 0 ? await prepareResultStatement(connection, sql, signal) : sql);
  }
  return prepared;
}

/** @sideEffect Binds the query before DuckDB disambiguates its view's column names. */
async function prepareResultStatement(
  connection: AsyncDuckDBConnection,
  source: string,
  signal: AbortSignal
): Promise<string> {
  const names: string[] = [];
  await sendStatement(connection, `describe ${source}`, signal, row => {
    names.push(
      String(row.column_name).replace(SQL_IDENTIFIER_ASCII_CASE_PATTERN, character => character.toLowerCase())
    );
  });
  checkTableColumnNames(names);
  return `create or replace temp view __typerion_result as ${source}`;
}

/** @sideEffect Drains a statement's stream before releasing its place in the query queue. */
async function sendStatement(
  connection: AsyncDuckDBConnection,
  source: string,
  signal: AbortSignal,
  readRow?: (row: TableRow) => void
): Promise<void> {
  signal.throwIfAborted();
  const stream = await connection.send(source);
  signal.throwIfAborted();
  for await (const batch of stream) {
    signal.throwIfAborted();
    if (readRow !== undefined) {
      for (const row of batch) {
        readRow(row.toJSON());
      }
    }
  }
  signal.throwIfAborted();
}

function splitStatements(source: string, tokens: ScriptTokens): readonly string[] {
  // DuckDB offsets address UTF-8 bytes, not JavaScript's UTF-16 code units.
  const bytes = new TextEncoder().encode(source);
  const decoder = new TextDecoder();
  const statements: string[] = [];
  const state = {start: 0, hasTokens: false};
  for (const [index, offset] of tokens.offsets.entries()) {
    if (tokens.types[index] === COMMENT_TOKEN) {
      continue;
    }
    if (tokens.types[index] === OPERATOR_TOKEN && bytes[offset] === SEMICOLON_BYTE) {
      if (state.hasTokens) {
        statements.push(decoder.decode(bytes.subarray(state.start, offset)));
      }
      state.start = offset + 1;
      state.hasTokens = false;
    } else {
      state.hasTokens = true;
    }
  }
  if (state.hasTokens) {
    statements.push(decoder.decode(bytes.subarray(state.start)));
  }
  return statements;
}

/** @sideEffect Releases query resources while retaining every cleanup failure. */
async function cleanQueryResources(opened: Opened, resources: QueryResources): Promise<string[]> {
  const errors: string[] = [];
  const attempt = async (description: string, clean: () => Promise<unknown>): Promise<void> => {
    try {
      await Promise.race([clean(), opened.failed]);
    } catch (error) {
      errors.push(`${description}: ${cleanSqlError(error)}`);
    }
  };
  for (const statement of resources.statements) {
    await attempt('Closing a SQL statement failed', () => statement.close());
  }
  if (resources.isAttached) {
    await attempt('Dropping the SQL result failed', () =>
      opened.connection.query('drop view if exists __typerion_result')
    );
  }
  for (const name of resources.bound) {
    await attempt(`Resetting SQL parameter ${name} failed`, () =>
      opened.connection.query(`reset variable ${quoteSql(name)}`)
    );
  }
  for (const file of resources.files) {
    await attempt(`Dropping SQL input ${file} failed`, () => opened.database.dropFile(file));
  }
  if (resources.searchPath !== undefined) {
    const searchPath = resources.searchPath;
    await attempt('Restoring the SQL search path failed', async () => {
      // Reset the temporary explicit catalog so DuckDB preserves unqualified saved paths.
      await opened.connection.query('reset search_path');
      await opened.connection.query(`set search_path = ${quoteSqlText(searchPath)}`);
    });
  }
  if (resources.isAttached) {
    await attempt('Detaching SQL input tables failed', () =>
      opened.connection.query(`detach ${quoteSql(SQL_CELL_CATALOG)}`)
    );
  }
  return errors;
}

/** @sideEffect Marks this generation failed without reassigning its queued work. */
function failGeneration(generation: SqlGeneration, error: unknown): Error {
  generation.failure ??= error instanceof Error ? error : new Error(String(error));
  generation.opening = undefined;
  return generation.failure;
}

/** @sideEffect Tracks reactive reads before the query enters its asynchronous queue. */
function readValues(values: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [name, checkIsSignal(value) ? value.get() : value])
  );
}

function checkRows(name: string, value: unknown): readonly TableRow[] {
  const pick = readTransportPick(value);
  if (pick?.kind === 'points') {
    value = pick.rows;
  }
  if (
    !Array.isArray(value) ||
    !value.every(
      row => typeof row === 'object' && row !== null && !Array.isArray(row) && !(row instanceof Date)
    )
  ) {
    throw new TypeError(
      `\`${name}\` isn't a SQL table. Use an array of rows, each an object of column names to values.`
    );
  }
  return value;
}

function readTableBindings(tables: Readonly<Record<string, unknown>>): SqlTableBindings {
  const entries = Object.entries(tables).map(([name, value]) => ({
    name,
    value,
    canonical: foldSqlName(name)
  }));
  const names = new Set(entries.map(entry => entry.canonical));
  const rootSchema = entries.some(entry => {
    const parts = entry.canonical.split('.');
    return parts.length === 2 && names.has(`${SQL_CELL_CATALOG}.${DEFAULT_SQL_SCHEMA}.${parts[1]}`);
  })
    ? PRIVATE_ROOT_SCHEMA
    : undefined;
  const bindings = new Map<string, SqlTableBinding>();
  for (const {name, value, canonical} of entries) {
    if (!bindings.has(canonical)) {
      bindings.set(canonical, {name, value, ...readTableName(name, rootSchema ?? DEFAULT_SQL_SCHEMA)});
    }
  }
  return {tables: bindings, rootSchema};
}

/** @sideEffect Adds root-table resolution while preserving the current database and schema. */
async function configureTableSearchPath(
  connection: AsyncDuckDBConnection,
  resources: QueryResources,
  rootSchema: string
): Promise<void> {
  const schema = `${quoteSql(SQL_CELL_CATALOG)}.${quoteSql(rootSchema)}`;
  await connection.query(`create schema ${schema}`);
  const configuration = await connection.query(
    "select current_setting('search_path') as path, current_database() as database_name, current_schema() as schema_name"
  );
  const previous = v.parse(searchPathSchema, configuration.get(0)?.toJSON());
  const defaultPath = `${quoteSql(previous.database_name)}.${quoteSql(previous.schema_name)}`;
  const searchPath = previous.path ? `${defaultPath},${schema},${previous.path}` : `${defaultPath},${schema}`;
  resources.searchPath = previous.path;
  await connection.query(`set search_path = ${quoteSqlText(searchPath)}`);
}

function foldSqlName(name: string): string {
  return name.replace(/[A-Z]/g, character => character.toLowerCase());
}

function readTableName(
  name: string,
  rootSchema: string
): {readonly schema: string | undefined; readonly qualified: string} {
  const parts = name.split('.');
  if (foldSqlName(parts[0] ?? '') !== SQL_CELL_CATALOG || (parts.length !== 2 && parts.length !== 3)) {
    throw new Error(`\`${name}\` isn't a cell table name. Use cell.name or cell.name.export.`);
  }
  const [catalog = '', first = '', second] = parts;
  if (second === undefined) {
    const schema = `${quoteSql(catalog)}.${quoteSql(rootSchema)}`;
    return {
      schema: rootSchema === DEFAULT_SQL_SCHEMA ? undefined : schema,
      qualified: `${schema}.${quoteSql(first)}`
    };
  }
  const schema = `${quoteSql(catalog)}.${quoteSql(first)}`;
  return {schema, qualified: `${schema}.${quoteSql(second)}`};
}

function untilAborted<Value>(operation: Promise<Value>, signals: readonly AbortSignal[]): Promise<Value> {
  const aborted = signals.find(signal => signal.aborted);
  if (aborted !== undefined) {
    return Promise.reject(aborted.reason);
  }
  return new Promise((resolve, reject) => {
    const listeners = signals.map(signal => {
      const abort = (): void => reject(signal.reason);
      signal.addEventListener('abort', abort, {once: true});
      return () => signal.removeEventListener('abort', abort);
    });
    void operation.then(resolve, reject).finally(() => {
      for (const remove of listeners) {
        remove();
      }
    });
  });
}

/** SQL owns the location. The asynchronous caller's JavaScript frame points into generated code. */
function createSqlFailure(message: string): Error {
  const failure = new Error(message);
  Object.defineProperty(failure, 'stack', {
    value: `${failure.name}: ${failure.message}`,
    writable: true,
    configurable: true
  });
  return failure;
}

function describeSqlError(source: string, error: unknown): string {
  const cleaned = cleanSqlError(error);
  if (OUT_OF_MEMORY_PATTERN.test(cleaned)) {
    return OUT_OF_MEMORY_SENTENCE;
  }
  return describeSqlCapabilityError(source, cleaned) ?? cleaned;
}

function cleanSqlError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lines = message.split('\n');
  return lines
    .filter((line, index) => !/^LINE \d+:/.test(line) && !/^LINE \d+:/.test(lines[index - 1] ?? ''))
    .join('\n')
    .replace(/^(?:(?:[A-Z][A-Za-z ]* )?Error: )+/, '')
    .trim()
    .slice(0, MAX_ERROR_LENGTH);
}
