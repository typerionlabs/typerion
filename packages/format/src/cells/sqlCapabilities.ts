import {blankSqlStringsAndComments, listSqlStringMentions} from '#/cells/sqlCells.ts';

/*
 * Types.
 */

type SqlFunctionMention = {readonly name: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const EXTENSION_COMMAND = /(?:^|;)\s*(?:force\s+)?(install|load)\b/gi;

const EXTENSION_COMMAND_MESSAGE =
  "SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in.";

const PARQUET_MESSAGE =
  "Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell.";

const PARQUET_FUNCTION = /^(?:read_parquet|parquet_scan)$/i;
const FILE_RELATION = /\b(?:from|join)\b\s*/gi;
const PARQUET_PATH = /\.parquet(?:[?#].*)?$/i;

const UNAVAILABLE_FUNCTION =
  /Function with name ["']?([\w]+)["']? is not in the catalog, (?:but it|a function by this name) exists in the ([\w]+) extension/i;

const QUOTED_IDENTIFIER = /"(?:[^"]|"")*(?:"|$)/g;
const WITH_CLAUSE = /\bwith\b/i;
const FUNCTION_TOKEN = /"(?:[^"]|"")*(?:"|$)|[A-Za-z_\u0080-\uFFFF][A-Za-z_0-9$\u0080-\uFFFF]*|[^\s]/g;
const FUNCTION_NAME_START = /^(?:"|[A-Za-z_\u0080-\uFFFF])/;
const CALL_PAREN = /\s*\(/y;
const CALL_PREDECESSOR =
  /^(?:[[(,.=<>!+*/%|&~^:-]|select|distinct|all|from|join|lateral|where|on|and|or|not|when|then|else|case|by|having|qualify|between|in|to|is|limit|offset|using|for|leading|trailing|both|zone)?$/i;

/*
 * Helpers.
 */

/** A capability the source alone rules out, at the author's spelling rather than the generated query. */
export function findSqlCapabilityProblem(
  source: string
): {readonly from: number; readonly to: number; readonly message: string} | undefined {
  const blanked = blankSqlStringsAndComments(source);
  const commandSource = blanked.replace(QUOTED_IDENTIFIER, match => match.replace(/[^\n]/g, ' '));
  EXTENSION_COMMAND.lastIndex = 0;
  const command = EXTENSION_COMMAND.exec(commandSource) ?? undefined;
  const name = command?.[1];
  if (command !== undefined && name !== undefined) {
    const from = command.index + command[0].length - name.length;
    return {from, to: from + name.length, message: EXTENSION_COMMAND_MESSAGE};
  }
  const calls = readCheckableFunctionMentions(blanked);
  const parquet = calls.find(call => PARQUET_FUNCTION.test(call.name));
  if (parquet !== undefined) {
    return {...parquet, message: PARQUET_MESSAGE};
  }
  return findSqlFileProblem(source, blanked);
}

/** DuckDB alone identifies extension functions. Unknown functions keep its original diagnostic. */
export function readSqlExtensionProblem(
  source: string,
  message: string
): {readonly name: string; readonly message: string} | undefined {
  const missing = UNAVAILABLE_FUNCTION.exec(message);
  const name = missing?.[1];
  const extension = missing?.[2];
  if (name === undefined || extension === undefined) {
    return undefined;
  }
  const blanked = blankSqlStringsAndComments(source);
  const folded = name.toLowerCase();
  const authored = (
    readFunctionMentions(blanked, 'call').find(call => call.name.toLowerCase() === folded) ??
    readFunctionMentions(blanked, 'catalog').find(call => call.name.toLowerCase() === folded)
  )?.name;
  if (authored === undefined) {
    return undefined;
  }
  return {
    name: authored,
    message: `${authored} needs DuckDB's ${extension} extension, which isn't available in the browser.`
  };
}

/** Functions as authored, with the opening parenthesis included in the span. */
export function listSqlFunctionMentions(
  source: string
): readonly {readonly name: string; readonly from: number; readonly to: number}[] {
  return readCheckableFunctionMentions(blankSqlStringsAndComments(source));
}

/** Runtime-only extension failures retain the same advice as source validation. */
export function describeSqlCapabilityError(source: string, message: string): string | undefined {
  const problem = findSqlCapabilityProblem(source);
  if (problem !== undefined) {
    return problem.message;
  }
  const missingFunction = UNAVAILABLE_FUNCTION.exec(message)?.[1];
  if (missingFunction !== undefined && PARQUET_FUNCTION.test(missingFunction)) {
    return PARQUET_MESSAGE;
  }
  return readSqlExtensionProblem(source, message)?.message;
}

function readCheckableFunctionMentions(blanked: string): readonly SqlFunctionMention[] {
  // CTE column lists can shadow extension function names.
  return WITH_CLAUSE.test(blanked) ? [] : readFunctionMentions(blanked, 'call');
}

function readFunctionMentions(blanked: string, scope: 'call' | 'catalog'): readonly SqlFunctionMention[] {
  const mentions: SqlFunctionMention[] = [];
  let previous = '';
  for (const token of blanked.matchAll(FUNCTION_TOKEN)) {
    const prefix = previous;
    previous = token[0];
    const mention = readFunctionMention(blanked, token, scope === 'call' ? prefix : undefined);
    if (mention !== undefined) {
      mentions.push(mention);
    }
  }
  return mentions;
}

function readFunctionMention(
  blanked: string,
  token: RegExpExecArray,
  previous: string | undefined
): SqlFunctionMention | undefined {
  if (!FUNCTION_NAME_START.test(token[0])) {
    return undefined;
  }
  if (previous !== undefined && !CALL_PREDECESSOR.test(previous)) {
    return undefined;
  }
  CALL_PAREN.lastIndex = token.index + token[0].length;
  const paren = CALL_PAREN.exec(blanked);
  if (paren === null) {
    return undefined;
  }
  const name = token[0].startsWith('"') ? token[0].slice(1, -1).replaceAll('""', '"') : token[0];
  return {name, from: token.index, to: paren.index + paren[0].length};
}

/** A file extension only describes a scan when the literal names a relation. */
function findSqlFileProblem(
  source: string,
  blanked: string
): {readonly from: number; readonly to: number; readonly message: string} | undefined {
  const relations = [...blanked.matchAll(FILE_RELATION)];
  let relationIndex = 0;
  let relation = relations[relationIndex];
  for (const literal of listSqlStringMentions(source)) {
    while (relation !== undefined && relation.index + relation[0].length < literal.to) {
      relationIndex += 1;
      relation = relations[relationIndex];
    }
    if (relation !== undefined && relation.index < literal.from && PARQUET_PATH.test(literal.text)) {
      return {...literal, message: PARQUET_MESSAGE};
    }
  }
  return undefined;
}
