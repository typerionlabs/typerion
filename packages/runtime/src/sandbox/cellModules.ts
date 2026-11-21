/*
 * Cells share the runtime's one realm, which is how functions and class instances pass between them by
 * reference.
 */

import {listTypeScriptImports} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';

/*
 * Types.
 */

/** Why a cell runs again: a clock's tick, or any other change to what it read. */
export type RerunCause = 'tick' | 'change';

/** A name the body prelude gives a cell, unless the cell declares its own. */
export type PreludeBinding = 'console' | 'fetch';

export type ExecutionCell = {
  readonly name: string;
  readonly cellImports: readonly string[] | undefined;
  readonly kind?: 'held';
};

export type ExecutionSelection = {
  readonly execute: readonly string[];
  readonly heldCells: readonly string[];
  readonly rootNames: ReadonlySet<string>;
  readonly readHasFinished: (name: string) => boolean;
};

/*
 * Constants.
 */

/** A symbol key, so the runtime never shows as a global name. */
export const RUNTIME_BRIDGE_KEY = Symbol.for('typerion.runtime');

const CELL_PREFIX = 'cell:';

const SCHEME = 'typerion:';

const BRIDGE = `globalThis[Symbol.for(${JSON.stringify(RUNTIME_BRIDGE_KEY.description)})]`;

const NO_CELL_IMPORTS: readonly string[] = [];
const NO_EXECUTION: ReadonlySet<string> = new Set();

/*
 * Helpers.
 */

/**
 * The module that starts tracking the cell's body, which its module imports last of all. Its `console`
 * keeps a log with the cell that wrote it, even from a timer after the cell finished. Its `fetch` reads
 * the cell's admitted file manifest by path. It names its run by `runKey`, so a module that arrives
 * after its run gave up on it never begins another run's body or borrows another run's files.
 */
export function computeBodyPreludeSource(cellName: string, runKey: number): string {
  const name = JSON.stringify(cellName);
  return `${BRIDGE}.beginBody(${name}, ${runKey});\nexport const console = ${BRIDGE}.createConsole(${name});\nexport const fetch = (input, init) => ${BRIDGE}.fetch(${name}, ${runKey}, input, init);\n`;
}

/** One built-in module for one run of a cell: the run's values of the names it exports. */
export function computeModulePreludeSource(
  cellName: string,
  runKey: number,
  specifier: string,
  names: readonly string[]
): string {
  const read = `${BRIDGE}.readModule(${JSON.stringify(cellName)}, ${runKey}, ${JSON.stringify(specifier)})`;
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
  readonly imports?: readonly TypeScriptImport[];
  readonly moduleUrlByImport?: ReadonlyMap<string, string>;
  readonly bodyPreludeUrl: string;
  readonly preludeUrlByModule: ReadonlyMap<string, string>;
  readonly moduleUrlByCell: ReadonlyMap<string, string> | undefined;
  /** Each npm specifier's pinned module, as the run's build resolved it. */
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
  /** What the cell reads from the runtime, leaving out a name the cell declares itself. */
  readonly bindings: readonly PreludeBinding[];
}): string {
  const {cellName, javascript, bodyPreludeUrl} = parts;
  const imports = parts.imports ?? listTypeScriptImports(javascript);
  if (imports === undefined) {
    throw new Error("Typerion couldn't read the JavaScript this cell compiles to. That's a bug in Typerion.");
  }
  const rewritten = rewriteModuleImports({...parts, imports});
  const bindings = parts.bindings.length === 0 ? '' : `{${parts.bindings.join(', ')}} from `;
  return `${rewritten}\nimport ${bindings}${JSON.stringify(bodyPreludeUrl)};\n//# sourceURL=${CELL_PREFIX}${cellName}`;
}

/** Rewrites a captured forwarding module without adding cell-owned bindings. */
export function computeForwardingModuleSource(parts: {
  readonly moduleName: string;
  readonly javascript: string;
  readonly imports: readonly TypeScriptImport[];
  readonly moduleUrlByImport: ReadonlyMap<string, string>;
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
}): string {
  return `${rewriteModuleImports(parts)}\n//# sourceURL=${parts.moduleName}`;
}

