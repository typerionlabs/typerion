import type {CellCompletions} from '@typerionlabs/compiler';
import {LANGUAGE_SYNTAX, listNativeImportedNames, readLuaCellImportBinding} from '@typerionlabs/format/cells';

/*
 * Types.
 */

type Token = {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly kind: 'name' | 'string' | 'symbol' | 'comment' | 'opaque';
  readonly isClosed?: boolean;
};
type Call = {
  readonly open: number;
  readonly args: number[];
  readonly callee: string;
  readonly receiver: string | undefined;
};
export type FrameContext = {
  readonly target: string;
  readonly from: number;
  readonly quote: string | undefined;
  readonly access: 'string' | 'name' | 'attribute';
};
export type FrameColumns = {readonly names: readonly string[]; readonly isStale: boolean};

/*
 * Constants.
 */

const R_VERBS = new Set([
  'select',
  'filter',
  'mutate',
  'transmute',
  'summarise',
  'summarize',
  'arrange',
  'group_by',
  'count',
  'distinct',
  'rename',
  'relocate',
  'pull',
  'across',
  'pick',
  'drop_na',
  'fill',
  'replace_na',
  'pivot_longer',
  'pivot_wider',
  'separate',
  'unite',
  'nest',
  'unnest'
]);
const PYTHON_METHODS = new Set([
  'select',
  'filter',
  'with_columns',
  'group_by',
  'groupby',
  'agg',
  'aggregate',
  'sort',
  'sort_values',
  'drop',
  'dropna',
  'drop_nulls',
  'rename',
  'pivot',
  'pivot_table',
  'melt',
  'set_index',
  'get_column',
  'unique',
  'value_counts'
]);
const PYTHON_COLUMN_CALLS = new Set(['col', 'column']);
const R_BARE_NAME = /^(?:[A-Za-z]|\.(?!\d))[\w.]*$/;
const R_RESERVED = new Set([
  'if',
  'else',
  'repeat',
  'while',
  'function',
  'for',
  'in',
  'next',
  'break',
  'TRUE',
  'FALSE',
  'NULL',
  'Inf',
  'NaN',
  'NA'
]);
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);
const NAME_PATTERNS = {
  r: /[\p{ID_Start}_.][\p{ID_Continue}_.]*/uy,
  py: /[\p{ID_Start}_][\p{ID_Continue}_]*/uy,
  lua: /[A-Za-z_][A-Za-z_0-9]*/y
};
const SYMBOL_PATTERN = /(?:%>%|\|>|:::?)/y;

/*
 * Helpers.
 */

/** Reads only the edited cell. Completed calls are skipped without evaluating authored code. */
export function readFrameContext(
  source: string,
  offset: number,
  language: 'r' | 'py' | 'lua'
): FrameContext | undefined {
  const tokens = tokenize(source.slice(0, offset), language);
  const current = tokens.at(-1);
  if (current?.to === offset && (current.kind === 'comment' || current.kind === 'opaque')) {
    return undefined;
  }
  const isString = current?.kind === 'string' && current.to === offset && !current.isClosed;
  const isName = current?.kind === 'name' && current.to === offset;
  const end = tokens.length - (isString || isName ? 1 : 0);
  const from = computeFrom(current, offset);
  const quote = isString ? current.text[0] : undefined;
  const access = isString ? 'string' : 'name';
  if (language === 'lua') {
    return readLuaFrameContext(tokens.slice(0, end), from, quote);
  }
  return readDataFrameContext(tokens.slice(0, end), language, from, quote, access);
}

function readDataFrameContext(
  tokens: readonly Token[],
  language: 'r' | 'py',
  from: number,
  quote: string | undefined,
  access: 'string' | 'name'
): FrameContext | undefined {
  const target = readAccessTarget(tokens, language, quote);
  if (target !== undefined) {
    return {...target, from, quote, access: target.access ?? access};
  }
  if (language === 'py' && access !== 'string') {
    return undefined;
  }
  const receiver = readCallTarget(tokens, language);
  return receiver === undefined ? undefined : {target: receiver, from, quote, access};
}

