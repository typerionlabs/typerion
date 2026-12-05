import type {RuntimeLanguage} from '@typerionlabs/format/languages';

import {checkOwnsViewFrame} from '#/frames.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {RunCell} from '#/schemas/messages.ts';

/*
 * Types.
 */

type CapturedModule = RunDependencies['modules'][number];
type CapturedNotebook = RunDependencies['notebooks'][number];

type CapturedCellByLanguage = {
  readonly typescript: Extract<CapturedNotebook['cells'][number], {readonly language?: 'sql'}>;
  readonly sql: Extract<CapturedNotebook['cells'][number], {readonly language?: 'sql'}>;
  readonly python: Extract<CapturedNotebook['cells'][number], {readonly language: 'python'}>;
  readonly r: Extract<CapturedNotebook['cells'][number], {readonly language: 'r'}>;
  readonly lua: Extract<CapturedNotebook['cells'][number], {readonly language: 'lua'}>;
};

type OwnedCellBuilder<Language extends RuntimeLanguage> = (
  entry: CapturedCellByLanguage[Language],
  notebook: CapturedNotebook,
  modules: ReadonlyMap<string, CapturedModule>
) => RunCell;

export type CapturedModuleContext = {
  readonly moduleByImport: ReadonlyMap<string, string>;
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
  readonly moduleByBuiltIn: ReadonlyMap<string, string>;
  readonly builtInByModule: ReadonlyMap<string, string>;
};

export type CapturedGraph = {
  readonly rootCells: readonly RunCell[];
  readonly dependencies: RunDependencies;
  readonly rootPackages: Readonly<Record<string, string>>;
  readonly cells: readonly RunCell[];
  readonly names: ReadonlySet<string>;
  readonly rootNames: ReadonlySet<string>;
  readonly viewNames: ReadonlySet<string>;
  readonly modules: ReadonlyMap<string, RunDependencies['modules'][number]>;
  readonly rootContext: CapturedModuleContext;
  readonly contextByCell: ReadonlyMap<string, CapturedModuleContext>;
  readonly contextByModule: ReadonlyMap<string, CapturedModuleContext>;
  readonly inputsByCell: ReadonlyMap<string, readonly string[]>;
  readonly moduleInputs: ReadonlyMap<string, readonly string[]>;
  readonly dependentsByModule: ReadonlyMap<string, readonly string[]>;
  readonly labelByCell: ReadonlyMap<string, string>;
  /** Each imported cell's notebook, as its importer wrote it, such as `typerion:examples/stars`. */
  readonly ownerByCell: ReadonlyMap<string, string>;
  readonly bindingModules: ReadonlySet<string>;
  /**
   * For each native cell, the import each of its inputs comes through, as its source names it:
   * `cell:<name>`, or a notebook such as `typerion:lab/fits`, whose exports cell it reads.
   */
  readonly importByInput: ReadonlyMap<string, ReadonlyMap<string, string>>;
};

type GraphIndex = {
  readonly modules: Map<string, CapturedModule>;
  readonly cells: Map<string, RunCell>;
  readonly rootContext: CapturedModuleContext;
  readonly contextByCell: Map<string, CapturedModuleContext>;
  readonly contextByModule: Map<string, CapturedModuleContext>;
  readonly labelByCell: Map<string, string>;
  readonly ownerByCell: Map<string, string>;
  readonly bindingModules: Set<string>;
  /** Each imported native cell's imports, which it reads in its source rather than as a module. */
  readonly nativeImports: Map<string, readonly string[]>;
};

/*
 * Constants.
 */

const NO_IMPORTS: readonly string[] = [];
const NO_BINDINGS: Readonly<Record<string, string>> = {};
const NO_BINDING_MAP: ReadonlyMap<string, string> = new Map();

const CAPTURED_LANGUAGES: {
  readonly [Language in RuntimeLanguage]: OwnedCellBuilder<Language>;
} = {
  typescript: computeOwnedTypeScriptCell,
  python: computeOwnedPythonCell,
  r: computeOwnedRCell,
  lua: computeOwnedLuaCell,
  sql: computeOwnedSqlCell
};

/*
 * Captured manifests.
 */

