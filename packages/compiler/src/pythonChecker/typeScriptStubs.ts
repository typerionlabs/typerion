/*
 * The Python view of a TypeScript module: a stub that types each name it exports as Python receives it,
 * read from the declarations TypeScript writes for it (`.d.ts`). A name is code, left out of the stub,
 * only when its type is certainly a function or a class, as the check's `$IsCode` refusal decides. Any
 * other type with no clean Python form is `Any`, never a guess.
 *
 * The PoC also counted a union with any function in it, a promise, a weak map or set, an element, a
 * symbol, and a map or set Python can't hold as code. Here those are data the run judges, so each is
 * `Any`, and the stub never leaves out a name the check lets Python import.
 */

import type {TypeScriptStub} from '#/types/python.ts';

/*
 * Types.
 */

type TypeNode =
  | {readonly kind: 'keyword'; readonly name: string}
  | {readonly kind: 'literal'; readonly value: string | number | boolean}
  | {readonly kind: 'array'; readonly element: TypeNode}
  | {readonly kind: 'tuple'; readonly elements: readonly TypeNode[]}
  | {
      readonly kind: 'object';
      readonly members: readonly Member[];
      readonly index: TypeNode | undefined;
      /** Whether it has a call or construct signature, which makes a value of it callable. */
      readonly isCallable: boolean;
    }
  | {
      readonly kind: 'reference';
      readonly name: string;
      readonly args: readonly TypeNode[];
      /** The module an `import("…")` type names it from, else `undefined` for a name in scope. */
      readonly module: string | undefined;
    }
  /** `typeof name`, the type of a value in scope. */
  | {readonly kind: 'query'; readonly name: string}
  | {readonly kind: 'union'; readonly types: readonly TypeNode[]}
  | {readonly kind: 'intersection'; readonly types: readonly TypeNode[]}
  | {readonly kind: 'function'}
  | {readonly kind: 'unknown'};

type Member = {readonly name: string; readonly isOptional: boolean; readonly type: TypeNode};

/**
 * What a declaration file says: its exported values, every variable's type, its local types by name,
 * its functions and classes, and the names it imports from other modules. `specifier` is the module it
 * declares, or empty for the module a stub is for.
 */
type Declarations = {
  readonly specifier: string;
  readonly values: ReadonlyMap<string, TypeNode>;
  readonly variables: ReadonlyMap<string, TypeNode>;
  readonly code: readonly string[];
  readonly aliases: ReadonlyMap<string, TypeNode>;
  readonly functions: ReadonlySet<string>;
  readonly classes: ReadonlySet<string>;
  readonly imports: ReadonlyMap<string, ImportedName>;
  /** Names it exports from another module, `export {a as b} from 'm'`, by the name it exports. */
  readonly reexports: ReadonlyMap<string, ImportedName>;
  /** The modules it exports everything of, `export * from 'm'`. */
  readonly starExports: readonly string[];
};

/** A name a declaration file imports: the module, and the name the module exports it as. */
type ImportedName = {readonly module: string; readonly name: string};

type StringLiteralNode = Extract<TypeNode, {kind: 'literal'}> & {readonly value: string};

/** A translated type, or code, which can't cross. */
type Translation =
  | {
      readonly kind: 'type';
      readonly text: string;
      readonly stringLiterals?: readonly StringLiteralNode[];
    }
  | {readonly kind: 'code'};

/** A name a module exports, as its own module reads it: a value with its type, or code. */
type ExportedName =
  | {readonly kind: 'value'; readonly type: TypeNode; readonly declarations: Declarations}
  | {readonly kind: 'code'};

/**
 * The typed dicts a stub declares, in order, the names they took, each type's translation by module and
 * name, so a type used twice is declared once, and a way to read another module's declarations.
 */
type DictWriter = {
  readonly lines: string[];
  readonly taken: Set<string>;
  readonly aliases: Map<string, Translation>;
  readonly readModule: (specifier: string) => Declarations | undefined;
  readonly specialTypes: ReadonlyMap<string, string>;
};

/** How a type translates in place: through its own module's names, at its depth. */
type Translator = (inner: TypeNode, context: string) => Translation;

type Cursor = {readonly tokens: readonly string[]; index: number};

/** What `readDeclarations` gathers as it reads, statement by statement. */
type DeclarationsDraft = {
  readonly values: Map<string, TypeNode>;
  readonly locals: Map<string, TypeNode>;
  readonly aliases: Map<string, TypeNode>;
  readonly functions: Set<string>;
  readonly classes: Set<string>;
  readonly code: string[];
  readonly exported: Map<string, string>;
  readonly reexports: Map<string, ImportedName>;
  readonly starExports: string[];
  readonly imports: Map<string, ImportedName>;
};

/*
 * Constants.
 */

const TOKEN_PATTERN =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|=>|\.\.\.|0[xXbBoO][\da-fA-F_]+n?|\d[\d_.eE+-]*n?|[A-Za-z_$][\w$]*|[^\s]/g;

const ANY: Translation = {kind: 'type', text: 'Any'};
const CODE: Translation = {kind: 'code'};

const KEYWORD_TYPES: Readonly<Record<string, string>> = {
  number: 'float',
  string: 'str',
  boolean: 'bool',
  bigint: 'int',
  null: 'None',
  undefined: 'None',
  void: 'None',
  object: 'dict[str, Any]'
};

/** Keywords with no Python form, each `Any`. */
const OPAQUE_KEYWORDS: ReadonlySet<string> = new Set(['any', 'unknown', 'never', 'symbol']);

/** A signal crosses as its value, as a control's does, and a read-only view is its type. */
const VALUE_REFERENCES: ReadonlySet<string> = new Set(['Signal', 'StateSignal', 'Readonly']);

const ARRAY_REFERENCES: ReadonlySet<string> = new Set(['Array', 'ReadonlyArray']);
const MAP_REFERENCES: ReadonlySet<string> = new Set(['Map', 'ReadonlyMap']);
const SET_REFERENCES: ReadonlySet<string> = new Set(['Set', 'ReadonlySet']);

