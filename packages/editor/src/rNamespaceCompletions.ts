/*
 * An R cell's completions after `cell.x::` or `typerion.<path>::`: the names that cell or notebook
 * shares, read from the notebook rather than asked of R, since R knows another cell only once it ran.
 */

import type {CellCompletions} from '@typerionlabs/compiler';
import {blankRStringsAndComments, readNativeNotebookSpecifier} from '@typerionlabs/format/cells';

/*
 * Constants.
 */

/** A namespace being read from as the cursor reaches it, with the part of the name typed so far. */
const NAMESPACE_READ_PATTERN =
  /(?<![\w.])(cell\.[a-z][a-z0-9_]*|typerion(?:\.[a-z][a-z0-9_]*){2,3}):::?([\w.]*)$/;

const CELL_NAMESPACE_PREFIX = 'cell.';

/*
 * Helpers.
 */

/**
 * The names the namespace before `offset` shares, by its address in `readSharedNames`, or `undefined`
 * when the cursor isn't reading one, or reads one inside a string or a comment.
 */
export function readRNamespaceCompletions(
  source: string,
  offset: number,
  readSharedNames: (specifier: string) => readonly string[] | undefined
): CellCompletions | undefined {
  const code = blankRStringsAndComments(source).slice(0, offset);
  const [, namespace, typed = ''] = NAMESPACE_READ_PATTERN.exec(code.slice(code.lastIndexOf('\n') + 1)) ?? [];
  const specifier = namespace === undefined ? undefined : readSpecifier(namespace);
  const names = specifier === undefined ? undefined : readSharedNames(specifier);
  if (names === undefined) {
    return undefined;
  }
  const from = offset - typed.length;
  return {
    cellSource: source,
    from,
    isIncomplete: false,
    items: names.map((name, index) => ({
      label: name,
      labelDetail: undefined,
      source: undefined,
      kind: undefined,
      detail: undefined,
      sortText: String(index),
      edit: {from, to: offset, insert: name},
      item: {label: name, data: {provider: 'r-namespace'}}
    }))
  };
}

/** The address an R namespace names: `cell.fetch_users` is `cell:fetch-users`. */
function readSpecifier(namespace: string): string | undefined {
  if (namespace.startsWith(CELL_NAMESPACE_PREFIX)) {
    return `cell:${namespace.slice(CELL_NAMESPACE_PREFIX.length).replaceAll('_', '-')}`;
  }
  return readNativeNotebookSpecifier(namespace);
}