function rewriteModuleImports(parts: {
  readonly javascript: string;
  readonly imports: readonly TypeScriptImport[];
  readonly preludeUrlByModule?: ReadonlyMap<string, string>;
  readonly moduleUrlByCell?: ReadonlyMap<string, string>;
  readonly moduleUrlByImport?: ReadonlyMap<string, string>;
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
}): string {
  const {javascript, imports, preludeUrlByModule, moduleUrlByCell, moduleUrlByImport, moduleUrlByPackage} =
    parts;
  const resolve = (specifier: string): string => {
    const preludeUrl = preludeUrlByModule?.get(specifier);
    if (preludeUrl !== undefined) {
      return preludeUrl;
    }
    const capturedUrl = moduleUrlByImport?.get(specifier);
    if (capturedUrl !== undefined) {
      return capturedUrl;
    }
    if (specifier.startsWith(CELL_PREFIX)) {
      const moduleUrl = moduleUrlByCell?.get(specifier.slice(CELL_PREFIX.length));
      if (moduleUrl === undefined) {
        throw new Error(`\`${specifier}\` hasn't run, so this cell can't read it.`);
      }
      return moduleUrl;
    }
    if (specifier.startsWith(SCHEME)) {
      const given = [...(preludeUrlByModule?.keys() ?? [])].map(name => `\`${name}\``).join(' and ');
      throw new Error(`\`${specifier}\` isn't in this runtime yet. It gives ${given}.`);
    }
    const packageUrl = moduleUrlByPackage.get(specifier);
    if (packageUrl === undefined) {
      throw new Error(
        `\`${specifier}\` has no pinned version in this run, so it can't load. Check the notebook again once it can reach esm.sh.`
      );
    }
    return packageUrl;
  };
  const pieces = imports.map((entry, index) => {
    const previousEnd = index === 0 ? 0 : (imports[index - 1]?.to ?? 0);
    return `${javascript.slice(previousEnd, entry.from)}${JSON.stringify(resolve(entry.specifier))}`;
  });
  return `${pieces.join('')}${javascript.slice(imports.at(-1)?.to ?? 0)}`;
}

/**
 * The module other cells import a cell of another language as: its shared values, each exported by
 * name. Each name goes in as a string, so no name can be read as code, and the module's own locals
 * start with `$`, which no shared name can.
 */
export function computeSharedValuesModuleSource(cellName: string, names: readonly string[]): string {
  const read = `${BRIDGE}.readSharedValues(${JSON.stringify(cellName)})`;
  const exports = names.map((name, index) => {
    const quoted = JSON.stringify(name);
    return `const $${index} = $shared[${quoted}];\nexport {$${index} as ${quoted}};`;
  });
  return [`const $shared = ${read};`, ...exports, `//# sourceURL=${CELL_PREFIX}${cellName}`].join('\n');
}

