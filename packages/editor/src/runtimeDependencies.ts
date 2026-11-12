import type {BuiltNotebook} from '@typerionlabs/compiler';
import {listPythonCellImports, listRCellImports, listTypeScriptImports} from '@typerionlabs/format/cells';
import type {RunCell, RunDependencies} from '@typerionlabs/runtime';

/*
 * Types.
 */

type CompiledDependencies = NonNullable<BuiltNotebook['dependencies']>;

type CompiledOwner = CompiledDependencies['notebooks'][number];

/*
 * Constants.
 */

/** What an imported notebook's Python or R cell needs, which the runtime can't give it yet. */
const NATIVE_LANGUAGE_NAMES = {py: 'Python', r: 'R'} as const;

/*
 * Helpers.
 */

/**
 * The compiler's captured graph as the runtime takes it, once per check, or why it can't run. Forwarding
 * aliases are left out, since the runtime reaches each module by its canonical name.
 * @throws When the compiler's own output is malformed: an unreadable module or a cell it invented.
 */
export function computeRuntimeDependencies(
  graph: NonNullable<BuiltNotebook['dependencies']>,
  cells: readonly RunCell[]
):
  | {readonly kind: 'captured'; readonly dependencies: RunDependencies}
  | {readonly kind: 'refused'; readonly reason: string} {
  const refusal = findNativeOwnedCell(graph);
  if (refusal !== undefined) {
    return {kind: 'refused', reason: refusal};
  }
  return {
    kind: 'captured',
    dependencies: {
      imports: Object.fromEntries(graph.imports),
      importsByCell: Object.fromEntries(cells.map(cell => [cell.name, listCellImports(cell)])),
      modules: listCapturedModules(graph),
      notebooks: graph.notebooks.map(owner => ({
        specifier: owner.specifier,
        sha256: owner.snapshot.sha256,
        entryModule: owner.entryModule,
        cells: [...owner.moduleByCell].map(([cellName, module]) => readOwnedCell(owner, cellName, module)),
        imports: Object.fromEntries(owner.imports),
        moduleUrlByPackage: Object.fromEntries(owner.moduleUrlByPackage),
        moduleByBuiltIn: readBuiltIns(owner.moduleByBuiltIn)
      }))
    }
  };
}

/** An imported Python or R cell runs only in its own language's runtime, which imports can't reach yet. */
function findNativeOwnedCell(graph: CompiledDependencies): string | undefined {
  for (const owner of graph.notebooks) {
    for (const cellName of owner.moduleByCell.keys()) {
      const language = owner.notebook.cells.find(cell => cell.name === cellName)?.language;
      if (language === 'py' || language === 'r') {
        return `${owner.specifier} has the ${NATIVE_LANGUAGE_NAMES[language]} cell ${cellName}, which a notebook that imports it can't run yet.`;
      }
    }
  }
  return undefined;
}

/**
 * What a run cell imports, as the runtime resolves it. The runtime takes the imports of every cell it
 * runs, so a Python or R cell lists the cells it reads as `cell:` imports.
 */
function listCellImports(cell: RunCell): readonly string[] {
  if ('javascript' in cell) {
    return listImports(cell.javascript);
  }
  const names =
    cell.language === 'python' ? listPythonCellImports(cell.source) : listRCellImports(cell.source);
  return names.map(name => `cell:${name}`);
}

function listCapturedModules(graph: CompiledDependencies): RunDependencies['modules'] {
  const aliasTargets = new Map([...graph.imports, ...graph.notebooks.flatMap(owner => [...owner.imports])]);
  return [...graph.javascriptByModule].flatMap(([specifier, javascript]) => {
    const target = aliasTargets.get(specifier);
    if (target !== undefined && target !== specifier) {
      return [];
    }
    return [{specifier, javascript, imports: listImports(javascript)}];
  });
}

function readOwnedCell(
  owner: CompiledOwner,
  cellName: string,
  module: string
): RunDependencies['notebooks'][number]['cells'][number] {
  const cell = owner.notebook.cells.find(candidate => candidate.name === cellName);
  if (cell === undefined) {
    throw new Error(`The compiler captured ${owner.specifier}'s cell ${cellName}, which its notebook lacks.`);
  }
  if (cell.language === 'sql') {
    return {module, cell: {name: cellName, viewShell: cell.shell}, language: 'sql'};
  }
  return {module, cell: {name: cellName, viewShell: cell.shell}};
}

function readBuiltIns(
  modules: ReadonlyMap<string, string> | undefined
): Readonly<Record<string, string>> | undefined {
  return modules === undefined ? undefined : Object.fromEntries(modules);
}

function listImports(javascript: string): readonly string[] {
  const imports = listTypeScriptImports(javascript);
  if (imports === undefined) {
    throw new Error('The compiler emitted JavaScript that its own import reader cannot read.');
  }
  return imports.map(entry => entry.specifier);
}
