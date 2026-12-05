// Node recording tools load this entry without a source-alias resolver.
import {
  computeNativeNotebookPath,
  readNativeNotebookSpecifier
} from '@typerionlabs/format/native-notebook-specifier';
import type {Chunk, Expression, Node, Statement, StringLiteral, Token, parse as parseLua} from 'luaparse';

import type {NativeImportedName, NativeNotebookImport} from '#/cells/nativeNotebookImports.ts';
import type {SourceEdit} from '#/types/source.ts';

/*
 * Types.
 */

type LuaImportBinding = {readonly module: string; readonly name?: string};

type LuaExport = {readonly name: string; readonly from: number; readonly to: number};
type LuaParser = typeof parseLua;
type LuaRequire = {
  readonly module: string;
  readonly from: number;
  readonly to: number;
  readonly callFrom: number;
  readonly callTo: number;
};
type LuaTable = {readonly kind: 'table'; readonly names: Map<string, LuaExport>; isDynamic: boolean};
type LuaBinding = LuaTable | {readonly kind: 'text'; readonly text: string} | undefined;
type LuaBindings = Map<string, LuaBinding>;
type LuaSyntax = {
  readonly chunk: Chunk | undefined;
  readonly requires: readonly LuaRequire[];
  readonly importedNames: readonly NativeImportedName[];
};

/*
 * Constants.
 */

const LUA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LUA_KEYWORDS: ReadonlySet<string> = new Set(
  'and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(
    ' '
  )
);
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8', {fatal: true});
const MAX_LUA_BYTE = 255;
const MAX_UNICODE_POINT = 0x10ffff;
const SURROGATE_START = 0xd800;
const SURROGATE_END = 0xdfff;
const luaParser: {loaded: Promise<LuaParser> | undefined} = {loaded: undefined};
const LINE_FEED_BYTE = 10;
const LUA_STRING_PART =
  /[^\\]+|\\(?:z[ \t\n\r\v\f]*|\r\n?|\n\r?|x[\da-fA-F]{2}|u\{[\da-fA-F]+\}|\d{1,3}|.)/gu;
const ESCAPES: Readonly<Record<string, string>> = {
  a: '\x07',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\x0b',
  '\\': '\\',
  '"': '"',
  "'": "'",
  '\n': '\n'
};

/*
 * Helpers.
 */

/** Literal global `require` calls, excluding local shadows, comments and member calls. */
export async function listLuaImports(
  source: string
): Promise<readonly {readonly module: string; readonly from: number; readonly to: number}[]> {
  return (await readLuaSyntax(source)).requires.map(({module, from, to}) => ({module, from, to}));
}

/** Removes literal module loads from an effect scan while retaining dynamic calls and source lines. */
export async function blankLuaImports(source: string): Promise<string> {
  return (await readLuaSyntax(source)).requires.toReversed().reduce((text, {callFrom, callTo}) => {
    const blank = text.slice(callFrom, callTo).replace(/[^\r\n]/g, ' ');
    return text.slice(0, callFrom) + blank + text.slice(callTo);
  }, source);
}

export async function listLuaCellImports(source: string): Promise<readonly string[]> {
  return [
    ...new Set(
      (await listLuaImports(source)).flatMap(({module}) => {
        const match = /^cell\.([a-z][a-z0-9-]*)$/.exec(module);
        return match?.[1] === undefined ? [] : [match[1]];
      })
    )
  ];
}

export async function listLuaNotebookImports(source: string): Promise<readonly NativeNotebookImport[]> {
  return (await listLuaImports(source)).flatMap(({module: path, from, to}) => {
    const specifier = readNativeNotebookSpecifier(path);
    return specifier === undefined ? [] : [{specifier, path, from, to}];
  });
}

/** Names selected directly from a literal import. Whole-module imports name none here. */
export async function listLuaImportedNames(source: string): Promise<readonly NativeImportedName[]> {
  return (await readLuaSyntax(source)).importedNames;
}

