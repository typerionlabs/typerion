/*
 * Cells share the runtime's one realm, which is how functions and class instances pass between them by
 * reference.
 */

import {listTypeScriptImports} from '@typerionlabs/format/cells';

/*
 * Constants.
 */

/** A symbol key, so the runtime never shows as a global name. */
export const RUNTIME_BRIDGE_KEY = Symbol.for('typerion.runtime');

const CELL_PREFIX = 'cell:';

const SCHEME = 'typerion:';

const BRIDGE = `globalThis[Symbol.for(${JSON.stringify(RUNTIME_BRIDGE_KEY.description)})]`;

/*
 * Helpers.
 */

/** The module that starts tracking the cell's body, which its module imports last of all. */
export function computeBodyPreludeSource(cellName: string): string {
  return `${BRIDGE}.beginBody(${JSON.stringify(cellName)});\n`;
}

/** One built-in module for one run of a cell: the run's values of the names it exports. */
export function computeModulePreludeSource(
  cellName: string,
  specifier: string,
  names: readonly string[]
): string {
  const read = `${BRIDGE}.readModule(${JSON.stringify(cellName)}, ${JSON.stringify(specifier)})`;
  return `export const {${names.join(', ')}} = ${read};\n`;
}

/**
 * The body prelude's import goes last in the text, so it moves none of the author's lines or columns.
 * Imports hoist, and the imported cells have all run already, so it still evaluates just before the
 * body.
 * @throws When the JavaScript can't be read, or it imports what this runtime can't give, in the
 * author's words.
 */
export function computeCellModuleSource(parts: {
  readonly cellName: string;
  readonly javascript: string;
  readonly bodyPreludeUrl: string;
  readonly preludeUrlByModule: ReadonlyMap<string, string>;
  readonly moduleUrlByCell: ReadonlyMap<string, string>;
}): string {
  const {cellName, javascript, bodyPreludeUrl, preludeUrlByModule, moduleUrlByCell} = parts;
  const imports = listTypeScriptImports(javascript);
  if (imports === undefined) {
    throw new Error("Typerion couldn't read the JavaScript this cell compiles to. That's a bug in Typerion.");
  }
  const resolve = (specifier: string): string => {
    const preludeUrl = preludeUrlByModule.get(specifier);
    if (preludeUrl !== undefined) {
      return preludeUrl;
    }
    if (specifier.startsWith(CELL_PREFIX)) {
      const moduleUrl = moduleUrlByCell.get(specifier.slice(CELL_PREFIX.length));
      if (moduleUrl === undefined) {
        throw new Error(`\`${specifier}\` hasn't run, so this cell can't read it.`);
      }
      return moduleUrl;
    }
    if (specifier.startsWith(SCHEME)) {
      const given = [...preludeUrlByModule.keys()].map(name => `\`${name}\``).join(' and ');
      throw new Error(`\`${specifier}\` isn't in this runtime yet. It gives ${given}.`);
    }
    throw new Error(`This runtime loads no packages yet, so \`${specifier}\` can't load.`);
  };
  const pieces = imports.map((entry, index) => {
    const previousEnd = index === 0 ? 0 : (imports[index - 1]?.to ?? 0);
    return `${javascript.slice(previousEnd, entry.from)}${JSON.stringify(resolve(entry.specifier))}`;
  });
  const rewritten = `${pieces.join('')}${javascript.slice(imports.at(-1)?.to ?? 0)}`;
  return `${rewritten}\nimport ${JSON.stringify(bodyPreludeUrl)};\n//# sourceURL=${CELL_PREFIX}${cellName}`;
}

export function listCellImports(javascript: string): readonly string[] | undefined {
  const imports = listTypeScriptImports(javascript);
  if (imports === undefined) {
    return undefined;
  }
  const names = imports.flatMap(entry =>
    entry.specifier.startsWith(CELL_PREFIX) ? [entry.specifier.slice(CELL_PREFIX.length)] : []
  );
  return [...new Set(names)];
}

/** A cell that imports an affected cell holds the values of the run before, so it runs again too. */
export function listAffectedCells(
  cells: readonly {readonly name: string; readonly cellImports: readonly string[] | undefined}[],
  changed: ReadonlySet<string>
): ReadonlySet<string> {
  const affected = new Set<string>();
  for (const {name, cellImports = []} of cells) {
    if (changed.has(name) || cellImports.some(imported => affected.has(imported))) {
      affected.add(name);
    }
  }
  return affected;
}
