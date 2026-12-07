import type {ResultColumn, ResultColumnType} from '@typerionlabs/format';
import {
  blankSqlStringsAndComments,
  computeSqlTableName,
  findSqlCapabilityProblem,
  listSqlParameterMentions,
  listSqlTableMentions,
  SQL_CELL_CATALOG
} from '@typerionlabs/format/cells';
import type {SqlParameterMention} from '@typerionlabs/format/cells';
import {isDataCell, isQueryCell} from '@typerionlabs/format/languages';
import {CALENDAR_DATE_TYPE, CLOCK_TIME_TYPE} from '@typerionlabs/format/temporal';

import {describeUnsharedName} from '#/shareHints.ts';
import type {SourceProblem} from '#/types/compile.ts';
import type {CellEdit, CellSpan} from '#/types/language.ts';

/*
 * Types.
 */

export type SqlSourceCell = {
  readonly name: string;
  readonly language: 'ts' | 'py' | 'r' | 'lua' | 'sql' | 'data';
  readonly exports: readonly string[];
};

type Span = {readonly from: number; readonly to: number};

type CellReference = ReturnType<typeof listSqlTableReferences>[number];

/*
 * Constants.
 */

const TABLE_EXPORT = 'rows';

/** The import a SQL cell's module writes for each table and parameter, which `readSqlImport` reads back. */
const SQL_IMPORT_LINE = /^import \{([^\s}]+) as (\$[tv]\d+)\} from 'cell:([^']+)';$/;

const SQL_IMPORT_PREFIX = 'import {';

/** The line a query's module checks a table's type with, as a list of rows, by its local. */
const TABLE_CHECK_LINE = /^type (\$t\d+)_table = /;

/**
 * The types a query's module checks its tables with, kept in the module so no author sees them. A table
 * must be a list of rows. `$TableOf` keeps a value the checker can tell is none, a scalar, a list of
 * scalars, or a signal of either, for `$Table` to refuse. A type it can't tell stays a table until the
 * query runs.
 */
const TABLE_CHECK_TYPES = [
  'type $Rows = readonly object[];',
  'type $Scalar = string | number | bigint | boolean | symbol | Date | null | undefined | ((...args: never) => unknown);',
  'type $NotTable = $Scalar | readonly $Scalar[] | {readonly get: () => $Scalar | readonly $Scalar[]};',
  'type $Known<T> = [T] extends [$NotTable] ? T : $Rows;',
  'type $TableOf<T> = unknown extends T ? $Rows : $Known<T>;',
  'type $Table<T extends $Rows> = T;',
  ''
].join('\n');

/** The local a query's module imports each table (`$t0`) or value (`$v0`) as. */
const SQL_LOCAL_PATTERN = /^\$[tv]\d+$/;

const ROW_TYPE = 'Row';

const TS_TYPE_BY_COLUMN_TYPE: Readonly<Record<ResultColumnType, string>> = {
  number: 'number',
  text: 'string',
  boolean: 'boolean',
  date: CALENDAR_DATE_TYPE,
  datetime: 'Date',
  time: CLOCK_TIME_TYPE,
  bytes: 'Uint8Array',
  other: 'unknown'
};

const UNKNOWN_ROW_TYPE = 'Readonly<Record<string, unknown>>';

const IDENTIFIER_PATTERN = /^[A-Za-z_$][\w$]*$/;

const LANGUAGE_NAMES: Readonly<Record<SqlSourceCell['language'], string>> = {
  data: 'Data cell',
  sql: 'SQL cell',
  ts: 'TypeScript cell',
  py: 'Python cell',
  r: 'R cell',
  lua: 'Lua cell'
};

const MAX_SUGGESTION_DISTANCE = 2;

/** Names longer than this get no suggestion, since comparing two names takes the product of their lengths. */
const MAX_SUGGESTED_LENGTH = 64;

const TABLE_PROBLEM_CODE = 'sql-table';

