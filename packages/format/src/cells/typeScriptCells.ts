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
 * Every module a TypeScript cell imports or re-exports by a string literal, in source order, with an
 * import in a comment or a string left out. `undefined` for a source the module lexer can't read, such as
 * one with JSX, whose imports only a compiler can find.
 */
export function listTypeScriptImports(source: string): readonly TypeScriptImport[] | undefined {
  const lexed = lexModule(source)?.[0];
  if (lexed === undefined) {
    return undefined;
  }
  return lexed.flatMap(entry => {
    if (typeof entry.specifier !== 'string') {
      return [];
    }
    // A dynamic import's offsets cover its argument, quotes and all. A static one's leave them out.
    const isQuoted = entry.type === 'dynamic';
    const from = isQuoted ? entry.start : entry.start - 1;
    const to = isQuoted ? entry.end : entry.end + 1;
    const isTypeOnly = entry.type !== 'dynamic' && entry.typeOnly;
    return [{specifier: entry.specifier, from, to, isTypeOnly}];
  });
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

/*
 * Helpers.
 */

function lexModule(source: string): ReturnType<typeof parse> | undefined {
  try {
    return parse(source);
  } catch {
    return undefined;
  }
}
