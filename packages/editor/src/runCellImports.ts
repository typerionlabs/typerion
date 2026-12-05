import {listNativeImports, listTypeScriptImports} from '@typerionlabs/format/cells';
import type {RunCell} from '@typerionlabs/runtime';

/**
 * What a run cell imports, as the runtime resolves it. The runtime takes the imports of every cell it
 * runs, so a Python or R cell lists what its source imports, as the runtime checks it.
 */
export async function listRunCellImports(cell: RunCell): Promise<readonly string[]> {
  if ('kind' in cell) {
    return [];
  }
  if ('javascript' in cell) {
    return listImports(cell.javascript);
  }
  return await listNativeImports(cell.source, cell.language);
}

/** The specifiers compiled JavaScript imports. */
export function listImports(javascript: string): readonly string[] {
  const imports = listTypeScriptImports(javascript);
  if (imports === undefined) {
    throw new Error('The compiler emitted JavaScript that its own import reader cannot read.');
  }
  return imports.map(entry => entry.specifier);
}