/** Indexes captured adjacency without putting a source parser in the host's page. */
export function prepareCapturedGraph(
  rootCells: readonly RunCell[],
  dependencies: RunDependencies,
  rootPackages: Readonly<Record<string, string>>
): CapturedGraph {
  const index = indexGraph(rootCells, dependencies, rootPackages);
  const rootNames = new Set(rootCells.map(cell => cell.name));
  const moduleInputs = readModuleInputs(rootCells, dependencies, index);
  const reachable = collectReachableModules(rootNames, moduleInputs, index);
  const dependentsByModule = reverseInputs(reachable, moduleInputs);
  const ordered = orderModules(rootNames, reachable, moduleInputs);
  const cells: RunCell[] = [];
  for (const name of ordered) {
    const cell = index.cells.get(name);
    if (cell !== undefined) {
      cells.push(cell);
    }
  }
  const {executionInputs: inputsByCell, barriers} = readExecutionInputs(ordered, moduleInputs, index);
  return {
    rootCells,
    dependencies: keepDependencyModules(dependencies, rootNames, reachable),
    rootPackages,
    cells,
    names: new Set(cells.map(cell => cell.name)),
    rootNames,
    viewNames: new Set(cells.filter(checkOwnsViewFrame).map(cell => cell.name)),
    modules: index.modules,
    rootContext: index.rootContext,
    contextByCell: index.contextByCell,
    contextByModule: index.contextByModule,
    inputsByCell,
    moduleInputs,
    dependentsByModule,
    labelByCell: index.labelByCell,
    ownerByCell: index.ownerByCell,
    bindingModules: index.bindingModules,
    importByInput: readNativeImportsByInput(rootCells, dependencies, index, barriers)
  };
}

/** Retains shared prerequisites until the last remaining root, including a held root, releases them. */
export function retainCapturedGraph(
  graph: CapturedGraph,
  retainedRootNames: ReadonlySet<string>
): CapturedGraph {
  const rootCells = graph.rootCells.filter(cell => retainedRootNames.has(cell.name));
  if (rootCells.length === graph.rootCells.length) {
    return graph;
  }
  const rootNames = new Set(rootCells.map(cell => cell.name));
  const cellNames = new Set(graph.names);
  for (const name of graph.rootNames) {
    if (!rootNames.has(name)) {
      cellNames.delete(name);
    }
  }
  const reachable = collectReachableModules(rootNames, graph.moduleInputs, {
    modules: graph.modules,
    cells: cellNames
  });
  const dependencies = keepDependencyModules(graph.dependencies, rootNames, reachable);
  return prepareCapturedGraph(rootCells, dependencies, graph.rootPackages);
}

/*
 * Helpers.
 */

function indexGraph(
  rootCells: readonly RunCell[],
  dependencies: RunDependencies,
  rootPackages: Readonly<Record<string, string>>
): GraphIndex {
  const modules = new Map(dependencies.modules.map(module => [module.specifier, module]));
  const cells = new Map(rootCells.map(cell => [cell.name, cell]));
  const rootContext = createContext(
    rootCells.map(cell => [cell.name, cell.name]),
    dependencies.imports,
    rootPackages
  );
  const contextByCell = new Map(rootCells.map(cell => [cell.name, rootContext]));
  const contextByModule = new Map<string, CapturedModuleContext>();
  const labelByCell = new Map(rootCells.map(cell => [cell.name, cell.name]));
  const ownerByCell = new Map<string, string>();
  const bindingModules = new Set<string>();
  const nativeImports = new Map<string, readonly string[]>();
  for (const notebook of dependencies.notebooks) {
    const context = createContext(
      notebook.cells.map(cell => [cell.cell.name, cell.module]),
      notebook.imports,
      notebook.moduleUrlByPackage,
      notebook.moduleByBuiltIn,
      notebook.entryModule
    );
    contextByModule.set(notebook.entryModule, context);
    for (const module of context.builtInByModule.keys()) {
      bindingModules.add(module);
      contextByModule.set(module, context);
    }
    for (const entry of notebook.cells) {
      cells.set(entry.module, computeOwnedCell(entry.language ?? 'typescript', entry, notebook, modules));
      if ('source' in entry) {
        nativeImports.set(entry.module, entry.imports);
      }
      contextByCell.set(entry.module, context);
      contextByModule.set(entry.module, context);
      labelByCell.set(
        entry.module,
        `${notebook.specifier}@${notebook.sha256.slice(0, 12)}#cell:${entry.cell.name}`
      );
      ownerByCell.set(entry.module, notebook.specifier);
    }
  }
  return {
    modules,
    cells,
    rootContext,
    contextByCell,
    contextByModule,
    labelByCell,
    ownerByCell,
    bindingModules,
    nativeImports
  };
}