/** Keys and elements a Python dict and set can hold as they arrive. */
const PLAIN_KEY_TYPES: ReadonlySet<string> = new Set(['str', 'float', 'int', 'bool']);

const PYTHON_IDENTIFIER = /^[A-Za-z_]\w*$/;

/** The inside of a `Literal[…]` of JSON strings only, as `translateLiteral` writes them. */
const STRING_LITERALS_PATTERN = /^"(?:[^"\\]|\\.)*"(?:, "(?:[^"\\]|\\.)*")*$/;

const PYTHON_KEYWORDS: ReadonlySet<string> = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield'
]);

/** The names the stub's header binds, which no typed dict it declares may take. */
const HEADER_NAMES: readonly string[] = ['datetime', 'Any', 'Literal', 'NotRequired', 'TypedDict'];

const HEADER = ['import datetime', 'from typing import Any, Literal, NotRequired, TypedDict', ''];

/** Deeper than this, a type is `Any`, which also ends a type that refers to itself. */
const MAX_DEPTH = 8;

/** Python's `Literal` holds whole numbers, and a number past this one may not arrive whole. */
const MAX_LITERAL_INTEGER = Number.MAX_SAFE_INTEGER;

/** Larger value enums exhaust WebKit workers' native stack during mixed dictionary inference. */
const MAX_STRING_LITERAL_MEMBERS = 64;

/** The words that start a statement declaring a name, by what it declares. */
const VARIABLE_WORDS: ReadonlySet<string> = new Set(['const', 'let', 'var']);
const CODE_WORDS: ReadonlySet<string> = new Set(['function', 'class', 'abstract']);
const TYPE_WORDS: ReadonlySet<string> = new Set(['type', 'interface']);
const NAMESPACE_WORDS: ReadonlySet<string> = new Set(['enum', 'namespace', 'module']);

/** The tokens after `export` that start an export list, `export {…}` or `export * from 'm'`. */
const EXPORT_LIST_WORDS: ReadonlySet<string> = new Set(['{', '*']);

/** The tokens that start a generic or constructor function type. */
const FUNCTION_TYPE_STARTS: ReadonlySet<string> = new Set(['<', 'new', 'abstract']);

/** Type operators whose result is out of reach here. */
const TYPE_OPERATORS: ReadonlySet<string> = new Set(['keyof', 'unique', 'infer']);

const STATEMENT_OPENERS: ReadonlySet<string> = new Set(['{', '(', '[']);
const STATEMENT_CLOSERS: ReadonlySet<string> = new Set(['}', ')', ']']);

/** A member's type arguments nest too, so its brackets count angle brackets. */
const MEMBER_OPENERS: ReadonlySet<string> = new Set([...STATEMENT_OPENERS, '<']);
const MEMBER_CLOSERS: ReadonlySet<string> = new Set([...STATEMENT_CLOSERS, '>']);
const MEMBER_ENDS: ReadonlySet<string> = new Set([';', '}']);

/*
 * Helpers.
 */

/**
 * The Python stub of a TypeScript module, from the declarations TypeScript writes for it. A type or
 * value it reads from another module, such as `cell:fetch`, comes from `readModuleDeclarations`, that
 * module's declarations by its specifier.
 */
export function computeTypeScriptStub(
  declarations: string,
  readModuleDeclarations: (specifier: string) => string | undefined
): TypeScriptStub {
  const {definitions, values, code} = resolveTypeScriptStub(declarations, readModuleDeclarations);
  const lines = [...values].flatMap(([name, type]) => (checkIsPythonName(name) ? [`${name}: ${type}`] : []));
  return {stub: [...HEADER, ...definitions, ...lines, ''].join('\n'), code};
}

/** Resolves all exported names before applying a consumer language's identifier rules. */
export function resolveTypeScriptStub(
  declarations: string,
  readModuleDeclarations: (specifier: string) => string | undefined,
  specialTypes: ReadonlyMap<string, string> = new Map()
): {
  readonly definitions: readonly string[];
  readonly values: ReadonlyMap<string, string>;
  readonly code: readonly string[];
} {
  const modules = new Map<string, Declarations | undefined>();
  const readModule = (specifier: string): Declarations | undefined => {
    if (!modules.has(specifier)) {
      const text = readModuleDeclarations(specifier);
      modules.set(specifier, text === undefined ? undefined : readDeclarations(text, specifier));
    }
    return modules.get(specifier);
  };
  const exported = listExports(readDeclarations(declarations, ''), readModule, 0);
  const writer: DictWriter = {
    lines: [],
    taken: new Set([...HEADER_NAMES, ...exported.keys()]),
    aliases: new Map(),
    readModule,
    specialTypes
  };
  const entries = [...exported].map(([name, found]) => ({
    name,
    translation:
      found.kind === 'code'
        ? CODE
        : translateType(found.type, found.declarations, writer, toPascalCase(name), 0)
  }));
  const code = entries.flatMap(entry => (entry.translation.kind === 'code' ? [entry.name] : []));
  const values = new Map(
    entries.flatMap(entry =>
      entry.translation.kind === 'type' ? [[entry.name, entry.translation.text] as const] : []
    )
  );
  return {definitions: writer.lines, values, code};
}

/**
 * Every name a module exports, as its own module reads it: its values and code, what it re-exports by
 * name, and everything of each module it exports whole, which never includes a default export. A later
 * entry wins, so a module's own names win over what it exports from another.
 */
function listExports(
  module: Declarations,
  readModule: (specifier: string) => Declarations | undefined,
  depth: number
): ReadonlyMap<string, ExportedName> {
  if (depth > MAX_DEPTH) {
    return new Map();
  }
  return new Map<string, ExportedName>([
    ...module.starExports.flatMap(specifier => listStarExports(specifier, readModule, depth)),
    ...[...module.reexports].flatMap(([name, source]) => {
      const found = findExport(source, readModule, depth + 1);
      return found === undefined ? [] : [[name, found] as const];
    }),
    ...module.code.map(name => [name, {kind: 'code'}] as const),
    ...[...module.values].map(([name, type]) => [name, {kind: 'value', type, declarations: module}] as const)
  ]);
}

