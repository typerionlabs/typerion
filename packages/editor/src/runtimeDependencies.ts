import type {BuiltNotebook} from '@typerionlabs/compiler';
import {listNativeImports} from '@typerionlabs/format/cells';
import {describeImportedCranLock, findCranLockProblem} from '@typerionlabs/format/cran-lock';
import {isWorkerCell, LANGUAGES} from '@typerionlabs/format/languages';
import type {RunCell, RunDependencies} from '@typerionlabs/runtime';

import {readCranPins} from '#/lib/cranPins.ts';
import {listImports, listRunCellImports} from '#/runCellImports.ts';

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
export async function computeRuntimeDependencies(
  graph: NonNullable<BuiltNotebook['dependencies']>,
  cells: readonly RunCell[]
): Promise<
  | {readonly kind: 'captured'; readonly dependencies: RunDependencies}
  | {readonly kind: 'refused'; readonly reason: string}
> {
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
      cells: await Promise.all(
        [...owner.moduleByCell].map(([cellName, module]) => readOwnedCell(owner, cellName, module))
      ),
      imports: Object.fromEntries(owner.imports),
      moduleUrlByPackage: Object.fromEntries(owner.moduleUrlByPackage),
      moduleByBuiltIn: readBuiltIns(owner.moduleByBuiltIn),
      pythonPackages: owner.pythonPackages,
      luaPackages: owner.luaPackages,
      cranPins: cranPins.pins
    });
  }
  return {
    kind: 'captured',
    dependencies: {
      imports: Object.fromEntries(graph.imports),
      importsByCell: Object.fromEntries(
        await Promise.all(cells.map(async cell => [cell.name, await listRunCellImports(cell)] as const))
      ),
      modules: listCapturedModules(graph),
      notebooks
    }
  };
}

/** Every compiled module but a worker cell's, which runs from its source and has none. */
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

async function readOwnedCell(
  owner: CompiledOwner,
  cellName: string,
  module: string
): Promise<RunDependencies['notebooks'][number]['cells'][number]> {
  const cell = owner.notebook.cells.find(candidate => candidate.name === cellName);
  if (cell === undefined) {
    throw new Error(`The compiler captured ${owner.specifier}'s cell ${cellName}, which its notebook lacks.`);
  }
  switch (cell.language) {
    case 'py':
    case 'lua':
    case 'r': {
      const language = LANGUAGES[cell.language].runtimeName;
      const imports = await listNativeImports(cell.source, language);
      return {module, cell: {name: cellName}, language, source: cell.source, imports};
    }
    case 'sql':
      return {module, cell: {name: cellName, viewShell: cell.shell}, language: LANGUAGES.sql.runtimeName};
    case 'ts':
    case 'md':
    case 'data':
      return {module, cell: {name: cellName, viewShell: cell.shell}};
    default:
      throw new Error(`Unknown cell: ${String(cell satisfies never)}.`);
  }
}

function listNativeModules(owner: CompiledOwner): readonly string[] {
  return [...owner.moduleByCell].flatMap(([cellName, module]) => {
    const cell = owner.notebook.cells.find(cell => cell.name === cellName);
    return isWorkerCell(cell) ? [module] : [];
  });
}

function readBuiltIns(
  modules: ReadonlyMap<string, string> | undefined
): Readonly<Record<string, string>> | undefined {
  return modules === undefined ? undefined : Object.fromEntries(modules);
}