function computeOwnedCell<Language extends RuntimeLanguage>(
  language: Language,
  entry: CapturedCellByLanguage[Language],
  notebook: CapturedNotebook,
  modules: ReadonlyMap<string, CapturedModule>
): RunCell {
  return CAPTURED_LANGUAGES[language](entry, notebook, modules);
}

function computeOwnedPythonCell(
  entry: CapturedCellByLanguage['python'],
  notebook: CapturedNotebook
): RunCell {
  return {
    name: entry.module,
    restoreControls: entry.cell.restoreControls?.slice(),
    language: 'python',
    source: entry.source,
    packages: notebook.pythonPackages
  };
}

function computeOwnedRCell(entry: CapturedCellByLanguage['r'], notebook: CapturedNotebook): RunCell {
  return {
    name: entry.module,
    restoreControls: entry.cell.restoreControls?.slice(),
    language: 'r',
    source: entry.source,
    packages: notebook.cranPins
  };
}

function computeOwnedLuaCell(entry: CapturedCellByLanguage['lua'], notebook: CapturedNotebook): RunCell {
  return {
    name: entry.module,
    restoreControls: entry.cell.restoreControls?.slice(),
    language: 'lua',
    source: entry.source,
    packages: notebook.luaPackages
  };
}

function computeOwnedTypeScriptCell(
  entry: CapturedCellByLanguage['typescript'],
  _notebook: CapturedNotebook,
  modules: ReadonlyMap<string, CapturedModule>
): RunCell {
  const module = readCapturedModule(entry.module, modules);
  return {
    ...entry.cell,
    name: entry.module,
    javascript: module.javascript,
    restoreControls: entry.cell.restoreControls?.slice()
  };
}

function computeOwnedSqlCell(
  entry: CapturedCellByLanguage['sql'],
  _notebook: CapturedNotebook,
  modules: ReadonlyMap<string, CapturedModule>
): RunCell {
  const module = readCapturedModule(entry.module, modules);
  return {
    ...entry.cell,
    name: entry.module,
    javascript: module.javascript,
    language: 'sql',
    restoreControls: entry.cell.restoreControls?.slice()
  };
}

function readCapturedModule(name: string, modules: ReadonlyMap<string, CapturedModule>): CapturedModule {
  const module = modules.get(name);
  if (module === undefined) {
    throw new Error(`Captured cell ${name} has no compiled module.`);
  }
  return module;
}

function createContext(
  cells: readonly (readonly [string, string])[],
  imports: Readonly<Record<string, string>>,
  packages: Readonly<Record<string, string>>,
  bindings: Readonly<Record<string, string>> = NO_BINDINGS,
  entryModule?: string
): CapturedModuleContext {
  const moduleByImport = new Map(Object.entries(imports));
  if (entryModule !== undefined) {
    for (const target of moduleByImport.values()) {
      moduleByImport.set(target, target);
    }
  }
  for (const [name, module] of cells) {
    moduleByImport.set(`cell:${name}`, module);
    if (entryModule !== undefined) {
      moduleByImport.set(module, module);
    }
  }
  if (entryModule !== undefined) {
    moduleByImport.set(entryModule, entryModule);
  }
  const entries = Object.entries(bindings);
  return {
    moduleByImport,
    moduleUrlByPackage: new Map(Object.entries(packages)),
    moduleByBuiltIn: entries.length === 0 ? NO_BINDING_MAP : new Map(entries),
    builtInByModule:
      entries.length === 0 ? NO_BINDING_MAP : new Map(entries.map(([name, module]) => [module, name]))
  };
}