export function compileSqlCell(
  source: string,
  columns: readonly ResultColumn[] | undefined,
  cellNamesAbove: readonly string[]
): {
  readonly typescript: string;
  /** A problem here is with a table or value the query names, which the query's own checks word. */
  readonly importSpan: {readonly from: number; readonly to: number};
} {
  const rowType = `/** One row of the query's result. */\nexport type ${ROW_TYPE} = ${computeRowType(columns)};\n`;
  if (blankSqlStringsAndComments(source).trim() === '') {
    const rows = `/** The query's result, empty until it has a query. */\nexport const ${TABLE_EXPORT}: readonly ${ROW_TYPE}[] = [];\n`;
    const metadata =
      columns === undefined
        ? ''
        : `Object.defineProperty(${TABLE_EXPORT}, 'columnTypes', {value: ${JSON.stringify(columns)}});\n`;
    return {typescript: `${rowType}${rows}${metadata}`, importSpan: {from: 0, to: 0}};
  }
  const tables = dedupeByName(listSqlTableReferences(source, cellNamesAbove));
  const parameters = dedupeByName(listSqlParameterReferences(source, cellNamesAbove));
  const header = "import {query} from 'typerion:sql';\nimport {table} from 'typerion:view';\n";
  const tableLocals = tables.map((reference, index) => ({reference, local: `$t${index}`}));
  const parameterLocals = parameters.map((reference, index) => ({reference, local: `$v${index}`}));
  const importLines = [...tableLocals, ...parameterLocals]
    .map(
      ({reference, local}) =>
        `import {${reference.exportName} as ${local}} from 'cell:${reference.cellName}';\n`
    )
    .join('');
  const tableChecks = tableLocals
    .map(({local}) => `type ${local}_table = $Table<$TableOf<typeof ${local}>>;\n`)
    .join('');
  const checkTypes = tableChecks === '' ? '' : TABLE_CHECK_TYPES;
  const reads = `${importLines}${checkTypes}${tableChecks}`;
  const tableArguments = writeArguments(tableLocals);
  const parameterArguments = writeArguments(parameterLocals);
  const run = `/** The query's result, a row each. */\nexport const ${TABLE_EXPORT} = (await query(${JSON.stringify(source)}, {${tableArguments}}, {${parameterArguments}})) as readonly ${ROW_TYPE}[];\n`;
  return {
    typescript: `${header}${reads}${rowType}${run}table(${TABLE_EXPORT});\n`,
    importSpan: {from: header.length, to: header.length + reads.length}
  };
}

/**
 * Where a query names another cell's export, found from TypeScript's place in the import line its
 * module writes, each with `newName` there. None when the query reads the export some other way.
 */
export function computeSqlReadEdits(
  source: string,
  text: string,
  importSpan: CellSpan,
  span: CellSpan,
  newName: string
): readonly CellEdit[] | undefined {
  const lineStart = text.lastIndexOf('\n', span.from - 1) + 1;
  const lineEnd = text.indexOf('\n', span.to);
  const imported = readSqlImport(text.slice(lineStart, lineEnd));
  if (
    span.from < importSpan.from ||
    span.to > importSpan.to ||
    imported === undefined ||
    text.slice(span.from, span.to) !== imported.exportName
  ) {
    return undefined;
  }
  const queryEdits = computeSqlExportRenameEdits(source, imported.cellName, imported.exportName, newName);
  // An import with no mention of its export to edit is one the query reads another way.
  return queryEdits?.length === 0 ? undefined : queryEdits;
}

/**
 * The edits that keep a query reading a cell's renamed export, as a table (`cell.c.name`) or a parameter
 * (`$cell.c.name`): its export's part of each. A rename the query can't follow gives none: a `rows` the
 * query reads by naming the cell alone. A rename's new name is one SQL can read, since every rename's is.
 */
export function computeSqlExportRenameEdits(
  source: string,
  cellName: string,
  oldName: string,
  newName: string
): readonly CellEdit[] | undefined {
  const cellText = computeSqlTableName(cellName).toLowerCase();
  const mentions = listSqlTableMentions(source).filter(
    ({parts: [catalog, cellPart]}) =>
      catalog?.text.toLowerCase() === SQL_CELL_CATALOG && cellPart?.text.toLowerCase() === cellText
  );
  if (oldName === TABLE_EXPORT && mentions.some(({parts}) => parts[2] === undefined)) {
    return undefined;
  }
  const tables = mentions.flatMap(({parts: [, , exportPart]}): readonly CellEdit[] =>
    exportPart?.text === oldName
      ? [{from: exportPart.from, to: exportPart.from + oldName.length, insert: newName}]
      : []
  );
  const parameters = listSqlParameterMentions(source).flatMap((mention): readonly CellEdit[] =>
    mention.cellText.toLowerCase() === cellText && mention.exportName === oldName
      ? [{from: mention.to - oldName.length, to: mention.to, insert: newName}]
      : []
  );
  return [...tables, ...parameters].toSorted((left, right) => left.from - right.from);
}