/** What `export * from 'm'` exports: every name of `m` but its default. */
function listStarExports(
  specifier: string,
  readModule: (specifier: string) => Declarations | undefined,
  depth: number
): readonly (readonly [string, ExportedName])[] {
  const star = readModule(specifier);
  if (star === undefined) {
    return [];
  }
  return [...listExports(star, readModule, depth + 1)].filter(([name]) => name !== 'default');
}

/** A name another module exports, followed through what it re-exports, or `undefined` for a type. */
function findExport(
  source: ImportedName,
  readModule: (specifier: string) => Declarations | undefined,
  depth: number
): ExportedName | undefined {
  const module = depth > MAX_DEPTH ? undefined : readModule(source.module);
  return module === undefined ? undefined : listExports(module, readModule, depth).get(source.name);
}

function readDeclarations(text: string, specifier: string): Declarations {
  const cursor: Cursor = {tokens: tokenize(text), index: 0};
  const draft: DeclarationsDraft = {
    values: new Map(),
    locals: new Map(),
    aliases: new Map(),
    functions: new Set(),
    classes: new Set(),
    code: [],
    exported: new Map(),
    reexports: new Map(),
    starExports: [],
    imports: new Map()
  };
  for (; cursor.index < cursor.tokens.length;) {
    readStatement(cursor, draft);
  }
  for (const [local, name] of draft.exported) {
    const type = draft.locals.get(local);
    if (type !== undefined) {
      draft.values.set(name, type);
    } else if (draft.functions.has(local) || draft.classes.has(local)) {
      draft.code.push(name);
    }
  }
  return {
    specifier,
    values: draft.values,
    variables: new Map([...draft.locals, ...draft.values]),
    code: [...new Set(draft.code)],
    aliases: draft.aliases,
    functions: draft.functions,
    classes: draft.classes,
    imports: draft.imports,
    reexports: draft.reexports,
    starExports: draft.starExports
  };
}

/** @sideEffect Reads one top-level statement from `cursor` into `draft`. */
function readStatement(cursor: Cursor, draft: DeclarationsDraft): void {
  const visibility = take(cursor, 'export') ? 'exported' : 'local';
  take(cursor, 'declare');
  const word = peek(cursor) ?? '';
  if (readDeclaration(cursor, draft, word, visibility) === 'read') {
    return;
  }
  if (visibility === 'exported' && EXPORT_LIST_WORDS.has(word)) {
    readExportStatement(cursor, draft);
    return;
  }
  if (visibility === 'local' && word === 'import') {
    cursor.index += 1;
    readImports(cursor, draft.imports);
  }
  skipStatement(cursor);
}

/**
 * A statement that declares a name, which `word` starts, or `skipped` for any other.
 * @sideEffect Reads the declaration from `cursor` into `draft`.
 */
function readDeclaration(
  cursor: Cursor,
  draft: DeclarationsDraft,
  word: string,
  visibility: 'exported' | 'local'
): 'read' | 'skipped' {
  const variables = visibility === 'exported' ? draft.values : draft.locals;
  if (VARIABLE_WORDS.has(word)) {
    cursor.index += 1;
    readVariables(cursor, variables);
    return 'read';
  }
  if (CODE_WORDS.has(word)) {
    readCodeDeclaration(cursor, draft, visibility);
    return 'read';
  }
  if (TYPE_WORDS.has(word)) {
    readTypeDeclaration(cursor, draft.aliases);
    return 'read';
  }
  if (!NAMESPACE_WORDS.has(word)) {
    return 'skipped';
  }
  // An enum or namespace is an object of values, with no clean Python form.
  cursor.index += 1;
  variables.set(next(cursor), {kind: 'unknown'});
  skipStatement(cursor);
  return 'read';
}

/** @sideEffect Reads a function or class declaration from `cursor` into `draft`. */
function readCodeDeclaration(
  cursor: Cursor,
  draft: DeclarationsDraft,
  visibility: 'exported' | 'local'
): void {
  take(cursor, 'abstract');
  const isFunction = next(cursor) === 'function';
  const name = next(cursor);
  (isFunction ? draft.functions : draft.classes).add(name);
  if (visibility === 'exported') {
    draft.code.push(name);
  }
  skipStatement(cursor);
}

/** @sideEffect Reads a `type` alias or an `interface` from `cursor` into `aliases`. */
function readTypeDeclaration(cursor: Cursor, aliases: Map<string, TypeNode>): void {
  const isInterface = next(cursor) === 'interface';
  const name = next(cursor);
  skipTypeParameters(cursor);
  if (!isInterface) {
    take(cursor, '=');
    aliases.set(name, readType(cursor));
    skipStatement(cursor);
    return;
  }
  const extendsOthers = take(cursor, 'extends');
  skipUntil(cursor, '{');
  cursor.index += 1;
  const body = readObject(cursor);
  // What it extends is out of reach here, but a call signature of its own still makes it callable.
  aliases.set(name, extendsOthers && body.kind === 'object' && !body.isCallable ? {kind: 'unknown'} : body);
}

/** @sideEffect Reads `export {…}`, `export {…} from 'm'` or `export * from 'm'` into `draft`. */
function readExportStatement(cursor: Cursor, draft: DeclarationsDraft): void {
  if (take(cursor, '*')) {
    // `export * as name from 'm'` exports a namespace, which has no clean Python form.
    if (take(cursor, 'as')) {
      draft.values.set(next(cursor), {kind: 'unknown'});
    } else if (take(cursor, 'from')) {
      draft.starExports.push(readString(next(cursor)));
    }
    skipStatement(cursor);
    return;
  }
  const listed = new Map<string, string>();
  readExportList(cursor, listed);
  if (take(cursor, 'from')) {
    const module = readString(next(cursor));
    for (const [local, name] of listed) {
      draft.reexports.set(name, {module, name: local});
    }
  } else {
    for (const [local, name] of listed) {
      draft.exported.set(local, name);
    }
  }
  skipStatement(cursor);
}