/** Resolves a local table alias to the sibling export it reads, without executing the cell. */
export async function readLuaCellImportBinding(
  source: string,
  target: string
): Promise<{readonly cellName: string; readonly exportName: string} | undefined> {
  const bindings = new Map<string, LuaImportBinding>();
  await readLuaSyntax(source, bindings);
  const dot = target.indexOf('.');
  const binding = bindings.get(dot < 0 ? target : target.slice(0, dot));
  if (binding === undefined) {
    return undefined;
  }
  const name = dot < 0 ? binding.name : readLuaImportedField(binding, target.slice(dot + 1));
  return readLuaCellBinding(binding, name);
}

function readLuaImportedField(binding: LuaImportBinding, name: string): string | undefined {
  return binding.name === undefined && checkIsLuaName(name) ? name : undefined;
}

function readLuaCellBinding(
  binding: LuaImportBinding,
  name: string | undefined
): {readonly cellName: string; readonly exportName: string} | undefined {
  if (name === undefined || !binding.module.startsWith('cell.')) {
    return undefined;
  }
  return {cellName: binding.module.slice('cell.'.length), exportName: name};
}

/** Replaces only the module string's contents, retaining its quote delimiters. */
export async function renameLuaCellImports(
  source: string,
  oldName: string,
  newName: string
): Promise<readonly SourceEdit[]> {
  return (await listLuaImports(source)).flatMap(({module, from, to}) =>
    module === `cell.${oldName}` ? [{from, to, insert: `cell.${newName}`}] : []
  );
}

/** Semantic inference remains the checker's job. Unresolved return expressions stay dynamic. */
export async function readLuaExports(source: string): Promise<{
  readonly names: readonly string[];
  readonly isDynamic: boolean;
}> {
  const exported = await readExportTable(source);
  return {names: [...exported.names.keys()], isDynamic: exported.isDynamic};
}

export async function listLuaExports(source: string): Promise<readonly string[]> {
  return (await readLuaExports(source)).names;
}

export async function listLuaExportPositions(
  source: string
): Promise<readonly {readonly name: string; readonly from: number; readonly to: number}[]> {
  return [...(await readExportTable(source)).names.values()];
}

export function checkIsLuaName(name: string): boolean {
  return LUA_IDENTIFIER.test(name) && !LUA_KEYWORDS.has(name);
}

