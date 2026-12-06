import {parser} from '@lezer/javascript';

/*
 * Types.
 */

/**
 * Where a declaration file names another module: `from`, side-effect `import`, `import(…)` and
 * `require(…)` take a quoted specifier, and a triple-slash directive takes a `path` or `types`
 * attribute. `from` and `to` span the text a rewrite replaces. A `declare module` names the module it
 * declares, which needs no fetch, so it is never one.
 */
export type ReferenceSite = {
  readonly kind: 'module' | 'path' | 'types';
  readonly specifier: string;
  readonly from: number;
  readonly to: number;
};

type Token = {readonly name: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const declarationParser = parser.configure({dialect: 'ts'});

/** The attribute of a `/// <reference path="…" />` or `types="…"` directive. */
const REFERENCE_DIRECTIVE_PATTERN = /^\/\/\/\s*<reference\s+((path|types)\s*=\s*(['"])([^'"\n]+)\3)/;

/** Tokens that a module's quoted specifier follows directly. */
const SPECIFIER_KEYWORDS: ReadonlySet<string> = new Set(['from', 'import']);

/** Calls that take a module's specifier as their first argument. */
const SPECIFIER_CALLS: ReadonlySet<string> = new Set(['import', 'require']);

/*
 * Helpers.
 */

/**
 * Every place a declaration file names another module, read from its tokens, so a specifier inside a
 * comment or an unrelated string, such as an `@example` in JSDoc, is never taken for one.
 */
export function listReferenceSites(text: string): readonly ReferenceSite[] {
  const sites: ReferenceSite[] = [];
  const previous: string[] = [];
  for (const token of listTokens(text)) {
    if (token.name === 'LineComment') {
      const site = readDirective(text, token);
      if (site !== undefined) {
        sites.push(site);
      }
      continue;
    }
    if (token.name === 'BlockComment' || token.from === token.to) {
      continue;
    }
    if (token.name === 'String' && checkIsSpecifierPosition(previous)) {
      sites.push({
        kind: 'module',
        specifier: text.slice(token.from + 1, token.to - 1),
        from: token.from,
        to: token.to
      });
    }
    previous.push(text.slice(token.from, token.to));
    if (previous.length > 2) {
      previous.shift();
    }
  }
  return sites;
}

/** Each specifier in a declaration file, once, in the order the file first names it. */
export function listDeclarationReferences(sites: readonly ReferenceSite[]): readonly string[] {
  return [...new Set(sites.map(site => site.specifier))];
}

/**
 * Points each reference that was fetched at its in-memory path, and leaves the rest as written, where
 * TypeScript finds nothing and `skipLibCheck` keeps that quiet.
 */
export function rewriteDeclarationReferences(
  text: string,
  sites: readonly ReferenceSite[],
  pathByReference: ReadonlyMap<string, string>
): string {
  const fetched = sites.flatMap(site => {
    const path = pathByReference.get(site.specifier);
    return path === undefined ? [] : [{site, path}];
  });
  const pieces = fetched.map(({site, path}, index) => {
    const start = fetched[index - 1]?.site.to ?? 0;
    return text.slice(start, site.from) + writeReference(text, site, path);
  });
  const tail = text.slice(fetched.at(-1)?.site.to ?? 0);
  return pieces.join('') + tail;
}

/** The file's tokens in order, comments included. */
function listTokens(text: string): readonly Token[] {
  const tokens: Token[] = [];
  const cursor = declarationParser.parse(text).cursor();
  do {
    if (cursor.firstChild()) {
      cursor.parent();
      continue;
    }
    tokens.push({name: cursor.name, from: cursor.from, to: cursor.to});
  } while (cursor.next());
  return tokens;
}

/** Whether a string follows `from`, `import`, `import(` or `require(`. */
function checkIsSpecifierPosition(previous: readonly string[]): boolean {
  const [before, last] = previous.length === 2 ? previous : [undefined, previous[0]];
  if (last === '(') {
    return before !== undefined && SPECIFIER_CALLS.has(before);
  }
  return last !== undefined && SPECIFIER_KEYWORDS.has(last);
}

function readDirective(text: string, token: Token): ReferenceSite | undefined {
  const match = REFERENCE_DIRECTIVE_PATTERN.exec(text.slice(token.from, token.to));
  const [, attribute, kind, , specifier] = match ?? [];
  if (match === null || attribute === undefined || specifier === undefined) {
    return undefined;
  }
  const from = token.from + match[0].length - attribute.length;
  return {kind: kind === 'types' ? 'types' : 'path', specifier, from, to: from + attribute.length};
}

/** A `types` directive names a package, not a file, so it becomes a `path` directive to the file. */
function writeReference(text: string, site: ReferenceSite, path: string): string {
  if (site.kind !== 'module') {
    return `path="${path}"`;
  }
  const quote = text[site.from];
  return `${quote}${path}${quote}`;
}