/** Last-run column names carry their freshness instead of pretending to describe unevaluated edits. */
export function computeFrameCompletions(
  source: string,
  offset: number,
  language: 'r' | 'py' | 'lua',
  context: FrameContext,
  columns: FrameColumns
): CellCompletions | undefined {
  const names = [...new Set(columns.names)].filter(
    name => context.access !== 'attribute' || LANGUAGE_SYNTAX[language].checkIsAttributeName?.(name) === true
  );
  if (names.length === 0) {
    return undefined;
  }
  return {
    cellSource: source,
    from: context.from,
    isIncomplete: true,
    items: names.map(name => ({
      label: name,
      labelDetail: columns.isStale ? 'Column · last run, source changed' : 'Column · last run',
      source: undefined,
      kind: 5,
      detail: columns.isStale ? 'Column · last run, source changed' : 'Column · last run',
      sortText: '',
      edit: {from: context.from, to: offset, insert: quoteColumn(name, language, context)},
      item: {label: name, data: {provider: 'frame-columns'}}
    }))
  };
}

/** Adds columns ahead of native methods and functions only when both edits replace the same token. */
export function mergeFrameCompletions(
  columns: CellCompletions | undefined,
  native: CellCompletions | undefined
): CellCompletions | undefined {
  if (columns === undefined) {
    return native;
  }
  if (native?.cellSource !== columns.cellSource || native.from !== columns.from) {
    return columns;
  }
  const names = new Set(columns.items.map(item => item.label));
  return {...columns, items: [...columns.items, ...native.items.filter(item => !names.has(item.label))]};
}