/** Whether `name` is a local a query's module made, which the query itself never names. */
export function checkIsSqlLocal(name: string): boolean {
  return SQL_LOCAL_PATTERN.test(name);
}

/**
 * Where a SQL cell's module names `exportName` in the import it writes for a cell's table or value, so
 * the checker can be asked about the name as it reads it. None when the query reads no such name.
 */
export function findSqlImportOffset(
  typescript: string,
  cellName: string,
  exportName: string
): number | undefined {
  const lines = typescript.split('\n');
  const index = lines.findIndex(line => {
    const imported = readSqlImport(line);
    return imported?.cellName === cellName && imported.exportName === exportName;
  });
  if (index < 0) {
    return undefined;
  }
  const lineStart = lines.slice(0, index).reduce((total, line) => total + line.length + 1, 0);
  return lineStart + SQL_IMPORT_PREFIX.length;
}

/**
 * Where a query names another cell's value as a table that its type says is none, such as a number,
 * from the checker's places in the lines a query's module checks its tables with.
 */
export function computeSqlNonTableProblems(
  cellName: string,
  source: string,
  typescript: string,
  places: readonly number[]
): readonly SourceProblem[] {
  const lines = typescript.split('\n');
  const lineStarts = lines.reduce<readonly number[]>(
    (starts, line) => [...starts, (starts.at(-1) ?? 0) + line.length + 1],
    [0]
  );
  const locals = new Set(
    places.flatMap(place => {
      const index = lineStarts.findLastIndex(start => start <= place);
      const local = TABLE_CHECK_LINE.exec(lines[index] ?? '')?.[1];
      return local === undefined ? [] : [local];
    })
  );
  const tables = lines.flatMap(line => {
    const imported = readSqlImport(line);
    return imported !== undefined && locals.has(imported.local) ? [imported] : [];
  });
  return listSqlTableMentions(source).flatMap((mention): readonly SourceProblem[] => {
    const [catalog, cellPart, exportPart] = mention.parts;
    const isNamed = tables.some(
      table =>
        computeSqlTableName(table.cellName).toLowerCase() === cellPart?.text.toLowerCase() &&
        table.exportName === exportPart?.text
    );
    if (
      catalog?.text.toLowerCase() !== SQL_CELL_CATALOG ||
      cellPart === undefined ||
      exportPart === undefined ||
      !isNamed
    ) {
      return [];
    }
    const name = `${SQL_CELL_CATALOG}.${cellPart.text}.${exportPart.text}`;
    return [
      {
        cell: cellName,
        span: {from: exportPart.from, to: exportPart.from + exportPart.text.length},
        severity: 'error',
        code: TABLE_PROBLEM_CODE,
        message: `\`${name}\` isn’t a table. A query reads a list of rows, each with the same names.`
      }
    ];
  });
}

