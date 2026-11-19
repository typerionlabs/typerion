import {LIBRARY_NODES} from '@typerionlabs/library';
import type {LibraryNode} from '@typerionlabs/library';

/**
 * The library's notebooks that `names` name, or every notebook when it names none.
 * @throws When a name isn't a library notebook's, so a typo never writes nothing.
 */
export function listNamedNotebooks(names: readonly string[]): readonly LibraryNode[] {
  const notebooks = LIBRARY_NODES.filter(
    node => node.kind === 'notebook' && (names.length === 0 || names.includes(node.name))
  );
  const unknown = names.filter(name => !notebooks.some(node => node.name === name));
  if (unknown.length > 0) {
    throw new Error(`The library holds no notebook named ${unknown.join(', ')}.`);
  }
  return notebooks;
}