/** Resolves explicit sibling reads and Python aliases without offering an unrelated cell's names. */
export function readFrameBinding(
  source: string,
  target: string,
  language: 'r' | 'py' | 'lua',
  cellName: string
):
  | {readonly cellName: string; readonly exportName: string}
  | Promise<{readonly cellName: string; readonly exportName: string}> {
  let pattern: RegExp;
  switch (language) {
    case 'lua':
      return readLuaFrameBinding(source, target, cellName);
    case 'r':
      pattern = /^cell\.([\w]+):::?([\w.]+)$/;
      break;
    case 'py':
      pattern = /^cell\.([\w]+)\.([\w]+)$/;
      break;
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
  const qualified = pattern.exec(target);
  if (qualified !== null) {
    return {cellName: qualified[1].replaceAll('_', '-'), exportName: qualified[2]};
  }
  switch (language) {
    case 'py':
      return readPythonBinding(source, target) ?? {cellName, exportName: target};
    case 'r':
      return {cellName, exportName: target};
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
}

function readPythonBinding(
  source: string,
  target: string
): {readonly cellName: string; readonly exportName: string} | undefined {
  for (const imported of listNativeImportedNames(source, 'python')) {
    const alias = /^\s+as\s+(\w+)/.exec(source.slice(imported.to))?.[1] ?? imported.name;
    if (alias === target && imported.specifier.startsWith('cell:')) {
      return {cellName: imported.specifier.slice(5), exportName: imported.name};
    }
  }
  const tokens = tokenize(source, 'py');
  for (const [index, token] of tokens.entries()) {
    if (token.text !== 'import') {
      continue;
    }
    const binding = readPythonModuleBinding(tokens.slice(index + 1), target);
    if (binding !== undefined) {
      return binding;
    }
  }
  return undefined;
}

function readPythonModuleBinding(
  tokens: readonly Token[],
  target: string
): {readonly cellName: string; readonly exportName: string} | undefined {
  const written = tokens
    .slice(0, 5)
    .map(token => token.text)
    .join(' ');
  const imported = /^cell \. (\w+) as (\w+)$/.exec(written);
  if (imported === null) {
    return undefined;
  }
  const [, module, alias] = imported;
  if (!target.startsWith(`${alias}.`)) {
    return undefined;
  }
  return {cellName: module.replaceAll('_', '-'), exportName: target.slice(alias.length + 1)};
}

function readLuaFrameContext(
  tokens: readonly Token[],
  from: number,
  quote: string | undefined
): FrameContext | undefined {
  const target = readLuaFrameTarget(tokens, quote);
  return target === undefined
    ? undefined
    : {target, from, quote, access: quote === undefined ? 'attribute' : 'string'};
}

function readLuaFrameTarget(tokens: readonly Token[], quote: string | undefined): string | undefined {
  const operator = quote === undefined ? '.' : '[';
  if (tokens.at(-1)?.text !== operator) {
    return undefined;
  }
  return readLuaRowTarget(tokens, tokens.length - 1);
}

function readLuaRowTarget(tokens: readonly Token[], end: number): string | undefined {
  if (tokens[end - 1]?.text !== ']') {
    return undefined;
  }
  const open = findMatchingOpen(tokens, end - 1);
  return open === undefined ? undefined : readTarget(tokens, open, 'lua');
}

async function readLuaFrameBinding(
  source: string,
  target: string,
  cellName: string
): Promise<{readonly cellName: string; readonly exportName: string}> {
  return (await readLuaCellImportBinding(source, target)) ?? {cellName, exportName: target};
}

function readAccessTarget(
  tokens: readonly Token[],
  language: 'r' | 'py',
  quote: string | undefined
): {readonly target: string; readonly access?: FrameContext['access']} | undefined {
  if (quote === undefined || quote === '`') {
    return readMemberTarget(tokens, language);
  }
  const inner = readCalls(tokens, language).at(-1);
  if (inner === undefined || tokens[inner.open].text !== '[') {
    return undefined;
  }
  const bracket = tokens[inner.open - 1]?.text === '[' ? inner.open - 1 : inner.open;
  const target = readTarget(tokens, bracket, language);
  return target === undefined ? undefined : {target: target.replace(/\.loc$/, '')};
}

function readMemberTarget(
  tokens: readonly Token[],
  language: 'r' | 'py'
): {readonly target: string; readonly access: FrameContext['access']} | undefined {
  const before = tokens.at(-1)?.text;
  let operator: string;
  let access: FrameContext['access'];
  switch (language) {
    case 'py':
      operator = '.';
      access = 'attribute';
      break;
    case 'r':
      operator = '$';
      access = 'name';
      break;
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
  if (before !== operator) {
    return undefined;
  }
  const target = readTarget(tokens, tokens.length - 1, language);
  return target === undefined ? undefined : {target, access};
}

function readCallTarget(tokens: readonly Token[], language: 'r' | 'py'): string | undefined {
  const calls = readCalls(tokens, language);
  switch (language) {
    case 'r':
      return readRCallTarget(tokens, calls);
    case 'py':
      return readPythonCallTarget(tokens, calls);
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
}

function readRCallTarget(tokens: readonly Token[], calls: readonly Call[]): string | undefined {
  for (let index = calls.length - 1; index >= 0; index -= 1) {
    const call = calls[index]!;
    const target = R_VERBS.has(call.callee) ? readRDataTarget(tokens, call) : undefined;
    if (target !== undefined) {
      return target;
    }
  }
  return undefined;
}

function readPythonCallTarget(tokens: readonly Token[], calls: readonly Call[]): string | undefined {
  const inner = calls.findLast(call => tokens[call.open].text === '(');
  const receiver = calls.findLast(call => PYTHON_METHODS.has(call.callee) && call.receiver !== undefined);
  if (inner !== receiver && inner !== undefined && !PYTHON_COLUMN_CALLS.has(inner.callee)) {
    return undefined;
  }
  return receiver?.receiver;
}

function computeFrom(token: Token | undefined, offset: number): number {
  if (token?.to !== offset) {
    return offset;
  }
  if (token.kind === 'string' && !token.isClosed) {
    return token.from + 1;
  }
  return token.kind === 'name' ? token.from : offset;
}

function quoteColumn(name: string, language: 'r' | 'py' | 'lua', context: FrameContext): string {
  if (context.quote !== undefined) {
    return name
      .replaceAll('\\', '\\\\')
      .replaceAll(context.quote, `\\${context.quote}`)
      .replaceAll('\n', '\\n')
      .replaceAll('\r', '\\r');
  }
  switch (language) {
    case 'r':
      if (!R_BARE_NAME.test(name) || R_RESERVED.has(name)) {
        return `\`${name.replaceAll('\\', '\\\\').replaceAll('`', '\\`')}\``;
      }
      break;
    case 'py':
    case 'lua':
      break;
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
  return name;
}

function readCalls(tokens: readonly Token[], language: 'r' | 'py'): readonly Call[] {
  // Local stacks keep a linear token walk without copying the stack at every bracket.
  const stack: Call[] = [];
  for (const [index, token] of tokens.entries()) {
    if (OPENERS.has(token.text)) {
      const callee = tokens[index - 1]?.text ?? '';
      stack.push({
        open: index,
        args: [index + 1],
        callee: callee.split('::').at(-1) ?? callee,
        receiver: readTarget(tokens, index - 2, language)
      });
    } else if (CLOSERS.has(token.text)) {
      stack.pop();
    } else if (token.text === ',') {
      stack.at(-1)?.args.push(index + 1);
    }
  }
  return stack;
}

function readRDataTarget(tokens: readonly Token[], call: Call): string | undefined {
  const calleeStart = tokens[call.open - 2]?.text === '::' ? call.open - 3 : call.open - 1;
  const pipe = tokens[calleeStart - 1]?.text;
  if (pipe === '%>%' || pipe === '|>') {
    return readPipeTarget(tokens, calleeStart - 1);
  }
  if (call.args.length < 2) {
    return undefined;
  }
  return readArgumentTarget(tokens, call.args[0], call.args[1] - 1);
}

function readArgumentTarget(tokens: readonly Token[], start: number, end: number): string | undefined {
  const namedStart = tokens[start + 1]?.text === '=' ? start + 2 : start;
  const target = readTarget(tokens, end, 'r');
  return tokens
    .slice(namedStart, end)
    .map(token => token.text)
    .join('') === target
    ? target
    : undefined;
}

function readPipeTarget(tokens: readonly Token[], end: number): string | undefined {
  const target = readTarget(tokens, end, 'r');
  if (target !== undefined) {
    return target;
  }
  if (tokens[end - 1]?.text !== ')') {
    return undefined;
  }
  const open = findMatchingOpen(tokens, end - 1);
  if (open === undefined) {
    return undefined;
  }
  const call = readCalls(tokens.slice(0, open + 1), 'r').at(-1);
  return call !== undefined && R_VERBS.has(call.callee)
    ? readRDataTarget(tokens, {...call, args: [open + 1, end - 1]})
    : undefined;
}

function readTarget(tokens: readonly Token[], end: number, language: 'r' | 'py' | 'lua'): string | undefined {
  const last = tokens[end - 1];
  if (last?.kind !== 'name') {
    return undefined;
  }
  const start = {index: end - 1};
  while (
    start.index >= 2 &&
    ['.', '::', ':::'].includes(tokens[start.index - 1].text) &&
    tokens[start.index - 2].kind === 'name'
  ) {
    start.index -= 2;
  }
  const target = tokens
    .slice(start.index, end)
    .map(token => token.text)
    .join('');
  if (language === 'r' && !/^(?:[\w.]+:::?)?[\w.]+$/.test(target)) {
    return undefined;
  }
  return target;
}

function findMatchingOpen(tokens: readonly Token[], close: number): number | undefined {
  const depth = {value: 0};
  // A reverse index avoids allocating a second token list for every completed pipe stage.
  for (let index = close; index >= 0; index--) {
    if (CLOSERS.has(tokens[index].text)) {
      depth.value++;
    }
    if (OPENERS.has(tokens[index].text) && --depth.value === 0) {
      return index;
    }
  }
  return undefined;
}

function tokenize(source: string, language: 'r' | 'py' | 'lua'): readonly Token[] {
  // Tokens and the cursor are local mutable parser state, bounded by one cell's source.
  const tokens: Token[] = [];
  const cursor = {at: 0};
  while (cursor.at < source.length) {
    if (/\s/.test(source[cursor.at])) {
      cursor.at++;
      continue;
    }
    const token = readToken(source, cursor.at, language);
    tokens.push(token);
    cursor.at = token.to;
  }
  return tokens.filter((token, index) => token.kind !== 'comment' || index === tokens.length - 1);
}

function readToken(source: string, from: number, language: 'r' | 'py' | 'lua'): Token {
  const character = source[from];
  if (character === '#' && language !== 'lua') {
    return readLineComment(source, from);
  }
  switch (language) {
    case 'lua':
      return readLuaToken(source, from);
    case 'r': {
      const raw = readRRawString(source, from);
      if (raw !== undefined) {
        return raw;
      }
      break;
    }
    case 'py':
      break;
    default:
      throw new Error(`Unknown frame grammar: ${String(language satisfies never)}`);
  }
  return readOrdinaryToken(source, from, language);
}

function readNameOrSymbol(source: string, from: number, language: 'r' | 'py' | 'lua'): Token {
  const pattern = NAME_PATTERNS[language];
  pattern.lastIndex = from;
  const name = pattern.exec(source)?.[0];
  SYMBOL_PATTERN.lastIndex = from;
  const symbol = SYMBOL_PATTERN.exec(source)?.[0];
  const text = name ?? symbol ?? source[from];
  return {text, from, to: from + text.length, kind: name === undefined ? 'symbol' : 'name'};
}

function readQuotedToken(source: string, from: number, language: 'r' | 'py' | 'lua'): Token {
  const delimiter = language === 'py' ? readPythonDelimiter(source, from) : source[from];
  const cursor = {at: from + delimiter.length};
  while (cursor.at < source.length && !source.startsWith(delimiter, cursor.at)) {
    cursor.at += source[cursor.at] === '\\' ? 2 : 1;
  }
  const isClosed = cursor.at < source.length;
  const to = Math.min(source.length, cursor.at + (isClosed ? delimiter.length : 0));
  return {
    text: source.slice(from, to),
    from,
    to,
    kind: delimiter.length === 1 ? 'string' : 'opaque',
    isClosed
  };
}

function readPythonDelimiter(source: string, from: number): string {
  const triple = source[from].repeat(3);
  return source.startsWith(triple, from) ? triple : source[from];
}

function readRRawString(source: string, from: number): Token | undefined {
  const open = /^[rR]"(-*)([([{])/.exec(source.slice(from));
  if (open === null) {
    return undefined;
  }
  const closers: Readonly<Record<string, string>> = {'(': ')', '[': ']', '{': '}'};
  const close = `${closers[open[2]]}${open[1]}"`;
  const end = source.indexOf(close, from + open[0].length);
  const to = end < 0 ? source.length : end + close.length;
  return {text: source.slice(from, to), from, to, kind: 'opaque', isClosed: end >= 0};
}

function readOrdinaryToken(source: string, from: number, language: 'r' | 'py' | 'lua'): Token {
  return ['"', "'", '`'].includes(source[from])
    ? readQuotedToken(source, from, language)
    : readNameOrSymbol(source, from, language);
}

function readLineComment(source: string, from: number): Token {
  const newline = source.indexOf('\n', from);
  const to = newline < 0 ? source.length : newline;
  return {text: source.slice(from, to), from, to, kind: 'comment'};
}

function readLuaToken(source: string, from: number): Token {
  if (source.startsWith('--', from)) {
    return readLuaLongToken(source, from, 'comment') ?? readLineComment(source, from);
  }
  return readLuaLongToken(source, from, 'opaque') ?? readOrdinaryToken(source, from, 'lua');
}

function readLuaLongToken(source: string, from: number, kind: 'comment' | 'opaque'): Token | undefined {
  const start = kind === 'comment' ? from + 2 : from;
  if (source[start] !== '[') {
    return undefined;
  }
  const open = /^\[(=*)\[/.exec(source.slice(start));
  if (open === null) {
    return undefined;
  }
  const close = `]${open[1]}]`;
  const end = source.indexOf(close, start + open[0].length);
  const to = end < 0 ? source.length : end + close.length;
  return {text: source.slice(from, to), from, to, kind, isClosed: end >= 0};
}
