import type {CompletionSource} from '@codemirror/autocomplete';
import type {Highlighter} from '@lezer/highlight';
import {describeSqlFunction, SQL_FUNCTIONS} from '@typerionlabs/compiler';
import type {SqlCompletionCatalog, SqlCompletionTable} from '@typerionlabs/compiler';
import {blankSqlStringsAndComments, listSqlTableMentions} from '@typerionlabs/format/cells';

import {renderLanguageDocs} from '#/languageDocs.ts';
import type {CellLanguageService, SqlCompletionOption, SqlCompletions} from '#/types/language.ts';

/*
 * Constants.
 */

/** An appended marker stays visible only outside a string or comment. */
const CURSOR_MARKER = '\0';
const CLAUSE_PATTERN =
  /\b(select|from|join|where|on|using|group|order|having|limit|qualify|window|union|except|intersect|with|values)\b/gi;
const QUOTED_IDENTIFIER_PATTERN = /"(?:[^"]|"")*(?:"|$)/g;
const WORD_PART_PATTERN = /[A-Za-z0-9_]/;
const IDENTIFIER_START_PATTERN = /[A-Za-z_]/;
const WHITESPACE_PATTERN = /\s/;

/** A column name SQL reads as written, unless it's a reserved word. */
const BARE_IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The words DuckDB 1.4 won't read as a bare column name, its `reserved` and `type_function` keywords, so
 * a column named one must be quoted. They change only with DuckDB.
 */
const RESERVED_WORDS: ReadonlySet<string> = new Set([
  'all',
  'analyse',
  'analyze',
  'and',
  'anti',
  'any',
  'array',
  'as',
  'asc',
  'asof',
  'asymmetric',
  'at',
  'authorization',
  'binary',
  'both',
  'by',
  'case',
  'cast',
  'check',
  'collate',
  'collation',
  'column',
  'columns',
  'concurrently',
  'constraint',
  'create',
  'cross',
  'default',
  'deferrable',
  'desc',
  'describe',
  'distinct',
  'do',
  'else',
  'end',
  'except',
  'false',
  'fetch',
  'for',
  'foreign',
  'freeze',
  'from',
  'full',
  'generated',
  'glob',
  'group',
  'having',
  'ilike',
  'in',
  'initially',
  'inner',
  'intersect',
  'into',
  'is',
  'isnull',
  'join',
  'lambda',
  'lateral',
  'leading',
  'left',
  'like',
  'limit',
  'map',
  'natural',
  'not',
  'notnull',
  'null',
  'offset',
  'on',
  'only',
  'or',
  'order',
  'outer',
  'overlaps',
  'pivot',
  'pivot_longer',
  'pivot_wider',
  'placing',
  'positional',
  'primary',
  'qualify',
  'references',
  'returning',
  'right',
  'select',
  'semi',
  'show',
  'similar',
  'some',
  'struct',
  'summarize',
  'symmetric',
  'table',
  'tablesample',
  'then',
  'to',
  'trailing',
  'true',
  'try_cast',
  'union',
  'unique',
  'unpack',
  'unpivot',
  'using',
  'variadic',
  'verbose',
  'when',
  'where',
  'window',
  'with'
]);

const KEYWORDS: readonly string[] = [
  'select',
  'from',
  'where',
  'group by',
  'order by',
  'having',
  'limit',
  'offset',
  'join',
  'left join',
  'inner join',
  'cross join',
  'on',
  'using',
  'as',
  'and',
  'or',
  'not',
  'in',
  'between',
  'like',
  'ilike',
  'is null',
  'is not null',
  'distinct',
  'case',
  'when',
  'then',
  'else',
  'end',
  'with',
  'union all',
  'asc',
  'desc',
  'filter',
  'over',
  'partition by',
  'qualify',
  'true',
  'false',
  'null'
];

/** Returns SQL suggestions and UTF-16 replacement offsets for the current notebook catalog. */
export function computeSqlCompletions(
  source: string,
  offset: number,
  trigger: 'automatic' | 'explicit',
  catalog: SqlCompletionCatalog
): SqlCompletions | undefined {
  const maskedWithCursor = blankSqlStringsAndComments(source.slice(0, offset) + CURSOR_MARKER);
  if (!maskedWithCursor.endsWith(CURSOR_MARKER)) {
    return undefined;
  }
  const quoted = readQuotedCompletion(source, offset, maskedWithCursor);
  if (quoted !== undefined) {
    return answer(
      quoted.from,
      quoted.prefix,
      columnOptions(readColumnTables(source, quoted.from, catalog), 'quoted'),
      quoted.to
    );
  }
  const masked = maskedWithCursor
    .slice(0, -CURSOR_MARKER.length)
    .replace(QUOTED_IDENTIFIER_PATTERN, identifier => identifier.replace(/[^\n]/g, ' '));
  const start = readCompletionStart(masked, offset);
  const token = masked.slice(start, offset).replace(/\s/g, '');
  if (token === '' && trigger === 'automatic') {
    return undefined;
  }
  const context = masked.slice(0, start);
  const clause = [...context.matchAll(CLAUSE_PATTERN)].at(-1)?.[1]?.toLowerCase();
  const isTableStart = /\b(?:from|join)\s*$/i.test(context) || context.trimEnd().endsWith(',');
  if (token.startsWith('$')) {
    const options = catalog.values.map(value => ({
      label: `$${value.name}`,
      type: 'variable',
      detail: value.type
    }));
    return answer(start, token, options);
  }
  if ((clause === 'from' || clause === 'join') && isTableStart) {
    const options = [
      ...catalog.tables.map(table => ({label: table.name, type: 'class', detail: `${table.kind} table`})),
      ...catalog.names.map(name => ({
        label: name.name,
        type: 'text',
        detail: `${name.kind} export (kind unknown)`
      }))
    ];
    return answer(start, token, options);
  }
  const dot = token.lastIndexOf('.');
  const mentioned = readMentionedTables(source, catalog.tables);
  if (dot >= 0) {
    const qualifier = token.slice(0, dot).toLowerCase();
    const prefix = token.slice(dot + 1);
    const table =
      mentioned.get(qualifier) ?? catalog.tables.find(item => item.name.toLowerCase() === qualifier);
    if (table !== undefined) {
      return answer(offset - prefix.length, prefix, columnOptions([table], 'bare-when-read'));
    }
    const names = [...catalog.tables, ...catalog.names].filter(item =>
      item.name.toLowerCase().startsWith(`${qualifier}.`)
    );
    return answer(
      start,
      token,
      names.map(item => ({
        label: item.name,
        type: catalog.tables.includes(item as SqlCompletionTable) ? 'class' : 'text',
        detail: catalog.tables.includes(item as SqlCompletionTable)
          ? `${item.kind} table`
          : `${item.kind} export (kind unknown)`
      }))
    );
  }
  return answer(start, token, [
    ...columnOptions([...new Set(mentioned.values())], 'bare-when-read'),
    ...KEYWORDS.map(label => ({label, type: 'keyword', documentation: `SQL keyword: ${label}.`})),
    ...SQL_FUNCTIONS.map(fn => ({label: fn.name, type: 'function', documentation: describeSqlFunction(fn)}))
  ]);
}

/** @sideEffect Creates documentation elements when CodeMirror opens a completion's details. */
export function sqlCompletionSource(
  service: CellLanguageService,
  highlighter: Highlighter
): CompletionSource {
  return async context => {
    const catalog = await service.readSqlCompletionCatalog?.();
    if (catalog === undefined || context.aborted) {
      return null;
    }
    const result = computeSqlCompletions(
      context.state.doc.toString(),
      context.pos,
      context.explicit ? 'explicit' : 'automatic',
      catalog
    );
    if (result === undefined || result.options.length === 0) {
      return null;
    }
    return {
      from: result.from,
      to: result.to,
      filter: false,
      options: result.options.map(option => ({
        label: option.label,
        type: option.type,
        detail: option.detail,
        apply: option.apply,
        info:
          option.documentation === undefined
            ? undefined
            : () => renderLanguageDocs(option.documentation ?? '', highlighter, 'cm-typerion-docs')
      }))
    };
  };
}

function answer(
  from: number,
  prefix: string,
  options: readonly SqlCompletionOption[],
  to?: number
): SqlCompletions {
  const lower = prefix.toLowerCase();
  return {from, to, options: options.filter(option => option.label.toLowerCase().startsWith(lower))};
}

/**
 * A column as a suggestion. Its name goes in bare where SQL reads it as written, as an author types it,
 * and quoted where it must be, or where the author has begun a quoted name.
 */
function columnOptions(
  tables: readonly SqlCompletionTable[],
  quoting: 'quoted' | 'bare-when-read'
): readonly SqlCompletionOption[] {
  const columns = tables.flatMap(table => table.columns);
  return columns
    .filter(
      (column, index) =>
        columns.findIndex(other => other.name.toLowerCase() === column.name.toLowerCase()) === index
    )
    .map(column => ({
      label: column.name,
      type: 'property',
      detail: column.type,
      apply:
        quoting === 'bare-when-read' && checkReadsBare(column.name)
          ? column.name
          : quoteIdentifier(column.name)
    }));
}

function checkReadsBare(name: string): boolean {
  return BARE_IDENTIFIER_PATTERN.test(name) && !RESERVED_WORDS.has(name.toLowerCase());
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function readMentionedTables(
  source: string,
  tables: readonly SqlCompletionTable[]
): ReadonlyMap<string, SqlCompletionTable> {
  const found = new Map<string, SqlCompletionTable>();
  const blanked = blankSqlStringsAndComments(source).replace(QUOTED_IDENTIFIER_PATTERN, identifier =>
    identifier.replace(/[^\n]/g, ' ')
  );
  for (const mention of listSqlTableMentions(blanked)) {
    const name = mention.parts.map(part => part.text).join('.');
    const table = tables.find(item => item.name.toLowerCase() === name?.toLowerCase());
    if (table === undefined) {
      continue;
    }
    found.set(table.name.toLowerCase(), table);
    const shortName = table.name.split('.').at(-1);
    if (shortName !== undefined) {
      found.set(shortName.toLowerCase(), table);
    }
    const alias = mention.alias;
    if (alias !== undefined) {
      found.set(alias.toLowerCase(), table);
    }
  }
  return found;
}

/** Scans each suffix character once instead of backtracking over long authored identifiers. */
function readCompletionStart(source: string, offset: number): number {
  const token = {start: scanBackward(source, offset, WORD_PART_PATTERN)};
  for (;;) {
    const qualifier = readQualifierStart(source, token.start);
    if (qualifier === undefined) {
      break;
    }
    token.start = qualifier;
  }
  return source.charAt(token.start - 1) === '$' ? token.start - 1 : token.start;
}

function readQualifierStart(source: string, offset: number): number | undefined {
  const dot = scanBackward(source, offset, WHITESPACE_PATTERN) - 1;
  if (source.charAt(dot) !== '.') {
    return undefined;
  }
  const end = scanBackward(source, dot, WHITESPACE_PATTERN);
  const start = scanBackward(source, end, WORD_PART_PATTERN);
  if (start === end || !IDENTIFIER_START_PATTERN.test(source.charAt(start))) {
    return undefined;
  }
  return start;
}

function scanBackward(source: string, offset: number, pattern: RegExp): number {
  let index = offset;
  while (index > 0 && pattern.test(source.charAt(index - 1))) {
    index -= 1;
  }
  return index;
}

function readQuotedCompletion(source: string, offset: number, masked: string) {
  for (const match of masked.matchAll(QUOTED_IDENTIFIER_PATTERN)) {
    const end = match.index + match[0].length;
    if (end < offset) {
      continue;
    }
    const prefixEnd = end === offset ? offset - 1 : offset;
    return {
      from: match.index,
      to: findQuotedEnd(source, match.index + 1) ?? offset,
      prefix: source.slice(match.index + 1, prefixEnd).replaceAll('""', '"')
    };
  }
  return undefined;
}

function findQuotedEnd(source: string, offset: number): number | undefined {
  let index = offset;
  for (;;) {
    const quote = source.indexOf('"', index);
    if (quote === -1) {
      return undefined;
    }
    if (source.charAt(quote + 1) !== '"') {
      return quote + 1;
    }
    index = quote + 2;
  }
}

function readColumnTables(
  source: string,
  from: number,
  catalog: SqlCompletionCatalog
): readonly SqlCompletionTable[] {
  const mentioned = readMentionedTables(source, catalog.tables);
  const masked = blankSqlStringsAndComments(source);
  const dot = scanBackward(masked, from, WHITESPACE_PATTERN) - 1;
  if (masked.charAt(dot) !== '.') {
    return [...new Set(mentioned.values())];
  }
  const start = readCompletionStart(masked, dot);
  const qualifier = masked.slice(start, dot).replace(/\s/g, '').toLowerCase();
  const table =
    mentioned.get(qualifier) ?? catalog.tables.find(item => item.name.toLowerCase() === qualifier);
  return table === undefined ? [] : [table];
}