function readModuleInputs(
  roots: readonly RunCell[],
  dependencies: RunDependencies,
  index: GraphIndex
): Map<string, readonly string[]> {
  const inputs = new Map<string, readonly string[]>();
  for (const root of roots) {
    inputs.set(
      root.name,
      resolveInputs(dependencies.importsByCell[root.name] ?? NO_IMPORTS, index.rootContext, index)
    );
  }
  for (const module of index.modules.values()) {
    const context = index.contextByModule.get(module.specifier) ?? index.rootContext;
    inputs.set(module.specifier, resolveInputs(module.imports, context, index));
  }
  for (const [name, imports] of index.nativeImports) {
    const context = index.contextByCell.get(name) ?? index.rootContext;
    inputs.set(name, resolveInputs(imports, context, index));
  }
  return inputs;
}

function resolveInputs(
  imports: readonly string[],
  context: CapturedModuleContext,
  index: GraphIndex
): readonly string[] {
  const targets = new Set<string>();
  for (const specifier of imports) {
    if (context.builtInByModule.has(specifier)) {
      targets.add(specifier);
      continue;
    }
    const target = context.moduleByImport.get(specifier);
    if (target !== undefined) {
      targets.add(target);
    } else if (index.modules.has(specifier)) {
      throw new Error(`Captured import ${specifier} is outside its notebook's module ownership.`);
    }
  }
  return targets.size === 0 ? NO_IMPORTS : [...targets];
}

function collectReachableModules(
  roots: ReadonlySet<string>,
  inputs: ReadonlyMap<string, readonly string[]>,
  index: {
    readonly modules: ReadonlyMap<string, CapturedModule>;
    readonly cells: ReadonlyMap<string, RunCell> | ReadonlySet<string>;
  }
): Set<string> {
  const reachable = new Set<string>();
  const pending = [...roots];
  while (pending.length > 0) {
    const name = pending.pop()!;
    if (reachable.has(name) || (!index.modules.has(name) && !index.cells.has(name))) {
      continue;
    }
    reachable.add(name);
    for (const input of inputs.get(name) ?? NO_IMPORTS) {
      pending.push(input);
    }
  }
  return reachable;
}

function reverseInputs(
  reachable: ReadonlySet<string>,
  inputs: ReadonlyMap<string, readonly string[]>
): Map<string, string[]> {
  const dependents = new Map<string, string[]>();
  for (const name of reachable) {
    dependents.set(name, []);
  }
  for (const name of reachable) {
    for (const input of inputs.get(name) ?? NO_IMPORTS) {
      dependents.get(input)?.push(name);
    }
  }
  return dependents;
}

function orderModules(
  roots: ReadonlySet<string>,
  reachable: ReadonlySet<string>,
  inputs: ReadonlyMap<string, readonly string[]>
): readonly string[] {
  const states = new Map<string, 'active' | 'finished'>();
  const ordered: string[] = [];
  const pending: {readonly name: string; nextInput: number}[] = [];
  for (const root of roots) {
    if (!states.has(root)) {
      appendOrderedModules(root, reachable, inputs, states, ordered, pending);
    }
  }
  return ordered;
}

function appendOrderedModules(
  root: string,
  reachable: ReadonlySet<string>,
  inputs: ReadonlyMap<string, readonly string[]>,
  states: Map<string, 'active' | 'finished'>,
  ordered: string[],
  pending: {readonly name: string; nextInput: number}[]
): void {
  pending.push({name: root, nextInput: 0});
  states.set(root, 'active');
  while (pending.length > 0) {
    const current = pending.at(-1)!;
    const dependencies = inputs.get(current.name) ?? NO_IMPORTS;
    if (current.nextInput === dependencies.length) {
      states.set(current.name, 'finished');
      ordered.push(current.name);
      pending.pop();
      continue;
    }
    const input = dependencies[current.nextInput]!;
    current.nextInput += 1;
    if (!reachable.has(input) || states.get(input) === 'finished') {
      continue;
    }
    if (states.get(input) === 'active') {
      throw new Error('The captured notebook import graph contains a dependency cycle.');
    }
    states.set(input, 'active');
    pending.push({name: input, nextInput: 0});
  }
}

