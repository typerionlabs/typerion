/*
 * Types.
 */

export type SqlTableMention = {
  readonly parts: readonly {readonly text: string; readonly from: number}[];
  readonly from: number;
  readonly to: number;
  readonly alias: string | undefined;
};

/** A parameter such as `$cell.controls.since`. `exportName` is `undefined` while only the cell is named. */
export type SqlParameterMention = {
  readonly name: string;
  readonly cellText: string;
  readonly exportName: string | undefined;
  readonly from: number;
  readonly to: number;
  readonly cellFrom: number;
  readonly cellTo: number;
};

/*
 * Constants.
 */

/** The database every cell's table is in, as a schema each, so a query names cells as Python does. */
export const SQL_CELL_CATALOG = 'cell';

const TABLE_AFTER_KEYWORD_PATTERN = /\b(?:from|join)\s+/gi;

const PARAMETER_PATTERN = /\$cell\.([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?/gi;

const DOLLAR_DELIMITER_PATTERN = /\$(?:[A-Za-z_\u0080-\uFFFF][A-Za-z_0-9\u0080-\uFFFF]*)?\$/y;

/** Keeps dollar signs inside identifiers from becoming string openers. */
const SQL_LEXICAL_TOKEN_PATTERN = /--|\/\*|'|"|\$|[A-Za-z_\u0080-\uFFFF][A-Za-z_0-9$\u0080-\uFFFF]*/g;

const BLOCK_COMMENT_MARKER = /(?:\/\*)|(?:\*\/)/g;
const ESCAPED_STRING_TOKEN = /\\[\s\S]|''|'/g;
const IDENTIFIER_CHARACTER = /[\w$\u0080-\uFFFF]/;

const TABLE_NAME_PATTERN = /([A-Za-z_]\w*)(?:\s*\.\s*([A-Za-z_]\w*))?(?:\s*\.\s*([A-Za-z_]\w*))?/y;

/** A `(` after a name makes it a function such as `read_csv(…)`, not a table. */
const CALL_PATTERN = /\s*\(/y;

const ALIAS_PATTERN = /\s*(?:as\s+)?([A-Za-z_]\w*)/iy;

const NEXT_TABLE_PATTERN = /\s*(?:(?:as\s+)?[A-Za-z_]\w*\s*)?,\s*/iy;

const NAME_PART_PATTERN = /[A-Za-z_]\w*/g;

/** Words that end an alias, so `from a join b` doesn't read `join` as `a`'s alias. */
const CLAUSE_WORDS: ReadonlySet<string> = new Set([
  'from',
  'where',
  'group',
  'order',
  'join',
  'left',
  'right',
  'inner',
  'outer',
  'full',
  'cross',
  'natural',
  'positional',
  'asof',
  'on',
  'using',
  'limit',
  'offset',
  'having',
  'qualify',
  'window',
  'union',
  'except',
  'intersect',
  'select',
  'pivot',
  'unpivot'
]);

/*
 * Helpers.
 */

export function computeSqlTableName(cellName: string): string {
  return cellName.replaceAll('-', '_');
}

/**
 * The query with strings and comments blanked to spaces, so
 * offsets hold and a word inside one is never read as a name.
 */
export function blankSqlStringsAndComments(source: string): string {
  const parts: string[] = [];
  let index = 0;
  while (index < source.length) {
    const end = findStringOrCommentEnd(source, index);
    if (end === undefined) {
      const next = findNextStringOrComment(source, index);
      parts.push(source.slice(index, next));
      index = next;
      continue;
    }
    parts.push(source.slice(index, end).replace(/[^\n]/g, ' '));
    index = end;
  }
  return parts.join('');
}

/** String values with their source spans, excluding comments and quoted identifiers. */
export function listSqlStringMentions(
  source: string
): readonly {readonly text: string; readonly from: number; readonly to: number}[] {
  const found: {text: string; from: number; to: number}[] = [];
  let from = findNextStringOrComment(source, 0);
  while (from < source.length) {
    const to = findStringOrCommentEnd(source, from) ?? source.length;
    const delimiter = source[from] === "'" ? "'" : readDollarDelimiter(source, from);
    if (delimiter !== undefined && source.slice(from, to).endsWith(delimiter)) {
      const text = source.slice(from + delimiter.length, to - delimiter.length);
      found.push({text: delimiter === "'" ? text.replaceAll("''", "'") : text, from, to});
    }
    from = findNextStringOrComment(source, to);
  }
  return found;
}

export function listSqlTableMentions(source: string): readonly SqlTableMention[] {
  const blanked = blankSqlStringsAndComments(source);
  return [...blanked.matchAll(TABLE_AFTER_KEYWORD_PATTERN)].flatMap(match =>
    readTableList(blanked, match.index + match[0].length)
  );
}

export function listSqlParameterMentions(source: string): readonly SqlParameterMention[] {
  const blanked = blankSqlStringsAndComments(source);
  return [...blanked.matchAll(PARAMETER_PATTERN)].flatMap(match => {
    const cellText = match[1];
    if (cellText === undefined) {
      return [];
    }
    const cellFrom = match.index + `$${SQL_CELL_CATALOG}.`.length;
    return [
      {
        name: match[0].slice(1),
        cellText,
        exportName: match[2],
        from: match.index,
        to: match.index + match[0].length,
        cellFrom,
        cellTo: cellFrom + cellText.length
      }
    ];
  });
}

function readTableList(blanked: string, start: number): readonly SqlTableMention[] {
  const found: SqlTableMention[] = [];
  let position: number | undefined = start;
  while (position !== undefined) {
    const table = readTableMention(blanked, position);
    if (table === undefined) {
      break;
    }
    found.push(table.mention);
    position = table.next;
  }
  return found;
}

function readTableMention(
  blanked: string,
  position: number
): {readonly mention: SqlTableMention; readonly next: number | undefined} | undefined {
  const name = execAt(TABLE_NAME_PATTERN, blanked, position);
  if (name === null || checkIsClauseWord(name[1])) {
    return undefined;
  }
  const nameEnd = position + name[0].length;
  if (execAt(CALL_PATTERN, blanked, nameEnd) !== null) {
    return undefined;
  }
  const alias = execAt(ALIAS_PATTERN, blanked, nameEnd)?.[1];
  const parts = [...name[0].matchAll(NAME_PART_PATTERN)].map(part => ({
    text: part[0],
    from: position + part.index
  }));
  if (checkIsClauseWord(alias)) {
    return {mention: {parts, from: position, to: nameEnd, alias: undefined}, next: undefined};
  }
  const separator = execAt(NEXT_TABLE_PATTERN, blanked, nameEnd);
  const next = separator === null ? undefined : nameEnd + separator[0].length;
  return {mention: {parts, from: position, to: nameEnd, alias}, next};
}

function checkIsClauseWord(word: string | undefined): boolean {
  return word !== undefined && CLAUSE_WORDS.has(word.toLowerCase());
}

function findStringOrCommentEnd(source: string, index: number): number | undefined {
  if (source[index] === "'") {
    return findQuotedStringEnd(source, index);
  }
  if (source[index] === '$') {
    const delimiter = readDollarDelimiter(source, index);
    if (delimiter !== undefined) {
      const close = source.indexOf(delimiter, index + delimiter.length);
      return close === -1 ? source.length : close + delimiter.length;
    }
  }
  if (source.startsWith('--', index)) {
    const lineBreak = source.indexOf('\n', index);
    return lineBreak === -1 ? source.length : lineBreak;
  }
  if (source.startsWith('/*', index)) {
    return findBlockCommentEnd(source, index + 2);
  }
  return undefined;
}

function findQuotedStringEnd(source: string, index: number): number {
  const isEscaped =
    /[Ee]/.test(source[index - 1] ?? '') && !IDENTIFIER_CHARACTER.test(source[index - 2] ?? '');
  return isEscaped ? findEscapedStringEnd(source, index + 1) : findStringEnd(source, index + 1, "'");
}

function findStringEnd(source: string, from: number, quoteCharacter: "'" | '"'): number {
  let index = from;
  for (;;) {
    const quote = source.indexOf(quoteCharacter, index);
    if (quote === -1) {
      return source.length;
    }
    if (source[quote + 1] !== quoteCharacter) {
      return quote + 1;
    }
    index = quote + 2;
  }
}

function findBlockCommentEnd(source: string, from: number): number {
  BLOCK_COMMENT_MARKER.lastIndex = from;
  let depth = 1;
  for (;;) {
    const marker = BLOCK_COMMENT_MARKER.exec(source);
    if (marker === null) {
      return source.length;
    }
    depth += marker[0] === '/*' ? 1 : -1;
    if (depth === 0) {
      return marker.index + marker[0].length;
    }
  }
}

function findEscapedStringEnd(source: string, from: number): number {
  ESCAPED_STRING_TOKEN.lastIndex = from;
  for (;;) {
    const token = ESCAPED_STRING_TOKEN.exec(source);
    if (token === null) {
      return source.length;
    }
    if (token[0] === "'") {
      return token.index + token[0].length;
    }
  }
}

function findNextStringOrComment(source: string, from: number): number {
  SQL_LEXICAL_TOKEN_PATTERN.lastIndex = from;
  for (;;) {
    const token = SQL_LEXICAL_TOKEN_PATTERN.exec(source);
    if (token === null) {
      return source.length;
    }
    switch (token[0]) {
      case '"':
        SQL_LEXICAL_TOKEN_PATTERN.lastIndex = findStringEnd(source, token.index + 1, '"');
        break;
      case '$':
        if (readDollarDelimiter(source, token.index) !== undefined) {
          return token.index;
        }
        break;
      case "'":
      case '--':
      case '/*':
        return token.index;
    }
  }
}

function readDollarDelimiter(source: string, index: number): string | undefined {
  return execAt(DOLLAR_DELIMITER_PATTERN, source, index)?.[0];
}

/** Matches without slicing, so a long query scans once. */
function execAt(pattern: RegExp, text: string, position: number): RegExpExecArray | null {
  pattern.lastIndex = position;
  return pattern.exec(text);
}