/**
 * `import {type A, B as C} from 'cell:x'`, each local name with the module and the name it exports.
 * @sideEffect Advances `cursor`, and writes into `into`.
 */
function readImports(cursor: Cursor, into: Map<string, ImportedName>): void {
  take(cursor, 'type');
  if (!take(cursor, '{')) {
    return;
  }
  const names: {readonly imported: string; readonly local: string}[] = [];
  for (; peek(cursor) !== '}' && peek(cursor) !== undefined;) {
    take(cursor, 'type');
    const imported = next(cursor);
    names.push({imported, local: take(cursor, 'as') ? next(cursor) : imported});
    take(cursor, ',');
  }
  take(cursor, '}');
  if (!take(cursor, 'from')) {
    return;
  }
  const module = readString(next(cursor));
  for (const {imported, local} of names) {
    into.set(local, {module, name: imported});
  }
}

/** @sideEffect Advances `cursor`, and writes into `into`. */
function readVariables(cursor: Cursor, into: Map<string, TypeNode>): void {
  for (;;) {
    const name = next(cursor);
    const type = take(cursor, ':') ? readType(cursor) : ({kind: 'unknown'} as const);
    if (take(cursor, '=')) {
      // A literal initializer, as `declare const a = 2` writes a constant's literal type.
      into.set(name, readLiteral(next(cursor)) ?? type);
    } else {
      into.set(name, type);
    }
    if (!take(cursor, ',')) {
      return;
    }
  }
}

/** @sideEffect Advances `cursor`, and writes into `into`. */
function readExportList(cursor: Cursor, into: Map<string, string>): void {
  take(cursor, '{');
  for (; peek(cursor) !== '}' && peek(cursor) !== undefined;) {
    take(cursor, 'type');
    const local = readPropertyName(next(cursor));
    into.set(local, take(cursor, 'as') ? readPropertyName(next(cursor)) : local);
    take(cursor, ',');
  }
  take(cursor, '}');
}

/** @sideEffect Advances `cursor`. */
function readType(cursor: Cursor): TypeNode {
  take(cursor, '|');
  const first = readIntersection(cursor);
  const rest: TypeNode[] = [];
  for (; take(cursor, '|');) {
    rest.push(readIntersection(cursor));
  }
  return rest.length === 0 ? first : {kind: 'union', types: [first, ...rest]};
}

/** @sideEffect Advances `cursor`. */
function readIntersection(cursor: Cursor): TypeNode {
  take(cursor, '&');
  const first = readPostfix(cursor);
  const rest: TypeNode[] = [];
  for (; take(cursor, '&');) {
    rest.push(readPostfix(cursor));
  }
  return rest.length === 0 ? first : {kind: 'intersection', types: [first, ...rest]};
}

/** @sideEffect Advances `cursor`. */
function readPostfix(cursor: Cursor): TypeNode {
  return readArraySuffixes(cursor, readPrimary(cursor));
}

/** @sideEffect Advances `cursor`. */
function readArraySuffixes(cursor: Cursor, base: TypeNode): TypeNode {
  if (peek(cursor) !== '[') {
    return base;
  }
  cursor.index += 1;
  if (take(cursor, ']')) {
    return readArraySuffixes(cursor, {kind: 'array', element: base});
  }
  // An indexed access, such as `Reading['city']`.
  readType(cursor);
  take(cursor, ']');
  return readArraySuffixes(cursor, {kind: 'unknown'});
}

/** @sideEffect Advances `cursor`. */
function readPrimary(cursor: Cursor): TypeNode {
  const token = next(cursor);
  if (FUNCTION_TYPE_STARTS.has(token)) {
    skipFunctionType(cursor);
    return {kind: 'function'};
  }
  if (TYPE_OPERATORS.has(token)) {
    readPostfix(cursor);
    return {kind: 'unknown'};
  }
  return readIntroducedType(cursor, token) ?? readNamedType(cursor, token);
}

/**
 * A type its first token introduces, such as `(`, `{` or `typeof`, or `undefined` for a name.
 * @sideEffect Advances `cursor`.
 */
function readIntroducedType(cursor: Cursor, token: string): TypeNode | undefined {
  switch (token) {
    case 'readonly':
      return readPostfix(cursor);
    case '(':
      return readParenthesized(cursor);
    case '{':
      return readObject(cursor);
    case '[':
      return readTuple(cursor);
    case '-':
      return readLiteral(`-${next(cursor)}`) ?? {kind: 'unknown'};
    case 'typeof':
      return readQuery(cursor);
    case 'import':
      return readImportType(cursor);
    default:
      return undefined;
  }
}

/**
 * A literal, a keyword, or a reference to a type by name.
 * @sideEffect Advances `cursor`.
 */
function readNamedType(cursor: Cursor, token: string): TypeNode {
  const literal = readLiteral(token);
  if (literal !== undefined) {
    return literal;
  }
  if (token.startsWith('`')) {
    return {kind: 'keyword', name: 'string'};
  }
  if (token in KEYWORD_TYPES || OPAQUE_KEYWORDS.has(token)) {
    return {kind: 'keyword', name: token};
  }
  return readReference(cursor, token);
}

/** @sideEffect Advances `cursor`. */
function readParenthesized(cursor: Cursor): TypeNode {
  const start = cursor.index;
  skipBalanced(cursor, '(', ')');
  if (peek(cursor) === '=>') {
    cursor.index += 1;
    readType(cursor);
    return {kind: 'function'};
  }
  cursor.index = start;
  const inner = readType(cursor);
  take(cursor, ')');
  return inner;
}

