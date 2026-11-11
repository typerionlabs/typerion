import type {
  CellCompletion,
  CellCompletions,
  CellHover,
  CellSignatureHelp,
  ResolvedCompletion
} from '@typerionlabs/compiler';

/*
 * Types.
 */

type Token = {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly kind: 'name' | 'string' | 'comment' | 'symbol';
  readonly hasClosingQuote?: boolean;
};
type Frame = {readonly isTarget: boolean; readonly open: string; readonly args: Token[][]};
type Call = {readonly frame: Frame; readonly argument: number};
type Entry = {
  readonly label: string;
  readonly detail: string;
  readonly documentation: string;
  readonly kind: number;
};

/*
 * Constants.
 */

const FUNCTION_KIND = 3;
const PROPERTY_KIND = 5;
const CONSTANT_KIND = 21;
const SELECT_PARAMETER = 1;
/** Includes the token before the namespace, so another qualified name cannot masquerade as ours. */
const NAMESPACE_CONTEXT_SIZE = 4;
const SIGNATURE = 'typerion::table(data, select = NULL, key = NULL)';
const WHITESPACE = /\s/;
const CLOSERS: Readonly<Record<string, string>> = {'(': ')', '[': ']', '{': '}'};

const TABLE: Entry = {
  label: 'table',
  kind: FUNCTION_KIND,
  detail: SIGNATURE,
  documentation:
    'Displays a data frame as a table. Without selection, returns NULL. With `select = "one"`, returns the selected one-row data frame or NULL. With `select = "many"`, returns a data frame in table order, initially empty.'
};
const HELPERS: readonly Entry[] = [TABLE];
const PARAMETERS: readonly Entry[] = [
  {label: 'data', kind: PROPERTY_KIND, detail: 'data', documentation: 'The data frame to display.'},
  {
    label: 'select',
    kind: PROPERTY_KIND,
    detail: 'select = NULL',
    documentation: 'Selection mode: NULL, "one", or "many".'
  },
  {
    label: 'key',
    kind: PROPERTY_KIND,
    detail: 'key = NULL',
    documentation: 'A column-name string or NULL. A key is allowed only with "one" or "many" selection.'
  }
];
const MODES: readonly Entry[] = [
  {
    label: 'NULL',
    kind: CONSTANT_KIND,
    detail: 'No selection',
    documentation: 'Disable selection and return NULL.'
  },
  {
    label: 'one',
    kind: CONSTANT_KIND,
    detail: 'Single selection',
    documentation: 'Return the selected one-row data frame, or NULL if no row is selected.'
  },
  {
    label: 'many',
    kind: CONSTANT_KIND,
    detail: 'Multiple selection',
    documentation: 'Return selected rows as a data frame in table order, initially empty.'
  }
];
const SIGNATURE_PARAMETERS = PARAMETERS.map(parameter => {
  const from = SIGNATURE.indexOf(parameter.detail);
  return {from, to: from + parameter.detail.length};
});

/*
 * Helpers.
 */

/** Only the qualified built-in helper has statically known R completion metadata. */
export function readRTableCompletions(source: string, offset: number): CellCompletions | undefined {
  if (offset < 0 || offset > source.length) {
    return undefined;
  }
  const {call, current, before} = readCallContext(readTokens(source), offset);
  if (checkIsOpaqueToken(current)) {
    return undefined;
  }
  const helper = readHelperCompletions(source, offset, current, before);
  if (helper !== undefined) {
    return helper;
  }
  if (call === undefined || !call.frame.isTarget) {
    return undefined;
  }
  return (
    readModeCompletions(source, offset, call, current) ??
    readParameterCompletions(source, offset, call, current)
  );
}

export function readRTableHover(source: string, offset: number): CellHover | undefined {
  if (offset < 0 || offset > source.length) {
    return undefined;
  }
  const tokens = readTokens(source);
  const token = tokens.find(part => part.from <= offset && offset < part.to);
  if (!token || token.kind !== 'name') {
    return undefined;
  }
  const {call, before} = readCallContext(tokens, token.to);
  if (token.text === TABLE.label && checkIsTableNamespace(before, before.length - 1)) {
    return {from: token.from, to: token.to, markdown: `\`${TABLE.detail}\`\n\n${TABLE.documentation}`};
  }
  if (call === undefined || !call.frame.isTarget) {
    return undefined;
  }
  const argument = call.frame.args[call.argument];
  if (argument[0] !== token || !checkIsNamedArgument(argument)) {
    return undefined;
  }
  const parameter = readMatchedParameter(token.text);
  const entry = parameter === undefined ? undefined : PARAMETERS[parameter];
  return entry
    ? {from: token.from, to: token.to, markdown: `\`${entry.detail}\`\n\n${entry.documentation}`}
    : undefined;
}