/** DuckDB answers for every name not under `cell` when the query runs. */
export function computeSqlTableProblems(
  cellName: string,
  source: string,
  cellsAbove: readonly SqlSourceCell[],
  cellNamesBelow: readonly string[]
): readonly SourceProblem[] {
  const above = new Map(cellsAbove.map(cell => [computeSqlTableName(cell.name).toLowerCase(), cell]));
  const below = new Set(cellNamesBelow.map(name => computeSqlTableName(name).toLowerCase()));
  const describe = (span: Span, message: string): SourceProblem => ({
    cell: cellName,
    span,
    severity: 'error',
    code: TABLE_PROBLEM_CODE,
    message
  });
  const tables = listSqlTableMentions(source).flatMap((mention): readonly SourceProblem[] => {
    const [catalog, cellPart, exportPart] = mention.parts;
    if (catalog?.text.toLowerCase() !== SQL_CELL_CATALOG) {
      return [];
    }
    if (cellPart === undefined) {
      return [describe(mention, 'Name a cell after `cell.`, as in `cell.missions`.')];
    }
    const message = describeTableMention(cellPart.text, exportPart?.text, above, below);
    if (message === undefined) {
      return [];
    }
    const part = message.at === 'export' ? exportPart : cellPart;
    const at = part ?? cellPart;
    return [describe({from: at.from, to: at.from + at.text.length}, message.text)];
  });
  const parameters = listSqlParameterMentions(source).flatMap((mention): readonly SourceProblem[] => {
    const message = describeParameter(mention, above, below);
    if (message === undefined) {
      return [];
    }
    const exportFrom = mention.to - (mention.exportName?.length ?? 0);
    const spans: Readonly<Record<typeof message.at, Span>> = {
      cell: {from: mention.cellFrom, to: mention.cellTo},
      export: {from: exportFrom, to: mention.to},
      whole: mention
    };
    return [describe(spans[message.at], message.text)];
  });
  const capability = findSqlCapabilityProblem(source);
  const capabilities =
    capability === undefined
      ? []
      : [{...describe(capability, capability.message), code: 'sql-capability' as const}];
  return [...capabilities, ...tables, ...parameters];
}

/*
 * Helpers.
 */

function describeTableMention(
  cellText: string,
  exportText: string | undefined,
  above: ReadonlyMap<string, SqlSourceCell>,
  below: ReadonlySet<string>
): {readonly at: 'cell' | 'export'; readonly text: string} | undefined {
  const cell = above.get(cellText.toLowerCase());
  if (cell === undefined) {
    return {at: 'cell', text: describeMissingCell(cellText, below, [...above.keys()])};
  }
  const name = `${SQL_CELL_CATALOG}.${cellText}`;
  const isTableCell = isDataCell(cell) || isQueryCell(cell);
  if (isTableCell) {
    return exportText === undefined
      ? undefined
      : {at: 'export', text: `\`${name}\` is the table itself, so nothing follows it.`};
  }
  if (exportText === undefined) {
    const advice = `Name one of the tables it shares after it, as in \`${name}.${TABLE_EXPORT}\`.`;
    return {at: 'cell', text: `${LANGUAGE_NAMES[cell.language]} \`${cell.name}\` isn’t a table. ${advice}`};
  }
  return describeUnshared(cell, name, exportText);
}

function describeParameter(
  mention: SqlParameterMention,
  above: ReadonlyMap<string, SqlSourceCell>,
  below: ReadonlySet<string>
): {readonly at: 'cell' | 'export' | 'whole'; readonly text: string} | undefined {
  const cell = above.get(mention.cellText.toLowerCase());
  if (cell === undefined) {
    return {at: 'cell', text: describeMissingCell(mention.cellText, below, [...above.keys()])};
  }
  const name = `$${SQL_CELL_CATALOG}.${mention.cellText}`;
  if (isDataCell(cell) || isQueryCell(cell)) {
    const read = `from ${name.slice(1)}`;
    return {
      at: 'whole',
      text: `\`${name}\` is a table, so a query reads it with \`${read}\`. A parameter is a value another cell shares.`
    };
  }
  if (mention.exportName === undefined) {
    return {at: 'cell', text: `Name a value cell \`${cell.name}\` shares after it.`};
  }
  return describeUnshared(cell, name, mention.exportName);
}

function describeUnshared(
  cell: SqlSourceCell,
  name: string,
  exportName: string
): {readonly at: 'export'; readonly text: string} | undefined {
  if (cell.exports.includes(exportName)) {
    return undefined;
  }
  const suggestion = findClosest(exportName, cell.exports);
  const hint = suggestion === undefined ? '' : ` Did you mean \`${name}.${suggestion}\`?`;
  return {at: 'export', text: `${describeUnsharedName(cell.name, exportName)}${hint}`};
}

function describeMissingCell(name: string, below: ReadonlySet<string>, above: readonly string[]): string {
  if (below.has(name.toLowerCase())) {
    return `Cell \`${name}\` is below this one. A query reads the cells above it.`;
  }
  const suggestion = findClosest(name, above);
  const hint = suggestion === undefined ? '' : ` Did you mean \`${SQL_CELL_CATALOG}.${suggestion}\`?`;
  return `No cell above this one is named \`${name}\`.${hint}`;
}

