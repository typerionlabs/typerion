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
  const lexed = lexImports(source);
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

/*
 * Helpers.
 */

function lexImports(source: string): ReturnType<typeof parse>[0] | undefined {
  try {
    return parse(source)[0];
  } catch {
    return undefined;
  }
}