export function readRTableSignatureHelp(source: string, offset: number): CellSignatureHelp | undefined {
  if (offset < 0 || offset > source.length) {
    return undefined;
  }
  const {call, current} = readCallContext(readTokens(source), offset);
  if (call === undefined || !call.frame.isTarget || current?.kind === 'comment') {
    return undefined;
  }
  return {
    activeSignature: 0,
    signatures: [
      {
        label: SIGNATURE,
        parameters: SIGNATURE_PARAMETERS,
        documentation: TABLE.documentation,
        activeParameter: readActiveParameter(call)
      }
    ]
  };
}

export function resolveRTableCompletion(
  source: string,
  item: CellCompletion['item']
): ResolvedCompletion | undefined {
  const data = item.data;
  if (
    !data ||
    typeof data !== 'object' ||
    !('provider' in data) ||
    data.provider !== 'r-table' ||
    !('mode' in data)
  ) {
    return undefined;
  }
  let entries: readonly Entry[];
  switch (data.mode) {
    case 'plain':
      entries = HELPERS;
      break;
    case 'parameter':
    case 'parameter-name':
      entries = PARAMETERS;
      break;
    case 'value':
      entries = MODES;
      break;
    default:
      return undefined;
  }
  const entry = entries.find(candidate => candidate.label === item.label);
  return entry
    ? {cellSource: source, detail: entry.detail, documentation: entry.documentation, additionalEdits: []}
    : undefined;
}

/** Quote boundaries remain intact so accepting a value cannot consume later authored code. */
function readTokens(source: string): Token[] {
  const tokens: Token[] = [];
  const names = /[\p{ID_Start}._][\p{ID_Continue}.]*/uy;
  let position = 0;
  while (position < source.length) {
    if (WHITESPACE.test(source[position])) {
      position++;
      continue;
    }
    const opaque = readOpaqueToken(source, position);
    if (opaque !== undefined) {
      tokens.push(opaque);
      position = opaque.to;
      continue;
    }
    names.lastIndex = position;
    const name = names.exec(source);
    if (name !== null) {
      tokens.push({text: name[0], from: position, to: names.lastIndex, kind: 'name'});
      position = names.lastIndex;
      continue;
    }
    const symbol = readSymbolToken(source, position);
    tokens.push(symbol);
    position = symbol.to;
  }
  return tokens;
}

function readOpaqueToken(source: string, from: number): Token | undefined {
  switch (source[from]) {
    case '#': {
      const end = source.indexOf('\n', from);
      const to = end < 0 ? source.length : end;
      return {text: source.slice(from, to), from, to, kind: 'comment'};
    }
    case '"':
    case "'":
    case '`':
      return readQuotedToken(source, from);
    case 'r':
    case 'R':
      return readRawStringToken(source, from);
    default:
      return undefined;
  }
}

function readQuotedToken(source: string, from: number): Token {
  const quote = source[from];
  let to = from + 1;
  let hasClosingQuote = false;
  while (to < source.length) {
    if (source[to] === '\\') {
      to += 2;
      continue;
    }
    if (source[to++] === quote) {
      hasClosingQuote = true;
      break;
    }
  }
  to = Math.min(to, source.length);
  return {text: source.slice(from, to), from, to, kind: 'string', hasClosingQuote};
}

function readRawStringToken(source: string, from: number): Token | undefined {
  if (source[from + 1] !== '"') {
    return undefined;
  }
  let delimiter = from + 2;
  while (source[delimiter] === '-') {
    delimiter++;
  }
  const closer = CLOSERS[source[delimiter]];
  if (closer === undefined) {
    return undefined;
  }
  const close = closer + source.slice(from + 2, delimiter) + '"';
  const end = source.indexOf(close, delimiter + 1);
  const to = end < 0 ? source.length : end + close.length;
  return {text: source.slice(from, to), from, to, kind: 'string', hasClosingQuote: end >= 0};
}

function readSymbolToken(source: string, from: number): Token {
  let to = from + 1;
  const char = source[from];
  if (char === ':' && source[to] === ':') {
    to += source[to + 1] === ':' ? 2 : 1;
  } else if (char === '=' && source[to] === '=') {
    to++;
  } else if (char === '%') {
    const end = source.indexOf('%', to);
    to = end < 0 ? source.length : end + 1;
  }
  return {text: source.slice(from, to), from, to, kind: 'symbol'};
}

function readCallContext(
  tokens: readonly Token[],
  offset: number
): {call: Call | undefined; current: Token | undefined; before: readonly Token[]} {
  const stack: Frame[] = [];
  const before: Token[] = [];
  const current = readCurrentToken(tokens, offset);
  const next = readPrefixFrames(tokens, offset, current, stack, before);
  const frame = stack.at(-1);
  if (frame === undefined) {
    return {call: undefined, current, before};
  }
  const call = {frame, argument: frame.args.length - 1};
  const prefix = before.slice();
  if (frame.isTarget) {
    readRemainingFrame(tokens, next, stack, before);
  }
  return {call, current, before: prefix};
}