/**
 * An object type's members, its opening brace already taken. A method is a member whose value is code.
 * @sideEffect Advances `cursor`.
 */
function readObject(cursor: Cursor): TypeNode {
  const members: Member[] = [];
  const found: {index: TypeNode | undefined; isCallable: boolean} = {index: undefined, isCallable: false};
  for (; peek(cursor) !== '}' && peek(cursor) !== undefined;) {
    take(cursor, 'readonly');
    const token = next(cursor);
    if (token === '[') {
      // An index signature, `[key: string]: T`.
      skipUntil(cursor, ']');
      take(cursor, ']');
      take(cursor, ':');
      found.index = readType(cursor);
    } else if (token === '(' || token === '<' || token === 'new') {
      found.isCallable = true;
      if (token !== 'new') {
        // The signature's own bracket opens it, so the skip counts it.
        cursor.index -= 1;
      }
      skipMember(cursor);
    } else {
      members.push(readMember(cursor, token));
    }
    take(cursor, ';');
    take(cursor, ',');
  }
  take(cursor, '}');
  return {kind: 'object', members, index: found.index, isCallable: found.isCallable};
}

/**
 * A property, a method or an accessor, its first token already taken.
 * @sideEffect Advances `cursor`.
 */
function readMember(cursor: Cursor, token: string): Member {
  const isAccessor = (token === 'get' || token === 'set') && checkIsNameToken(peek(cursor));
  const name = readPropertyName(isAccessor ? next(cursor) : token);
  const isOptional = take(cursor, '?');
  if (isAccessor || peek(cursor) === '(' || peek(cursor) === '<') {
    skipMember(cursor);
    return {name, isOptional, type: isAccessor ? {kind: 'unknown'} : {kind: 'function'}};
  }
  take(cursor, ':');
  return {name, isOptional, type: readType(cursor)};
}

/** @sideEffect Advances `cursor`. */
function readTuple(cursor: Cursor): TypeNode {
  const elements: TypeNode[] = [];
  for (; peek(cursor) !== ']' && peek(cursor) !== undefined;) {
    take(cursor, '...');
    // A labelled element, `[x: number]`.
    if (cursor.tokens[cursor.index + 1] === ':' || cursor.tokens[cursor.index + 1] === '?') {
      cursor.index += 1;
      take(cursor, '?');
      take(cursor, ':');
    }
    elements.push(readType(cursor));
    take(cursor, '?');
    take(cursor, ',');
  }
  take(cursor, ']');
  return {kind: 'tuple', elements};
}

/**
 * `typeof name`, or for a qualified name, a type out of reach here.
 * @sideEffect Advances `cursor`.
 */
function readQuery(cursor: Cursor): TypeNode {
  const name = next(cursor);
  if (peek(cursor) !== '.') {
    return {kind: 'query', name};
  }
  for (; take(cursor, '.');) {
    next(cursor);
  }
  return {kind: 'unknown'};
}

/** @sideEffect Advances `cursor`. */
function readImportType(cursor: Cursor): TypeNode {
  take(cursor, '(');
  const module = readString(next(cursor));
  take(cursor, ')');
  const names: string[] = [];
  for (; take(cursor, '.');) {
    names.push(next(cursor));
  }
  const args = readTypeArguments(cursor);
  // A name in a namespace of the module, such as `import("x").a.B`, has no stub here.
  const [name] = names;
  return name === undefined || names.length > 1 ? {kind: 'unknown'} : {kind: 'reference', name, args, module};
}

/** @sideEffect Advances `cursor`. */
function readReference(cursor: Cursor, first: string): TypeNode {
  const names = [first];
  for (; take(cursor, '.');) {
    names.push(next(cursor));
  }
  const args = readTypeArguments(cursor);
  return names.length === 1 ? {kind: 'reference', name: first, args, module: undefined} : {kind: 'unknown'};
}

/** @sideEffect Advances `cursor`. */
function readTypeArguments(cursor: Cursor): readonly TypeNode[] {
  if (!take(cursor, '<')) {
    return [];
  }
  const args: TypeNode[] = [];
  for (; peek(cursor) !== '>' && peek(cursor) !== undefined;) {
    args.push(readType(cursor));
    take(cursor, ',');
  }
  take(cursor, '>');
  return args;
}

function readLiteral(token: string): TypeNode | undefined {
  if (token === 'true' || token === 'false') {
    return {kind: 'literal', value: token === 'true'};
  }
  if (/^-?\d/.test(token)) {
    if (token.endsWith('n')) {
      return {kind: 'keyword', name: 'bigint'};
    }
    const value = Number(token.replaceAll('_', ''));
    return Number.isNaN(value) ? undefined : {kind: 'literal', value};
  }
  if (token.startsWith('"') || token.startsWith("'")) {
    return {kind: 'literal', value: readString(token)};
  }
  return undefined;
}

function readPropertyName(token: string): string {
  return token.startsWith('"') || token.startsWith("'") ? readString(token) : token;
}

function readString(token: string): string {
  return token.slice(1, -1).replaceAll(/\\(.)/g, '$1');
}

/** @sideEffect May write typed dicts to `writer`. */
function translateType(
  type: TypeNode,
  declarations: Declarations,
  writer: DictWriter,
  context: string,
  depth: number
): Translation {
  if (depth > MAX_DEPTH || type.kind === 'unknown') {
    return ANY;
  }
  if (type.kind === 'function') {
    return CODE;
  }
  if (type.kind === 'reference') {
    return translateReference(type, declarations, writer, context, depth);
  }
  if (type.kind === 'query') {
    return translateQuery(type.name, declarations, writer, context, depth);
  }
  const translate: Translator = (inner, innerContext) =>
    translateType(inner, declarations, writer, innerContext, depth + 1);
  return translateShape(type, translate, writer, context);
}

/**
 * A type made of other types, or a keyword or literal, through `translate` for each type inside it.
 * @sideEffect May write typed dicts to `writer`.
 */