export function listSqlTableReferences(
  source: string,
  cellNamesAbove: readonly string[]
): readonly {readonly name: string; readonly cellName: string; readonly exportName: string}[] {
  const cellBySqlName = mapCellsBySqlName(cellNamesAbove);
  return listSqlTableMentions(source).flatMap((mention): readonly CellReference[] => {
    const [catalog, cellPart, exportPart] = mention.parts;
    const cellName = cellPart === undefined ? undefined : cellBySqlName.get(cellPart.text.toLowerCase());
    if (
      catalog?.text.toLowerCase() !== SQL_CELL_CATALOG ||
      cellPart === undefined ||
      cellName === undefined
    ) {
      return [];
    }
    const name = mention.parts.map(part => part.text).join('.');
    return [{name, cellName, exportName: exportPart?.text ?? TABLE_EXPORT}];
  });
}

export function listSqlParameterReferences(
  source: string,
  cellNamesAbove: readonly string[]
): ReturnType<typeof listSqlTableReferences> {
  const cellBySqlName = mapCellsBySqlName(cellNamesAbove);
  return listSqlParameterMentions(source).flatMap((mention): readonly CellReference[] => {
    const cellName = cellBySqlName.get(mention.cellText.toLowerCase());
    if (cellName === undefined || mention.exportName === undefined) {
      return [];
    }
    return [{name: mention.name, cellName, exportName: mention.exportName}];
  });
}

function mapCellsBySqlName(cellNames: readonly string[]): ReadonlyMap<string, string> {
  return new Map(cellNames.map(name => [computeSqlTableName(name).toLowerCase(), name]));
}

function writeArguments(
  locals: readonly {readonly reference: CellReference; readonly local: string}[]
): string {
  return locals.map(({reference, local}) => `${JSON.stringify(reference.name)}: ${local}`).join(', ');
}

function dedupeByName(references: readonly CellReference[]): readonly CellReference[] {
  const byName = new Map<string, CellReference>();
  for (const reference of references) {
    if (!byName.has(reference.name)) {
      byName.set(reference.name, reference);
    }
  }
  return [...byName.values()];
}

function computeRowType(columns: readonly ResultColumn[] | undefined): string {
  if (columns === undefined) {
    return UNKNOWN_ROW_TYPE;
  }
  const fields = columns.map(column => {
    const key = IDENTIFIER_PATTERN.test(column.name) ? column.name : JSON.stringify(column.name);
    const blank = column.hasBlank ? ' | null' : '';
    return `readonly ${key}: ${TS_TYPE_BY_COLUMN_TYPE[column.type]}${blank}`;
  });
  return `{${fields.join('; ')}}`;
}

function findClosest(name: string, candidates: readonly string[]): string | undefined {
  if (name.length > MAX_SUGGESTED_LENGTH) {
    return undefined;
  }
  const ranked = candidates
    .filter(
      candidate =>
        candidate.length <= MAX_SUGGESTED_LENGTH &&
        Math.abs(candidate.length - name.length) <= MAX_SUGGESTION_DISTANCE
    )
    .map(candidate => ({
      candidate,
      distance: computeEditDistance(name.toLowerCase(), candidate.toLowerCase())
    }))
    .filter(entry => entry.distance <= MAX_SUGGESTION_DISTANCE)
    .toSorted((left, right) => left.distance - right.distance);
  return ranked[0]?.candidate;
}

function computeEditDistance(first: string, second: string): number {
  const initial = Array.from({length: second.length + 1}, (_, index) => index);
  const last = first.split('').reduce((previous, character, row) => {
    const current = [row + 1];
    for (const [column, other] of second.split('').entries()) {
      const cost = character === other ? 0 : 1;
      current.push(
        Math.min((previous[column + 1] ?? 0) + 1, (current[column] ?? 0) + 1, (previous[column] ?? 0) + cost)
      );
    }
    return current;
  }, initial);
  return last[second.length] ?? 0;
}

/** The export and cell a line of a SQL cell's module imports, or none for any other line. */
function readSqlImport(
  line: string
): {readonly exportName: string; readonly cellName: string; readonly local: string} | undefined {
  const [, exportName, local, cellName] = SQL_IMPORT_LINE.exec(line) ?? [];
  return exportName === undefined || local === undefined || cellName === undefined
    ? undefined
    : {exportName, cellName, local};
}