export function writeLuaCellImport(owner: string, name: string): string {
  const member = checkIsLuaName(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
  return `local ${name} = require("cell.${owner}")${member}`;
}

export function writeLuaNotebookImport(
  specifier: string,
  shares: {readonly values: readonly string[]}
): string {
  const path = computeNativeNotebookPath(specifier);
  return shares.values
    .filter(checkIsLuaName)
    .map(name => `local ${name} = require("${path}").${name}`)
    .join('\n');
}

export function writeLuaStarterImport(
  owner: string,
  shares: readonly {readonly name: string; readonly kind: 'value' | 'type'}[]
): string {
  return `${shares
    .filter(share => share.kind === 'value' && checkIsLuaName(share.name))
    .map(share => writeLuaCellImport(owner, share.name))
    .join('\n')}\n\n`;
}

export async function listLuaStarterShares(
  source: string
): Promise<readonly {readonly name: string; readonly kind: 'value'}[]> {
  return (await listLuaExports(source)).map(name => ({name, kind: 'value'}));
}

export function describeLuaShare(cellName: string, name: string): string {
  return `Return ${name} in the table at the end of ${cellName}.`;
}

/** @sideEffect Loads Lua syntax only for work that contains a Lua cell. */
export function loadLuaParser(): Promise<typeof parseLua> {
  return (luaParser.loaded ??= import('luaparse').then(module => module.parse));
}

async function readLuaSyntax(source: string, bindings?: Map<string, LuaImportBinding>): Promise<LuaSyntax> {
  const parse = await loadLuaParser();
  const requires: LuaRequire[] = [];
  const importedNames: NativeImportedName[] = [];
  const calls = new Map<Node, LuaRequire>();
  const visit = (node: Node): void => {
    const imported = readRequire(node);
    if (imported !== undefined) {
      calls.set(node, imported);
      requires.push(imported);
    }
    if (node.type !== 'MemberExpression' && node.type !== 'IndexExpression') {
      return;
    }
    const owner = calls.get(node.base);
    if (owner === undefined) {
      return;
    }
    const key = readMemberKey(node);
    const specifier = owner.module.startsWith('cell.')
      ? `cell:${owner.module.slice('cell.'.length)}`
      : readNativeNotebookSpecifier(owner.module);
    if (specifier !== undefined && key !== undefined) {
      importedNames.push({specifier, ...key});
    }
  };
  const onCreateNode =
    bindings === undefined
      ? visit
      : (node: Node): void => {
          visit(node);
          readLuaImportBindingNode(node, calls, bindings);
        };
  try {
    const chunk = parse(blankLuaAttributes(source, parse), {
      luaVersion: '5.3',
      encodingMode: 'none',
      scope: true,
      ranges: true,
      comments: false,
      onCreateNode
    });
    return {chunk, requires, importedNames};
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    // Complete calls before a syntax error still describe dependencies while the author types.
    return {chunk: undefined, requires, importedNames};
  }
}

function readLuaImportBindingNode(
  node: Node,
  calls: ReadonlyMap<Node, LuaRequire>,
  bindings: Map<string, LuaImportBinding>
): void {
  if (node.type !== 'LocalStatement' && node.type !== 'AssignmentStatement') {
    return;
  }
  for (let index = 0; index < node.variables.length; index++) {
    updateLuaImportBinding(node.variables[index], node.init[index], calls, bindings);
  }
}

function updateLuaImportBinding(
  variable: Expression,
  value: Expression | undefined,
  calls: ReadonlyMap<Node, LuaRequire>,
  bindings: Map<string, LuaImportBinding>
): void {
  if (variable.type !== 'Identifier') {
    return;
  }
  const binding = readLuaImportExpression(value, calls, bindings);
  if (binding === undefined) {
    bindings.delete(variable.name);
    return;
  }
  bindings.set(variable.name, binding);
}

function readLuaImportExpression(
  expression: Expression | undefined,
  calls: ReadonlyMap<Node, LuaRequire>,
  bindings: ReadonlyMap<string, LuaImportBinding>
): LuaImportBinding | undefined {
  if (expression === undefined) {
    return undefined;
  }
  return calls.get(expression) ?? readLuaAliasedImport(expression, calls, bindings);
}

function readLuaAliasedImport(
  expression: Expression,
  calls: ReadonlyMap<Node, LuaRequire>,
  bindings: ReadonlyMap<string, LuaImportBinding>
): LuaImportBinding | undefined {
  switch (expression.type) {
    case 'Identifier':
      return bindings.get(expression.name);
    case 'MemberExpression':
    case 'IndexExpression':
      return readLuaImportedMember(expression, calls, bindings);
    default:
      return undefined;
  }
}

function readLuaImportedMember(
  expression: Extract<Expression, {type: 'MemberExpression' | 'IndexExpression'}>,
  calls: ReadonlyMap<Node, LuaRequire>,
  bindings: ReadonlyMap<string, LuaImportBinding>
): LuaImportBinding | undefined {
  const base = readLuaImportExpression(expression.base, calls, bindings);
  if (base === undefined || base.name !== undefined) {
    return undefined;
  }
  const key = readMemberKey(expression);
  return key === undefined ? undefined : {module: base.module, name: key.name};
}

function readRequire(node: Node): LuaRequire | undefined {
  if (!isGlobalRequireCall(node)) {
    return undefined;
  }
  const argument = readCallArgument(node);
  if (argument?.type !== 'StringLiteral') {
    return undefined;
  }
  const key = readStringKey(argument);
  if (key === undefined) {
    return undefined;
  }
  const [callFrom, callTo] = readRange(node);
  return {module: key.name, from: key.from, to: key.to, callFrom, callTo};
}

function isGlobalRequireCall(
  node: Node
): node is Extract<Expression, {type: 'CallExpression' | 'StringCallExpression'}> {
  if (node.type !== 'CallExpression' && node.type !== 'StringCallExpression') {
    return false;
  }
  return (
    node.base.type === 'Identifier' &&
    node.base.name === 'require' &&
    (node.base as Node & {isLocal?: boolean}).isLocal === false
  );
}

function readCallArgument(
  node: Extract<Expression, {type: 'CallExpression' | 'StringCallExpression'}>
): Expression | undefined {
  if (node.type === 'StringCallExpression') {
    return node.argument;
  }
  return node.arguments.length === 1 ? node.arguments[0] : undefined;
}

/** Lua 5.4 adds local attributes to the 5.3 grammar. Only syntax discovery strips them. */
function blankLuaAttributes(source: string, parse: LuaParser): string {
  const tokens = readLuaTokens(source, parse);
  const edits = tokens.flatMap((token, index) =>
    token.value === 'local' && tokens[index + 1]?.value !== 'function'
      ? listLocalAttributes(source, tokens, index + 1)
      : []
  );
  return edits
    .toReversed()
    .reduce((text, {from, to, insert}) => text.slice(0, from) + insert + text.slice(to), source);
}

function readLuaTokens(source: string, parse: LuaParser): readonly Token[] {
  const tokens: Token[] = [];
  const parser = parse(source, {wait: true, luaVersion: '5.3', encodingMode: 'none', comments: false});
  try {
    for (let token = parser.lex(); token.value !== '<eof>'; token = parser.lex()) {
      tokens.push(token);
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    // The native Lua 5.4 checker owns syntax diagnostics, including incomplete literals.
  }
  return tokens;
}

function listLocalAttributes(source: string, tokens: readonly Token[], start: number): readonly SourceEdit[] {
  const edits: SourceEdit[] = [];
  let cursor = start;
  while (checkIsLuaName(tokens[cursor]?.value ?? '')) {
    cursor += 1;
    const attribute = readLocalAttribute(source, tokens, cursor);
    if (attribute !== undefined) {
      edits.push(attribute);
      cursor += 3;
    }
    if (tokens[cursor]?.value !== ',') {
      break;
    }
    cursor += 1;
  }
  return edits;
}

function readLocalAttribute(
  source: string,
  tokens: readonly Token[],
  cursor: number
): SourceEdit | undefined {
  const name = tokens[cursor + 1]?.value;
  const hasAttribute = name === 'const' || name === 'close';
  if (tokens[cursor]?.value !== '<' || !hasAttribute || tokens[cursor + 2]?.value !== '>') {
    return undefined;
  }
  const from = tokens[cursor]!.range[0];
  const to = tokens[cursor + 2]!.range[1];
  return {from, to, insert: source.slice(from, to).replace(/[^\r\n]/g, ' ')};
}

async function readExportTable(source: string): Promise<LuaTable> {
  const chunk = (await readLuaSyntax(source)).chunk;
  return chunk === undefined ? createLuaTable('dynamic') : readRootStatements(chunk.body);
}

function createLuaTable(shape: 'known' | 'dynamic'): LuaTable {
  return {kind: 'table', names: new Map(), isDynamic: shape === 'dynamic'};
}

function readRootStatements(statements: readonly Statement[]): LuaTable {
  const bindings: LuaBindings = new Map();
  for (const statement of statements) {
    const returned = readRootReturn(statement, bindings);
    if (returned !== undefined) {
      return returned;
    }
    applyRootStatement(statement, bindings);
  }
  return createLuaTable('known');
}

function readRootReturn(statement: Statement, bindings: LuaBindings): LuaTable | undefined {
  if (statement.type === 'ReturnStatement') {
    return readReturnedTable(statement.arguments, bindings);
  }
  if (statement.type === 'GotoStatement' || checkHasNestedReturn(statement)) {
    return createLuaTable('dynamic');
  }
  return undefined;
}

function readReturnedTable(argumentsList: readonly Expression[], bindings: LuaBindings): LuaTable {
  const returned = argumentsList.length === 1 ? readBinding(argumentsList[0], bindings) : undefined;
  return returned?.kind === 'table' ? returned : createLuaTable('dynamic');
}

/** @sideEffect Updates the chunk's candidate bindings. */
function applyRootStatement(statement: Statement, bindings: LuaBindings): void {
  switch (statement.type) {
    case 'LocalStatement':
    case 'AssignmentStatement':
      applyAssignment(statement, bindings);
      return;
    case 'FunctionDeclaration':
      applyFunction(statement, bindings);
      return;
    default:
      invalidateTables(bindings);
  }
}

/** @sideEffect Updates bindings and candidate module fields. */
function applyAssignment(
  statement: Extract<Statement, {type: 'LocalStatement' | 'AssignmentStatement'}>,
  bindings: LuaBindings
): void {
  const values = statement.init.map(value => readBinding(value, bindings));
  for (const [index, variable] of statement.variables.entries()) {
    if (variable.type === 'Identifier') {
      bindings.set(variable.name, values[index]);
    } else {
      writeMember(variable, statement.init[index], bindings);
    }
  }
}

/** @sideEffect Updates bindings and candidate module functions. */
function applyFunction(
  statement: Extract<Statement, {type: 'FunctionDeclaration'}>,
  bindings: LuaBindings
): void {
  if (statement.identifier?.type === 'Identifier') {
    bindings.set(statement.identifier.name, undefined);
  } else if (statement.identifier?.type === 'MemberExpression') {
    writeMember(statement.identifier, statement, bindings);
  }
}

/** @sideEffect Marks table shapes uncertain after control flow or calls. */
function invalidateTables(bindings: LuaBindings): void {
  for (const binding of bindings.values()) {
    if (binding?.kind === 'table') {
      binding.isDynamic = true;
    }
  }
}

function readBinding(expression: Expression | undefined, bindings: LuaBindings): LuaBinding {
  switch (expression?.type) {
    case 'Identifier':
      return bindings.get(expression.name);
    case 'StringLiteral': {
      const key = readStringKey(expression);
      return key === undefined ? undefined : {kind: 'text', text: key.name};
    }
    case 'TableConstructorExpression':
      return readTableBinding(expression, bindings);
    default:
      return undefined;
  }
}

function readTableBinding(
  expression: Extract<Expression, {type: 'TableConstructorExpression'}>,
  bindings: LuaBindings
): LuaTable {
  const table = createLuaTable('known');
  for (const field of expression.fields) {
    const key = readFieldKey(field, bindings);
    if (key === undefined) {
      table.isDynamic = true;
    } else if (field.value.type === 'NilLiteral') {
      table.names.delete(key.name);
    } else {
      table.names.set(key.name, key);
    }
  }
  return table;
}

function readFieldKey(
  field: Extract<Expression, {type: 'TableConstructorExpression'}>['fields'][number],
  bindings: LuaBindings
): LuaExport | undefined {
  if (field.type === 'TableKeyString') {
    return readIdentifierKey(field.key);
  }
  return field.type === 'TableKey' ? readExpressionKey(field.key, bindings) : undefined;
}

function writeMember(
  node: Extract<Expression, {type: 'MemberExpression' | 'IndexExpression'}>,
  value: Expression | undefined,
  bindings: LuaBindings
): void {
  const table = readBinding(node.base, bindings);
  if (table?.kind !== 'table') {
    return;
  }
  const key = readMemberKey(node, bindings);
  if (key === undefined) {
    table.isDynamic = true;
  } else if (value?.type === 'NilLiteral') {
    table.names.delete(key.name);
  } else {
    table.names.set(key.name, key);
  }
}

function readMemberKey(
  node: Extract<Expression, {type: 'MemberExpression' | 'IndexExpression'}>,
  bindings?: LuaBindings
): LuaExport | undefined {
  return node.type === 'MemberExpression'
    ? readIdentifierKey(node.identifier)
    : readExpressionKey(node.index, bindings);
}

function readIdentifierKey(node: Extract<Expression, {type: 'Identifier'}>): LuaExport {
  const [from, to] = readRange(node);
  return {name: node.name, from, to};
}

function readExpressionKey(node: Expression, bindings?: LuaBindings): LuaExport | undefined {
  if (node.type === 'StringLiteral') {
    return readStringKey(node);
  }
  if (node.type === 'Identifier') {
    const binding = bindings?.get(node.name);
    if (binding?.kind === 'text') {
      const [from, to] = readRange(node);
      return {name: binding.text, from, to};
    }
  }
  return undefined;
}

function checkHasNestedReturn(statement: Statement): boolean {
  if (statement.type === 'ReturnStatement') {
    return true;
  }
  if (statement.type === 'IfStatement') {
    return statement.clauses.some(clause => clause.body.some(checkHasNestedReturn));
  }
  if (
    statement.type === 'DoStatement' ||
    statement.type === 'WhileStatement' ||
    statement.type === 'RepeatStatement' ||
    statement.type === 'ForNumericStatement' ||
    statement.type === 'ForGenericStatement'
  ) {
    return statement.body.some(checkHasNestedReturn);
  }
  return false;
}

function readRange(node: Node): readonly [number, number] {
  const range = (node as Node & {range?: readonly [number, number]}).range;
  if (range === undefined) {
    throw new Error('Lua syntax discovery requires source ranges.');
  }
  return range;
}

function readStringKey(node: StringLiteral): LuaExport | undefined {
  const [start, end] = readRange(node);
  const opening = /^\[(=*)\[/.exec(node.raw);
  if (opening !== null) {
    const width = opening[0].length;
    return {
      name: node.raw
        .slice(width, -width)
        .replace(/\r\n|\n\r|\r/g, '\n')
        .replace(/^\n/, ''),
      from: start + width,
      to: end - width
    };
  }
  const name = decodeLuaString(node.raw.slice(1, -1));
  return name === undefined ? undefined : {name, from: start + 1, to: end - 1};
}

/** Lua decimal and hexadecimal escapes encode bytes, not Unicode code points. */
function decodeLuaString(raw: string): string | undefined {
  const bytes: number[] = [];
  for (const [text] of raw.matchAll(LUA_STRING_PART)) {
    const part = text.startsWith('\\') ? decodeLuaEscape(text) : UTF8_ENCODER.encode(text);
    if (part === undefined) {
      return undefined;
    }
    appendBytes(bytes, part);
  }
  try {
    return UTF8_DECODER.decode(Uint8Array.from(bytes));
  } catch {
    return undefined;
  }
}

function decodeLuaEscape(token: string): Uint8Array | readonly number[] | undefined {
  const escape = token.slice(1);
  const simple = ESCAPES[escape];
  if (simple !== undefined) {
    return UTF8_ENCODER.encode(simple);
  }
  if (escape.startsWith('u')) {
    return decodeUnicodeEscape(token);
  }
  if (escape.startsWith('x')) {
    return [Number.parseInt(escape.slice(1), 16)];
  }
  return decodeByteEscape(escape);
}

function decodeUnicodeEscape(token: string): Uint8Array | undefined {
  const point = Number.parseInt(token.slice(3, -1), 16);
  if (point > MAX_UNICODE_POINT) {
    return undefined;
  }
  if (point >= SURROGATE_START && point <= SURROGATE_END) {
    return undefined;
  }
  return UTF8_ENCODER.encode(String.fromCodePoint(point));
}

function decodeByteEscape(escape: string): readonly number[] | undefined {
  if (escape.startsWith('z')) {
    return [];
  }
  if (escape.startsWith('\r') || escape.startsWith('\n')) {
    return [LINE_FEED_BYTE];
  }
  const byte = Number(escape);
  return byte <= MAX_LUA_BYTE ? [byte] : undefined;
}

/** Appends without a function-argument limit. @sideEffect Mutates `bytes`. */
function appendBytes(bytes: number[], part: Iterable<number>): void {
  for (const byte of part) {
    bytes.push(byte);
  }
}