function translateShape(
  type: Exclude<TypeNode, {readonly kind: 'unknown' | 'function' | 'reference' | 'query'}>,
  translate: Translator,
  writer: DictWriter,
  context: string
): Translation {
  switch (type.kind) {
    case 'keyword':
      return {kind: 'type', text: KEYWORD_TYPES[type.name] ?? 'Any'};
    case 'literal':
      return translateLiteral(type.value);
    case 'array':
      return wrap('list', translate(type.element, context));
    case 'tuple':
      return wrap('list', translateUnion(type.elements, translate, context));
    case 'union':
      return translateUnion(type.types, translate, context);
    case 'intersection':
      return translateIntersection(type.types, translate, context);
    case 'object':
      return translateObject(type, translate, writer, context);
  }
}

/**
 * Calendar markers retain date-only semantics. Other data intersections have no native Python form.
 * @sideEffect `translate` may write typed dicts.
 */
function translateIntersection(
  types: readonly TypeNode[],
  translate: Translator,
  context: string
): Translation {
  const hasDate = types.some(part => part.kind === 'reference' && part.name === 'Date');
  const hasCalendarMarker = types.some(checkHasCalendarMarker);
  if (hasDate && hasCalendarMarker) {
    return {kind: 'type', text: 'datetime.date'};
  }
  return types.some(part => translate(part, context).kind === 'code') ? CODE : ANY;
}

function checkHasCalendarMarker(type: TypeNode): boolean {
  if (type.kind === 'reference' && type.name === 'Readonly' && type.args[0] !== undefined) {
    return checkHasCalendarMarker(type.args[0]);
  }
  return type.kind === 'object' && type.members.some(member => member.name === '__typerionCalendarDate');
}

function translateLiteral(value: string | number | boolean): Translation {
  if (typeof value === 'string') {
    return {kind: 'type', text: `Literal[${JSON.stringify(value)}]`};
  }
  if (typeof value === 'boolean') {
    return {kind: 'type', text: `Literal[${value ? 'True' : 'False'}]`};
  }
  // A whole number arrives as an int, which Python's `Literal` holds.
  return Number.isInteger(value) && Math.abs(value) <= MAX_LITERAL_INTEGER
    ? {kind: 'type', text: `Literal[${value}]`}
    : {kind: 'type', text: 'float'};
}

/**
 * A union is code only when every member is, as a function of several signatures is. A union with
 * data in it is data the run judges, so its code members, which Python can't type, make it `Any`.
 * @sideEffect `translate` may write typed dicts.
 */
function translateUnion(types: readonly TypeNode[], translate: Translator, context: string): Translation {
  if (
    types.length > MAX_STRING_LITERAL_MEMBERS &&
    types.every(
      (type): type is StringLiteralNode => type.kind === 'literal' && typeof type.value === 'string'
    )
  ) {
    return {kind: 'type', text: 'str', stringLiterals: types};
  }
  const parts = types.map((inner, index) =>
    translate(inner, types.length === 1 ? context : `${context}${index + 1}`)
  );
  if (parts.length > 0 && parts.every(part => part.kind === 'code')) {
    return CODE;
  }
  const texts = [...new Set(parts.map(readDataText))];
  if (texts.length === 0 || texts.includes('Any')) {
    return ANY;
  }
  return {kind: 'type', text: mergeLiterals(texts).join(' | ')};
}

/** `Literal["a"] | Literal["b"]` as `Literal["a", "b"]`, and `Literal[True] | Literal[False]` as `bool`. */
function mergeLiterals(texts: readonly string[]): readonly string[] {
  const literals = texts.flatMap(text => {
    const inner = /^Literal\[(.*)\]$/.exec(text)?.[1];
    return inner === undefined ? [] : [inner];
  });
  const others = texts.filter(text => !text.startsWith('Literal['));
  if (literals.includes('True') && literals.includes('False')) {
    const rest = literals.filter(literal => literal !== 'True' && literal !== 'False');
    const merged = rest.length === 0 ? [] : [`Literal[${rest.join(', ')}]`];
    return [...merged, 'bool', ...others];
  }
  return literals.length === 0 ? others : [`Literal[${literals.join(', ')}]`, ...others];
}

/**
 * An object type as a typed dict of its fields, or a dict for an index signature alone. One with a call
 * or construct signature is code. A field whose value is code, such as a method, is `Any`.
 * @sideEffect Writes a typed dict to `writer`.
 */
function translateObject(
  type: Extract<TypeNode, {kind: 'object'}>,
  translate: Translator,
  writer: DictWriter,
  context: string
): Translation {
  if (type.members.length === 1 && type.members[0]?.name === '__typerionTime') {
    return {kind: 'type', text: 'datetime.time'};
  }
  if (type.isCallable) {
    return CODE;
  }
  if (type.index !== undefined) {
    return type.members.length === 0 ? wrap('dict[str,', translate(type.index, context), ']') : ANY;
  }
  const name = claimName(writer, context);
  const entries = type.members.map(member => {
    const text = readDataText(translate(member.type, `${context}${toPascalCase(member.name)}`));
    // An optional field may be missing, and one set to undefined arrives as None.
    return {name: member.name, text: member.isOptional ? `NotRequired[${text} | None]` : text};
  });
  const isClassSyntax = entries.every(entry => checkIsPythonName(entry.name));
  const fields =
    entries.length === 0 ? ['    pass'] : entries.map(entry => `    ${entry.name}: ${entry.text}`);
  const lines = isClassSyntax
    ? [`class ${name}(TypedDict):`, ...fields]
    : [
        `${name} = TypedDict(${JSON.stringify(name)}, {${entries.map(entry => `${JSON.stringify(entry.name)}: ${entry.text}`).join(', ')}})`
      ];
  writer.lines.push(...lines, '');
  return {kind: 'type', text: name};
}

