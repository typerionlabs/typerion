import type {BuiltNotebook} from '@typerionlabs/compiler';
import {describeImportedCranLock, findCranLockProblem} from '@typerionlabs/format';
import {listNativeImports, listTypeScriptImports} from '@typerionlabs/format/cells';
import type {RunCell, RunDependencies} from '@typerionlabs/runtime';

import {readCranPins} from '#/lib/cranPins.ts';

/*
 * Types.
 */

type CompiledDependencies = NonNullable<BuiltNotebook['dependencies']>;

type CompiledOwner = CompiledDependencies['notebooks'][number];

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
  const notebooks: RunDependencies['notebooks'][number][] = [];
  for (const owner of graph.notebooks) {
    // The run's own guard. The check refuses a draft's bad import lock first, but a stored build reaches
    // here unchecked, so it says what the check would, to an importer who can't fix that lock.
    const lockProblem = findCranLockProblem(owner.notebook);
    if (lockProblem !== undefined) {
      return {kind: 'refused', reason: describeImportedCranLock(owner.specifier, lockProblem)};
    }
    const cranPins = readCranPins(owner.notebook);
    if (cranPins.kind === 'refused') {
      return {kind: 'refused', reason: `\`${owner.specifier}\`: ${cranPins.reason}`};
    }
    notebooks.push({
      specifier: owner.specifier,
      sha256: owner.snapshot.sha256,
      entryModule: owner.entryModule,
      cells: [...owner.moduleByCell].map(([cellName, module]) => readOwnedCell(owner, cellName, module)),
      imports: Object.fromEntries(owner.imports),
      moduleUrlByPackage: Object.fromEntries(owner.moduleUrlByPackage),
      moduleByBuiltIn: readBuiltIns(owner.moduleByBuiltIn),
      pythonPackages: owner.pythonPackages,
      cranPins: cranPins.pins
    });
  }
  return {
    kind: 'captured',
    dependencies: {
      imports: Object.fromEntries(graph.imports),
      importsByCell: Object.fromEntries(cells.map(cell => [cell.name, listRunCellImports(cell)])),
      modules: listCapturedModules(graph),
      notebooks
    }
  };
}

/**
 * What a run cell imports, as the runtime resolves it. The runtime takes the imports of every cell it
 * runs, so a Python or R cell lists what its source imports, as the runtime checks it.
 */
export function listRunCellImports(cell: RunCell): readonly string[] {
  if ('kind' in cell) {
    return [];
  }
  if ('javascript' in cell) {
    return listImports(cell.javascript);
  }
  return listNativeImports(cell.source, cell.language);
}

/** Every compiled module but a Python or R cell's, which runs from its source and has none. */
function listCapturedModules(graph: CompiledDependencies): RunDependencies['modules'] {
  const aliasTargets = new Map([...graph.imports, ...graph.notebooks.flatMap(owner => [...owner.imports])]);
  const native = new Set(graph.notebooks.flatMap(listNativeModules));
  return [...graph.javascriptByModule].flatMap(([specifier, javascript]) => {
    const target = aliasTargets.get(specifier);
    if ((target !== undefined && target !== specifier) || native.has(specifier)) {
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
  if (cell.language === 'py' || cell.language === 'r') {
    const language = cell.language === 'py' ? 'python' : 'r';
    const imports = listNativeImports(cell.source, language);
    return {module, cell: {name: cellName}, language, source: cell.source, imports};
  }
  if (cell.language === 'sql') {
    return {module, cell: {name: cellName, viewShell: cell.shell}, language: 'sql'};
  }
  return {module, cell: {name: cellName, viewShell: cell.shell}};
}

function listNativeModules(owner: CompiledOwner): readonly string[] {
  return [...owner.moduleByCell].flatMap(([cellName, module]) => {
    const language = owner.notebook.cells.find(cell => cell.name === cellName)?.language;
    return language === 'py' || language === 'r' ? [module] : [];
  });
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