function readCurrentToken(tokens: readonly Token[], offset: number): Token | undefined {
  let previous: Token | undefined;
  for (const token of tokens) {
    if (token.from > offset) {
      break;
    }
    if (token.kind === 'symbol') {
      continue;
    }
    if (offset < token.to) {
      return token;
    }
    if (offset === token.to) {
      previous = token;
    }
  }
  return previous;
}

/** @sideEffect Fills the local frames and namespace history up to the cursor. */
function readPrefixFrames(
  tokens: readonly Token[],
  offset: number,
  current: Token | undefined,
  stack: Frame[],
  before: Token[]
): number {
  let index = 0;
  for (; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.from >= offset || (token === current && token.to > offset)) {
      break;
    }
    if (token.kind !== 'comment') {
      advanceFrames(stack, before, token);
      rememberToken(before, token);
    }
  }
  return index;
}

/**
 * Later named arguments reserve formal slots before R binds any positional argument.
 * @sideEffect Completes the local enclosing frame.
 */
function readRemainingFrame(tokens: readonly Token[], start: number, stack: Frame[], before: Token[]): void {
  const depth = stack.length;
  for (let index = start; index < tokens.length && stack.length >= depth; index++) {
    const token = tokens[index];
    if (token.kind !== 'comment') {
      advanceFrames(stack, before, token);
      rememberToken(before, token);
    }
  }
}

/** @sideEffect Retains the local namespace lookbehind. */
function rememberToken(before: Token[], token: Token): void {
  before.push(token);
  if (before.length > NAMESPACE_CONTEXT_SIZE) {
    before.shift();
  }
}

/** @sideEffect Advances the local call frames and their arguments. */
function advanceFrames(stack: Frame[], before: readonly Token[], token: Token): void {
  if (Object.hasOwn(CLOSERS, token.text)) {
    appendToCurrentArgument(stack, token);
    stack.push({isTarget: checkIsTableCall(before, token), open: token.text, args: [[]]});
    return;
  }
  const frame = stack.at(-1);
  if (checkIsClosingDelimiter(token.text)) {
    if (frame !== undefined && CLOSERS[frame.open] === token.text) {
      stack.pop();
    }
    appendToCurrentArgument(stack, token);
    return;
  }
  if (frame === undefined) {
    return;
  }
  if (token.text === ',') {
    frame.args.push([]);
    return;
  }
  frame.args[frame.args.length - 1].push(token);
}

/** @sideEffect Appends a token to the local current argument. */
function appendToCurrentArgument(stack: readonly Frame[], token: Token): void {
  const frame = stack.at(-1);
  if (frame !== undefined) {
    frame.args[frame.args.length - 1].push(token);
  }
}

function checkIsTableCall(before: readonly Token[], token: Token): boolean {
  return (
    token.text === '(' &&
    before.at(-1)?.text === TABLE.label &&
    checkIsTableNamespace(before, before.length - 1)
  );
}

function checkIsClosingDelimiter(text: string): boolean {
  return text === ')' || text === ']' || text === '}';
}

