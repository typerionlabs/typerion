import {parser} from '@lezer/javascript';
// The plain JavaScript build. WebKit runs the WebAssembly build wrongly now and then: a parse of a valid
// module fails at its last bracket, though the same text parses again at once.
import {parse} from 'es-module-lexer/js';

/*
 * Types.
 */

/** A module a TypeScript cell imports or re-exports, at its string literal's offsets, quotes included. */
export type TypeScriptImport = {
  readonly specifier: string;
  readonly from: number;
  readonly to: number;
  /** `import type` or `export type`, which TypeScript erases, so the cell reads nothing at run time. */
  readonly isTypeOnly: boolean;
};

/**
 * Where a TypeScript cell's export comes from: written in the cell, at the local name's UTF-16 span, or
 * taken by name from the module `specifier`.
 */
export type TypeScriptShare =
  | {readonly kind: 'written'; readonly from: number; readonly to: number}
  | {readonly kind: 'imported'; readonly specifier: string; readonly name: string};

type SyntaxNode = ReturnType<typeof typeScriptParser.parse>['topNode'];

/*
 * Constants.
 */

const typeScriptParser = parser.configure({dialect: 'ts jsx'});
const moduleOwnerNames: Record<string, true> = {
  DynamicImport: true,
  ImportType: true,
  ImportDeclaration: true,
  ExportDeclaration: true
};

/**
 * Every module a TypeScript cell imports or re-exports by a string literal, in source order, with an
 * import in a comment or a string left out. Returns `undefined` when a module specifier cannot be read.
 */
export function listTypeScriptImports(source: string): readonly TypeScriptImport[] | undefined {
  const lexed = lexModule(source)?.[0];
  if (lexed === undefined) {
    return parseTypeScriptImports(source);
  }
  const imports: TypeScriptImport[] = [];
  appendImports(imports, lexed, 0);
  return imports;
}

/** Whether the module declares a default, including anonymous values with no authored name token. */
export function checkHasTypeScriptDefaultExport(source: string): boolean {
  const lexed = lexModule(source);
  if (lexed !== undefined) {
    return lexed[1].some(checkIsDefaultExport);
  }
  const root = typeScriptParser.parse(source).topNode;
  for (let node = root.firstChild; node !== null; node = node.nextSibling) {
    if (node.name !== 'ExportDeclaration') {
      continue;
    }
    if (
      node.getChild('default') !== null ||
      lexModule(source.slice(node.from, node.to))?.[1].some(checkIsDefaultExport) === true
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Authored export-name tokens at UTF-16 offsets, with an exclusive end. A named default uses its
 * local identifier. Anonymous defaults have no identifier, and bare stars have no exported name.
 * `undefined` means the module lexer could not read the source, including unsupported JSX.
 */
export function listTypeScriptExportPositions(
  source: string
): ReadonlyMap<string, {readonly from: number; readonly to: number}> | undefined {
  const lexed = lexModule(source);
  if (lexed === undefined) {
    return undefined;
  }
  const positions = new Map<string, {readonly from: number; readonly to: number}>();
  for (const entry of lexed[1]) {
    if (entry.type === 'reexport-all') {
      continue;
    }
    const isDirectDefault = entry.type === 'direct' && entry.name === 'default';
    const from = isDirectDefault ? entry.localStart : entry.start;
    const to = isDirectDefault ? entry.localEnd : entry.end;
    if (from >= 0 && to > from && to <= source.length && !positions.has(entry.name)) {
      positions.set(entry.name, {from, to});
    }
  }
  return positions;
}

/**
 * Where a TypeScript cell's export `name` comes from: the one export that names it, or else each module
 * an `export *` passes on, any of which may hold it. Empty when the cell exports no such name, or when
 * the module lexer can't read the cell.
 */
export function listTypeScriptShares(source: string, name: string): readonly TypeScriptShare[] {
  const exports = lexModule(source)?.[1] ?? [];
  const named = exports.find(entry => entry.type !== 'reexport-all' && entry.name === name);
  // A namespace re-export, `export * as name`, names no one binding to follow.
  if (named?.type === 'reexport' && named.importName !== null) {
    return [{kind: 'imported', specifier: named.from, name: named.importName}];
  }
  if (named !== undefined) {
    return [{kind: 'written', ...readLocalSpan(named)}];
  }
  return exports.flatMap(entry =>
    entry.type === 'reexport-all' ? [{kind: 'imported', specifier: entry.from, name} as const] : []
  );
}

/*
 * Helpers.
 */

/** A direct export's local name, as `total` in `const total` or `q` in `export {q as r}`, else its own. */
function readLocalSpan(entry: ReturnType<typeof parse>[1][number]): {from: number; to: number} {
  if (entry.type === 'direct' && entry.localStart >= 0 && entry.localEnd > entry.localStart) {
    return {from: entry.localStart, to: entry.localEnd};
  }
  return {from: entry.start, to: entry.end};
}

function lexModule(source: string): ReturnType<typeof parse> | undefined {
  try {
    return parse(source);
  } catch {
    return undefined;
  }
}

function parseTypeScriptImports(source: string): readonly TypeScriptImport[] | undefined {
  const imports: TypeScriptImport[] = [];
  let hasUnreadModule = false;
  typeScriptParser.parse(source).iterate({
    enter(ref) {
      if (moduleOwnerNames[ref.name] !== true) {
        return;
      }
      const node = ref.node;
      if (!checkIsModuleOwner(node)) {
        return;
      }
      const lexed = lexImportOwner(source, node);
      if (lexed === undefined) {
        hasUnreadModule = true;
      } else {
        appendImports(imports, lexed, node.from, node.name === 'ImportType' ? 'type-only' : 'lexer');
      }
      return false;
    }
  });
  return hasUnreadModule ? undefined : imports;
}

function checkIsModuleOwner(node: SyntaxNode): boolean {
  if (node.name === 'DynamicImport' || node.name === 'ImportType') {
    return true;
  }
  return (
    node.getChild('String') !== null && (node.name !== 'ExportDeclaration' || node.getChild('from') !== null)
  );
}

function lexImportOwner(source: string, node: SyntaxNode): ReturnType<typeof parse>[0] | undefined {
  const lexed = lexModule(source.slice(node.from, node.to))?.[0];
  return lexed === undefined && findHasParserError(node) ? [] : lexed;
}

/** @sideEffect Appends quote-inclusive UTF-16 spans to `imports`. */
function appendImports(
  imports: TypeScriptImport[],
  entries: ReturnType<typeof parse>[0],
  offset: number,
  mode: 'lexer' | 'type-only' = 'lexer'
): void {
  for (const entry of entries) {
    if (typeof entry.specifier !== 'string') {
      continue;
    }
    // The lexer excludes quotes only for static module specifiers.
    const isQuoted = entry.type === 'dynamic';
    imports.push({
      specifier: entry.specifier,
      from: offset + entry.start - (isQuoted ? 0 : 1),
      to: offset + entry.end + (isQuoted ? 0 : 1),
      isTypeOnly: mode === 'type-only' || (entry.type !== 'dynamic' && entry.typeOnly)
    });
  }
}

function findHasParserError(node: SyntaxNode): boolean {
  if (node.type.isError) {
    return true;
  }
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (findHasParserError(child)) {
      return true;
    }
  }
  return false;
}

function checkIsDefaultExport(entry: ReturnType<typeof parse>[1][number]): boolean {
  return entry.type !== 'reexport-all' && entry.name === 'default';
}