function readExecutionInputs(
  ordered: readonly string[],
  inputs: ReadonlyMap<string, readonly string[]>,
  index: GraphIndex
): {
  readonly executionInputs: ReadonlyMap<string, readonly string[]>;
  readonly barriers: ReadonlyMap<string, readonly string[]>;
} {
  const barriers = new Map<string, readonly string[]>();
  const executionInputs = new Map<string, readonly string[]>();
  for (const name of ordered) {
    const isCell = index.cells.has(name);
    if (!isCell && index.bindingModules.has(name)) {
      barriers.set(name, NO_IMPORTS);
      continue;
    }
    const dependencies = resolveExecutionBarriers(inputs.get(name) ?? NO_IMPORTS, barriers);
    if (isCell) {
      executionInputs.set(name, dependencies);
      barriers.set(name, [name]);
    } else {
      barriers.set(name, dependencies);
    }
  }
  return {executionInputs, barriers};
}

/** Which import of a Python or R cell each of its inputs comes through, for the lane to name it by. */
function readNativeImportsByInput(
  rootCells: readonly RunCell[],
  dependencies: RunDependencies,
  index: GraphIndex,
  barriers: ReadonlyMap<string, readonly string[]>
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const roots = rootCells.flatMap(cell =>
    'source' in cell ? [[cell.name, dependencies.importsByCell[cell.name] ?? NO_IMPORTS] as const] : []
  );
  return new Map(
    [...roots, ...index.nativeImports].map(([name, imports]) => {
      const context = index.contextByCell.get(name) ?? index.rootContext;
      const byInput = new Map<string, string>();
      for (const specifier of imports) {
        const target = context.moduleByImport.get(specifier);
        const cells = target === undefined ? undefined : barriers.get(target);
        // A Python or R cell reads a notebook as one module, its exports cell's.
        if (cells !== undefined && cells.length > 1) {
          throw new Error(`Captured import ${specifier} of ${name} reaches more than one cell.`);
        }
        for (const cell of cells ?? NO_IMPORTS) {
          byInput.set(cell, specifier);
        }
      }
      return [name, byInput] as const;
    })
  );
}

function resolveExecutionBarriers(
  inputs: readonly string[],
  barriers: ReadonlyMap<string, readonly string[]>
): readonly string[] {
  const resolved = new Set<string>();
  for (const input of inputs) {
    for (const cell of barriers.get(input) ?? NO_IMPORTS) {
      resolved.add(cell);
    }
  }
  return resolved.size === 0 ? NO_IMPORTS : [...resolved];
}

function keepDependencyModules(
  dependencies: RunDependencies,
  roots: ReadonlySet<string>,
  reachable: ReadonlySet<string>
): RunDependencies {
  if (
    dependencies.modules.length === reachable.size - roots.size &&
    Object.keys(dependencies.importsByCell).length === roots.size
  ) {
    return dependencies;
  }
  const modules = dependencies.modules.filter(module => reachable.has(module.specifier));
  const notebooks: CapturedNotebook[] = [];
  for (const notebook of dependencies.notebooks) {
    if (reachable.has(notebook.entryModule)) {
      notebooks.push(keepNotebookModules(notebook, reachable));
    }
  }
  return {
    imports: Object.fromEntries(
      Object.entries(dependencies.imports).filter(([, target]) => reachable.has(target))
    ),
    importsByCell: Object.fromEntries(
      Object.entries(dependencies.importsByCell).filter(([name]) => roots.has(name))
    ),
    modules,
    notebooks
  };
}

function keepNotebookModules(notebook: CapturedNotebook, reachable: ReadonlySet<string>): CapturedNotebook {
  const moduleByBuiltIn =
    notebook.moduleByBuiltIn === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(notebook.moduleByBuiltIn).filter(([, module]) => reachable.has(module))
        );
  return {
    ...notebook,
    cells: notebook.cells.filter(cell => reachable.has(cell.module)),
    imports: Object.fromEntries(
      Object.entries(notebook.imports).filter(([, target]) => reachable.has(target))
    ),
    ...(moduleByBuiltIn === undefined ? {} : {moduleByBuiltIn})
  };
}