function checkIsOpaqueToken(token: Token | undefined): boolean {
  if (token === undefined) {
    return false;
  }
  if (token.kind === 'comment') {
    return true;
  }
  return token.kind === 'string' && (token.text[0] === '`' || /^[rR]"/.test(token.text));
}

function readHelperCompletions(
  source: string,
  offset: number,
  current: Token | undefined,
  before: readonly Token[]
): CellCompletions | undefined {
  if (current !== undefined && current.kind !== 'name') {
    return undefined;
  }
  const isIncluded = current !== undefined && before.at(-1) === current;
  const end = before.length - (isIncluded ? 1 : 0);
  if (!checkIsTableNamespace(before, end)) {
    return undefined;
  }
  const from = current === undefined ? offset : current.from;
  const to = current === undefined ? offset : current.to;
  return createCompletions(source, from, from, to, HELPERS, 'plain');
}

function readModeCompletions(
  source: string,
  offset: number,
  call: Call,
  current: Token | undefined
): CellCompletions | undefined {
  const argument = call.frame.args[call.argument];
  if (!checkIsModeValue(source, offset, argument, current)) {
    return undefined;
  }
  if (readActiveParameter(call) !== SELECT_PARAMETER) {
    return undefined;
  }
  const editFrom = current === undefined ? offset : current.from;
  const from = Math.min(offset, current?.kind === 'string' ? editFrom + 1 : editFrom);
  return createCompletions(source, from, editFrom, readValueEnd(current, offset), MODES, 'value');
}

function checkIsModeValue(
  source: string,
  offset: number,
  argument: readonly Token[],
  current: Token | undefined
): boolean {
  const isNamed = checkIsNamedArgument(argument);
  const value = argument[isNamed ? 2 : 0];
  if (value !== undefined && value !== current) {
    return false;
  }
  if (current === undefined) {
    return isNamed;
  }
  if (current.kind === 'string') {
    return true;
  }
  if (current.kind !== 'name') {
    return false;
  }
  const prefix = source.slice(current.from, offset);
  return isNamed || MODES.some(mode => mode.label.startsWith(prefix));
}

function readValueEnd(token: Token | undefined, offset: number): number {
  if (token === undefined) {
    return offset;
  }
  if (token.kind === 'string' && token.hasClosingQuote !== true) {
    return offset;
  }
  return token.to;
}

function readParameterCompletions(
  source: string,
  offset: number,
  call: Call,
  current: Token | undefined
): CellCompletions | undefined {
  const argument = call.frame.args[call.argument];
  if (!checkIsParameterSlot(argument, current)) {
    return undefined;
  }
  const used = readUsedParameters(call);
  const from = current === undefined ? offset : current.from;
  const to = current === undefined ? offset : current.to;
  const parameters = PARAMETERS.filter(entry => !used.has(entry.label));
  const mode = checkIsNamedArgument(argument) ? 'parameter-name' : 'parameter';
  return createCompletions(source, from, from, to, parameters, mode);
}

function checkIsParameterSlot(argument: readonly Token[], current: Token | undefined): boolean {
  if (current !== undefined && current.kind !== 'name') {
    return false;
  }
  return argument.length === 0 || argument[0] === current;
}

function checkIsNamedArgument(argument: readonly Token[]): boolean {
  return argument[0]?.kind === 'name' && argument[1]?.text === '=';
}

function readActiveParameter(call: Call): number | undefined {
  const argument = call.frame.args[call.argument];
  if (checkIsNamedArgument(argument)) {
    return readMatchedParameter(argument[0].text);
  }
  const used = readUsedParameters(call);
  const index = PARAMETERS.findIndex(parameter => !used.has(parameter.label));
  return index < 0 ? undefined : index;
}

function readUsedParameters(call: Call): ReadonlySet<string> {
  const used = readNamedParameters(call);
  let positional = 0;
  for (let index = 0; index < call.argument; index++) {
    if (!checkIsNamedArgument(call.frame.args[index])) {
      positional++;
    }
  }
  for (const parameter of PARAMETERS) {
    if (positional === 0) {
      break;
    }
    if (!used.has(parameter.label)) {
      used.add(parameter.label);
      positional--;
    }
  }
  return used;
}

function readNamedParameters(call: Call): Set<string> {
  const used = new Set<string>();
  for (let index = 0; index < call.frame.args.length; index++) {
    if (index === call.argument) {
      continue;
    }
    const argument = call.frame.args[index];
    if (!checkIsNamedArgument(argument)) {
      continue;
    }
    const parameter = readMatchedParameter(argument[0].text);
    if (parameter !== undefined) {
      used.add(PARAMETERS[parameter].label);
    }
  }
  return used;
}

function readMatchedParameter(name: string): number | undefined {
  const exact = PARAMETERS.findIndex(parameter => parameter.label === name);
  if (exact >= 0) {
    return exact;
  }
  let matched: number | undefined;
  for (let index = 0; index < PARAMETERS.length; index++) {
    if (!PARAMETERS[index].label.startsWith(name)) {
      continue;
    }
    if (matched !== undefined) {
      return undefined;
    }
    matched = index;
  }
  return matched;
}

function checkIsTableNamespace(tokens: readonly Token[], end: number): boolean {
  return (
    tokens[end - 2]?.text === 'typerion' &&
    tokens[end - 1]?.text === '::' &&
    tokens[end - 3]?.text !== '::' &&
    tokens[end - 3]?.text !== ':::'
  );
}

function createCompletions(
  source: string,
  from: number,
  editFrom: number,
  editTo: number,
  entries: readonly Entry[],
  mode: 'plain' | 'parameter' | 'parameter-name' | 'value'
): CellCompletions {
  return {
    cellSource: source,
    from,
    isIncomplete: true,
    items: entries.map((entry, index) => {
      const insert = mode === 'parameter' ? `${entry.label} = ` : entry.label;
      const value = mode === 'value' && entry.label !== 'NULL' ? `"${insert}"` : insert;
      return {
        label: entry.label,
        labelDetail: undefined,
        source: undefined,
        kind: entry.kind,
        detail: entry.detail,
        sortText: String(index),
        edit: {from: editFrom, to: editTo, insert: value},
        item: {label: entry.label, data: {provider: 'r-table', mode}}
      };
    })
  };
}