/** @sideEffect May write typed dicts to `writer`. */
function translateReference(
  type: Extract<TypeNode, {kind: 'reference'}>,
  declarations: Declarations,
  writer: DictWriter,
  context: string,
  depth: number
): Translation {
  if (
    type.module === undefined &&
    !declarations.classes.has(type.name) &&
    !declarations.aliases.has(type.name) &&
    !declarations.imports.has(type.name)
  ) {
    const special = writer.specialTypes.get(type.name);
    if (special !== undefined) {
      return {kind: 'type', text: special};
    }
  }
  const translate: Translator = (inner, innerContext) =>
    translateType(inner, declarations, writer, innerContext, depth + 1);
  const known = translateKnownReference(type, translate, writer, context);
  if (known !== undefined) {
    return known;
  }
  const imported =
    type.module === undefined ? declarations.imports.get(type.name) : {module: type.module, name: type.name};
  if (imported !== undefined) {
    return translateForeignType(imported, writer, context, depth);
  }
  return translateAlias(type.name, declarations, writer, depth);
}

/**
 * A reference to a type TypeScript's own library names, or `undefined` for any other.
 * @sideEffect May write typed dicts to `writer`.
 */
function translateKnownReference(
  type: Extract<TypeNode, {kind: 'reference'}>,
  translate: Translator,
  writer: DictWriter,
  context: string
): Translation | undefined {
  const [first, second] = type.args;
  const translateFirst = () => (first === undefined ? ANY : translate(first, context));
  if (VALUE_REFERENCES.has(type.name)) {
    // A signal or a read-only view of a function is an object, never itself callable.
    return {kind: 'type', text: readDataText(translateFirst())};
  }
  if (ARRAY_REFERENCES.has(type.name)) {
    return wrap('list', translateFirst());
  }
  if (type.name === 'Date') {
    return {kind: 'type', text: 'datetime.datetime'};
  }
  if (type.name === 'Uint8Array') {
    return {kind: 'type', text: 'bytes'};
  }
  if (type.name === 'Record') {
    return translateRecord(first, second, translate, writer, context);
  }
  if (MAP_REFERENCES.has(type.name)) {
    return translateMap(first, second, translate, context);
  }
  if (SET_REFERENCES.has(type.name)) {
    const element = readDataText(translateFirst());
    return {kind: 'type', text: checkIsPlainKey(element) ? `set[${element}]` : 'Any'};
  }
  return undefined;
}

/**
 * A type another module declares, read from its declarations, and else unknown here.
 * @sideEffect May write typed dicts to `writer`.
 */
function translateForeignType(
  imported: ImportedName,
  writer: DictWriter,
  context: string,
  depth: number
): Translation {
  const foreign = depth > MAX_DEPTH ? undefined : writer.readModule(imported.module);
  if (foreign === undefined) {
    return ANY;
  }
  const reexported = foreign.reexports.get(imported.name);
  if (reexported !== undefined && !foreign.aliases.has(imported.name)) {
    return translateForeignType(reexported, writer, context, depth + 1);
  }
  const reference = {kind: 'reference', name: imported.name, args: [], module: undefined} as const;
  return translateReference(reference, foreign, writer, context, depth + 1);
}

/**
 * A type alias or interface the module declares, translated once. A class's instance is an object of
 * its fields and methods, which has no clean Python form.
 * @sideEffect Caches the translation in `writer`, and may write typed dicts to it.
 */
function translateAlias(
  name: string,
  declarations: Declarations,
  writer: DictWriter,
  depth: number
): Translation {
  const alias = declarations.aliases.get(name);
  if (alias === undefined) {
    return ANY;
  }
  const key = `${declarations.specifier}#${name}`;
  const known = writer.aliases.get(key);
  if (known !== undefined) {
    return known;
  }
  // Held as Any while it translates, so a type that refers to itself ends there.
  writer.aliases.set(key, ANY);
  const translation = translateType(alias, declarations, writer, name, depth + 1);
  writer.aliases.set(key, translation);
  return translation;
}

/**
 * `typeof name`: a function or class is code, and a variable is its own type.
 * @sideEffect May write typed dicts to `writer`.
 */
function translateQuery(
  name: string,
  declarations: Declarations,
  writer: DictWriter,
  context: string,
  depth: number
): Translation {
  if (declarations.functions.has(name) || declarations.classes.has(name)) {
    return CODE;
  }
  const variable = declarations.variables.get(name);
  if (variable !== undefined) {
    return translateType(variable, declarations, writer, context, depth + 1);
  }
  const imported = declarations.imports.get(name);
  const found =
    imported === undefined || depth > MAX_DEPTH ? undefined : findExport(imported, writer.readModule, 0);
  if (found === undefined) {
    return ANY;
  }
  return found.kind === 'code'
    ? CODE
    : translateType(found.type, found.declarations, writer, context, depth + 1);
}

/**
 * A record's keys are an object's, so they arrive as strings. A record keyed by a union of strings has
 * exactly those keys, so it is a typed dict of them, and a misspelled key is an error in Python as in
 * TypeScript.
 * @sideEffect May write a typed dict to `writer`.
 */
function translateRecord(
  keyType: TypeNode | undefined,
  valueType: TypeNode | undefined,
  translate: Translator,
  writer: DictWriter,
  context: string
): Translation {
  const key = keyType === undefined ? ANY : translate(keyType, context);
  const value = readDataText(valueType === undefined ? ANY : translate(valueType, context));
  const keys = key.kind === 'type' ? readStringLiterals(key) : undefined;
  if (keys === undefined) {
    return {kind: 'type', text: `dict[str, ${value}]`};
  }
  const name = claimName(writer, context);
  const entries = keys.map(entry => `${JSON.stringify(entry)}: ${value}`).join(', ');
  writer.lines.push(`${name} = TypedDict(${JSON.stringify(name)}, {${entries}})`, '');
  return {kind: 'type', text: name};
}

/**
 * A map with plain keys as a dict. One whose keys Python can't hold as they arrive is `Any`.
 * @sideEffect `translate` may write typed dicts.
 */