/** The npm packages a cell needs, including React's bindings, each once without its subpath. */
export function listCellPackages(javascript: string): readonly string[] {
  const names = (listTypeScriptImports(javascript) ?? []).flatMap(({specifier}) => {
    if (specifier === 'typerion:react') {
      return ['react', 'react-dom'];
    }
    return specifier.startsWith(CELL_PREFIX) || specifier.startsWith(SCHEME)
      ? []
      : [readPackageName(specifier)];
  });
  return [...new Set(names)];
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

/**
 * Which cells run again for the cells whose reads changed, each by its cause. A cell that imports one
 * that runs holds the values of the run before, so it runs too. A change a clock's tick made never
 * runs a cell off screen: it goes stale instead, to run once it's back, and what imports it waits
 * with it, since its values haven't changed. Any other change runs every cell it reaches.
 */
export function planRerun(
  cells: readonly {readonly name: string; readonly cellImports: readonly string[] | undefined}[],
  causes: ReadonlyMap<string, RerunCause>,
  checkIsHidden: (cellName: string) => boolean
): {readonly toRun: ReadonlySet<string>; readonly stale: ReadonlySet<string>} {
  const reached = new Map<string, RerunCause>();
  const stale = new Set<string>();
  for (const {name, cellImports = []} of cells) {
    const reasons = [causes.get(name), ...cellImports.map(imported => reached.get(imported))];
    if (reasons.includes('change')) {
      reached.set(name, 'change');
      continue;
    }
    if (!reasons.includes('tick')) {
      continue;
    }
    if (checkIsHidden(name)) {
      stale.add(name);
      continue;
    }
    reached.set(name, 'tick');
  }
  return {toRun: new Set(reached.keys()), stale};
}

/**
 * Selects requested roots and their unfinished private inputs. Every non-held reader of an executed
 * cell must execute too, so retained modules never read a replaced input.
 */
export function planExecution(
  cells: readonly ExecutionCell[],
  selection: ExecutionSelection
): ReadonlySet<string> {
  if (selection.execute.length === 0) {
    return NO_EXECUTION;
  }
  const blocked = readExecutionHolds(cells, selection.heldCells);
  const executed = readRequestedExecution(selection, blocked);
  includePrivateExecution(executed, indexExecutionCells(cells), selection, blocked);
  for (const cell of cells) {
    checkExecutionReader(cell, executed, blocked);
  }
  return executed;
}

function readExecutionHolds(
  cells: readonly ExecutionCell[],
  heldCells: readonly string[]
): ReadonlySet<string> {
  const causes = new Map<string, RerunCause>();
  for (const name of heldCells) {
    causes.set(name, 'change');
  }
  for (const cell of cells) {
    if (cell.kind === 'held') {
      causes.set(cell.name, 'change');
    }
  }
  return planRerun(cells, causes, ignoreExecutionVisibility).toRun;
}

function ignoreExecutionVisibility(): boolean {
  return false;
}

function readRequestedExecution(selection: ExecutionSelection, blocked: ReadonlySet<string>): Set<string> {
  const executed = new Set<string>();
  for (const name of selection.execute) {
    if (!selection.rootNames.has(name)) {
      throw new Error(`cell:${name} isn't a root in the complete notebook.`);
    }
    if (!blocked.has(name)) {
      executed.add(name);
    }
  }
  return executed;
}

function indexExecutionCells(cells: readonly ExecutionCell[]): ReadonlyMap<string, ExecutionCell> {
  const indexed = new Map<string, ExecutionCell>();
  for (const cell of cells) {
    indexed.set(cell.name, cell);
  }
  return indexed;
}

/** @sideEffect Adds unfinished captured inputs before their requested root can execute. */
function includePrivateExecution(
  executed: Set<string>,
  cells: ReadonlyMap<string, ExecutionCell>,
  selection: ExecutionSelection,
  blocked: ReadonlySet<string>
): void {
  for (const name of executed) {
    for (const imported of cells.get(name)?.cellImports ?? NO_CELL_IMPORTS) {
      if (checkNeedsPrivateExecution(imported, selection, blocked)) {
        executed.add(imported);
      }
    }
  }
}

function checkNeedsPrivateExecution(
  name: string,
  selection: ExecutionSelection,
  blocked: ReadonlySet<string>
): boolean {
  return !selection.rootNames.has(name) && !blocked.has(name) && !selection.readHasFinished(name);
}

function checkExecutionReader(
  cell: ExecutionCell,
  executed: ReadonlySet<string>,
  blocked: ReadonlySet<string>
): void {
  if (blocked.has(cell.name) || executed.has(cell.name)) {
    return;
  }
  const imported = readExecutedImport(cell, executed);
  if (imported !== undefined) {
    throw new Error(`cell:${cell.name} must execute because it reads executed cell ${imported}.`);
  }
}

function readExecutedImport(cell: ExecutionCell, executed: ReadonlySet<string>): string | undefined {
  for (const name of cell.cellImports ?? NO_CELL_IMPORTS) {
    if (executed.has(name)) {
      return name;
    }
  }
  return undefined;
}

/** `@scope/name/sub` is `@scope/name`, and `name/sub` is `name`. */
function readPackageName(specifier: string): string {
  const parts = specifier.split('/');
  const nameParts = specifier.startsWith('@') ? 2 : 1;
  return parts.slice(0, nameParts).join('/');
}