function translateMap(
  keyType: TypeNode | undefined,
  valueType: TypeNode | undefined,
  translate: Translator,
  context: string
): Translation {
  const key = readDataText(keyType === undefined ? ANY : translate(keyType, context));
  const value = readDataText(valueType === undefined ? ANY : translate(valueType, context));
  return {kind: 'type', text: checkIsPlainKey(key) ? `dict[${key}, ${value}]` : 'Any'};
}

/** Finite record keys stay exact even when their value type is widened to `str`. */
function readStringLiterals(
  translation: Extract<Translation, {kind: 'type'}>
): readonly string[] | undefined {
  if (translation.stringLiterals !== undefined) {
    return translation.stringLiterals.map(literal => literal.value);
  }
  const inner = /^Literal\[(.*)\]$/.exec(translation.text)?.[1];
  if (inner === undefined || !STRING_LITERALS_PATTERN.test(inner)) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(`[${inner}]`);
  return Array.isArray(parsed) ? parsed.filter(entry => typeof entry === 'string') : undefined;
}

/** A translation where code can't be, inside data, as `Any`. */
function readDataText(translation: Translation): string {
  return translation.kind === 'type' ? translation.text : 'Any';
}

function checkIsPlainKey(text: string): boolean {
  return text.split(' | ').every(part => PLAIN_KEY_TYPES.has(part) || part.startsWith('Literal['));
}

function checkIsPythonName(name: string): boolean {
  return PYTHON_IDENTIFIER.test(name) && !PYTHON_KEYWORDS.has(name);
}

function checkIsNameToken(token: string | undefined): boolean {
  return token !== undefined && /^[A-Za-z_$"']/.test(token);
}

function wrap(outer: string, inner: Translation, close = ']'): Translation {
  const separator = outer.endsWith(',') ? ' ' : '[';
  return {kind: 'type', text: `${outer}${separator}${readDataText(inner)}${close}`};
}

/** @sideEffect Claims the name in `writer`. */
function claimName(writer: DictWriter, context: string): string {
  const base = context === '' ? 'Shape' : context;
  const name = [base, ...Array.from({length: 99}, (_, index) => `${base}${index + 2}`)].find(
    candidate => !writer.taken.has(candidate)
  );
  if (name === undefined) {
    throw new Error(`No free name for a typed dict like "${base}".`);
  }
  writer.taken.add(name);
  return name;
}

function toPascalCase(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(word => word !== '');
  const joined = words.map(word => `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}`).join('');
  return /^[A-Za-z_]/.test(joined) ? joined : `T${joined}`;
}

function tokenize(text: string): readonly string[] {
  return (text.match(TOKEN_PATTERN) ?? []).filter(
    token => !/^\s/.test(token) && !token.startsWith('//') && !token.startsWith('/*')
  );
}

function peek(cursor: Cursor): string | undefined {
  return cursor.tokens[cursor.index];
}

/** @sideEffect Advances `cursor`. */
function next(cursor: Cursor): string {
  const token = cursor.tokens[cursor.index] ?? '';
  cursor.index += 1;
  return token;
}

/** @sideEffect Advances `cursor` past `token` when it's next. */
function take(cursor: Cursor, token: string): boolean {
  if (cursor.tokens[cursor.index] !== token) {
    return false;
  }
  cursor.index += 1;
  return true;
}

/** @sideEffect Advances `cursor` to `token`. */
function skipUntil(cursor: Cursor, token: string): void {
  for (; peek(cursor) !== token && peek(cursor) !== undefined;) {
    cursor.index += 1;
  }
}

/**
 * Skips past a balanced `open` … `close`, the opening one already taken.
 * @sideEffect Advances `cursor`.
 */
function skipBalanced(cursor: Cursor, open: string, close: string): void {
  // `let` because the scan counts how deep it is as it goes.
  for (let depth = 1; depth > 0 && peek(cursor) !== undefined;) {
    const token = next(cursor);
    if (token === open) {
      depth += 1;
    } else if (token === close) {
      depth -= 1;
    }
  }
}

/** @sideEffect Advances `cursor` past `<…>`. */
function skipTypeParameters(cursor: Cursor): void {
  if (take(cursor, '<')) {
    skipBalanced(cursor, '<', '>');
  }
}

/** @sideEffect Advances `cursor` past a function type's parameters and its return type. */
function skipFunctionType(cursor: Cursor): void {
  skipUntil(cursor, '(');
  take(cursor, '(');
  skipBalanced(cursor, '(', ')');
  if (take(cursor, '=>')) {
    readType(cursor);
  }
}

/**
 * Skips a method or call signature in an object type, up to the semicolon that ends it.
 * @sideEffect Advances `cursor`.
 */
function skipMember(cursor: Cursor): void {
  // `let` because the scan counts how deep it is as it goes.
  for (let depth = 0; peek(cursor) !== undefined; cursor.index += 1) {
    const token = peek(cursor) ?? '';
    if (depth === 0 && MEMBER_ENDS.has(token)) {
      return;
    }
    depth += computeNesting(token, MEMBER_OPENERS, MEMBER_CLOSERS);
  }
}

/**
 * Skips to the end of a top-level statement: its closing semicolon or brace.
 * @sideEffect Advances `cursor`.
 */
function skipStatement(cursor: Cursor): void {
  // `let` because the scan counts how deep it is as it goes.
  for (let depth = 0; peek(cursor) !== undefined;) {
    const token = next(cursor);
    depth += computeNesting(token, STATEMENT_OPENERS, STATEMENT_CLOSERS);
    if (token === '}' && depth <= 0 && peek(cursor) !== ';') {
      return;
    }
    if (token === ';' && depth <= 0) {
      return;
    }
  }
}

/** How much deeper `token` takes a scan: one for an opener, back one for a closer. */
function computeNesting(token: string, openers: ReadonlySet<string>, closers: ReadonlySet<string>): number {
  if (openers.has(token)) {
    return 1;
  }
  return closers.has(token) ? -1 : 0;
}
