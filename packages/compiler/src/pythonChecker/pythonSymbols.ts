/*
 * A Python cell's symbol, found through ty's references, which reach every Python cell that reads it
 * through the stubs Typerion makes for each cell's shared names. A rename is built from them, since
 * ty's own rename stops at a stub's re-export, and the owner's `__all__` lists the name as a string.
 */

import {findPythonExportName, listNativeImportedNames} from '@typerionlabs/format/cells';

import {CELL_STUB_DIR, computeCellModule, REVEAL_PATH} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {
  computePythonLines,
  consumePythonRange,
  createPythonPosition,
  withPythonWorkspace
} from '#/pythonChecker/pythonWorkspace.ts';
import {OUTSIDE_NOTEBOOK_REASON} from '#/rename.ts';
import type {
  CellReferences,
  CellRenameChange,
  CellSpan,
  DefinitionTarget,
  RenameOutcome
} from '#/types/language.ts';
import type {SharedSymbol} from '#/types/python.ts';
import type {FileHandle, LocationLink, Position, Workspace} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

/** The symbol at a place: its name, each place a cell names it, and the name it shares, if any. */
export type PythonSymbol =
  | {
      readonly kind: 'found';
      readonly name: string;
      readonly places: readonly {readonly cell: string; readonly span: CellSpan}[];
      readonly shared: SharedSymbol | undefined;
    }
  | {readonly kind: 'refused'; readonly reason: string};

type NativeTarget = {
  readonly workspace: Workspace;
  readonly handle: FileHandle;
  readonly lines: readonly CellSpan[];
  readonly offset: number;
};

/*
 * Constants.
 */

const NO_SYMBOL_REASON = 'There’s no symbol to rename here.';

const CELL_NAME_REASON = 'That’s a cell’s name. Rename the cell by its name instead.';

/** The `cell.` before a name that is a cell's own, as an import or an attribute writes it. */
const CELL_PREFIX_PATTERN = /\bcell\.$/;

/** The part of a word before a place, and the part after it. */
const WORD_BEFORE_PATTERN = /\w*$/;

const WORD_AFTER_PATTERN = /^\w*/;

const STUB_SUFFIX = '.pyi';

/** The `cell` package's own module, which stands for no cell. */
const STUB_PACKAGE = '__init__';

const CELL_SPECIFIER_PREFIX = 'cell:';

/** What a query's stub for another language's cell imports, so each name it declares can be anything. */
const STUB_IMPORT = 'from typing import Any';

/*
 * Helpers.
 */

/**
 * The symbol at `offset` in `cellName`'s source, or why it can't be renamed: no symbol there, a cell's
 * own name, one declared outside the notebook, or one named somewhere no cell holds.
 * @sideEffect Queries the native workspace and frees every location it returns.
 */
export function findPythonSymbol(
  workspace: Workspace,
  handles: ReadonlyMap<string, FileHandle>,
  project: PythonProject,
  cellName: string,
  offset: number
): PythonSymbol {
  const target = readCellTarget(workspace, handles, project, cellName, offset);
  if (target === undefined) {
    return {kind: 'refused', reason: NO_SYMBOL_REASON};
  }
  const {source, handle} = target;
  if (checkIsCellName(project, source, offset)) {
    return {kind: 'refused', reason: CELL_NAME_REASON};
  }
  // ty declines to prepare a rename of a builtin, so where it's defined decides first.
  if (
    checkIsDeclaredOutside(
      project,
      askAt(target, position => workspace.gotoDefinition(handle, position)) ?? []
    )
  ) {
    return {kind: 'refused', reason: OUTSIDE_NOTEBOOK_REASON};
  }
  const prepared = askAt(target, position => workspace.prepareRename(handle, position));
  const span = prepared === undefined ? undefined : consumePythonRange(prepared, target.lines);
  if (span === undefined) {
    return {kind: 'refused', reason: NO_SYMBOL_REASON};
  }
  const name = source.slice(span.from, span.to);
  return readReferences(
    project,
    askAt(target, position => workspace.gotoReferences(handle, position)) ?? [],
    name
  );
}

/** A found symbol's places, as each cell's uses in source order. */
export function computePythonReferences(
  symbol: Extract<PythonSymbol, {kind: 'found'}>,
  project: PythonProject
): readonly CellReferences[] {
  return groupByCell(symbol, project).map(({cell, source, spans}) => ({cell, source, spans}));
}

/**
 * A found symbol renamed in every Python cell that names it, and in the `__all__` of the cell that
 * shares it. An `__all__` with no single place for the name refuses the whole rename.
 */
export function renamePythonSymbol(
  symbol: Extract<PythonSymbol, {kind: 'found'}>,
  project: PythonProject,
  newName: string
): RenameOutcome {
  const groups = groupByCell(symbol, project);
  const shared = symbol.shared;
  const ownerSource = shared === undefined ? undefined : readCellSource(project, shared.cell);
  const entry =
    shared === undefined || ownerSource === undefined
      ? undefined
      : findPythonExportName(ownerSource, shared.name);
  if (shared !== undefined && ownerSource !== undefined && entry === undefined) {
    return {
      kind: 'refused',
      reason: `The Python cell \`${shared.cell}\` lists this name in a way a rename can't follow. Change the name in its \`__all__\` and here by hand.`
    };
  }
  const changes = groups.map(({cell, source, spans}): CellRenameChange => {
    const own = spans.map(span => ({...span, insert: newName}));
    const all = shared?.cell === cell && entry !== undefined ? [{...entry, insert: newName}] : [];
    return {cell, source, edits: [...own, ...all].toSorted((left, right) => left.from - right.from)};
  });
  return {kind: 'renamed', changes};
}

/**
 * Each Python cell's uses of `name`, which it reads from `owner`, a cell in another language: its
 * imports, their uses, and attribute reads. ty reads such a cell as untyped, so the question asks with
 * a stub that declares the name, and its references reach every reader.
 * @sideEffect Creates and frees a native query workspace.
 */
export function findPythonImporters(
  project: PythonProject,
  owner: string,
  name: string
): readonly CellReferences[] {
  const module = computeCellModule(owner);
  const stubPath = `${CELL_STUB_DIR}/${module}${STUB_SUFFIX}`;
  const stub = `${STUB_IMPORT}\n${name}: Any\n`;
  const asked = {
    ...project,
    files: new Map([...project.files, [stubPath, stub]]),
    cellNameByModule: new Map([...project.cellNameByModule, [module, owner]])
  };
  return withPythonWorkspace(asked, (workspace, handles) => {
    const handle = handles.get(stubPath);
    const lines = computePythonLines(stub);
    const position = createPythonPosition(lines, stub.indexOf(`\n${name}:`) + 1);
    const locations =
      handle === undefined || position === undefined ? [] : workspace.gotoReferences(handle, position);
    const symbol = readReferences(asked, locations, name);
    return symbol.kind === 'found' ? computePythonReferences(symbol, asked) : [];
  });
}

/**
 * Where a Python symbol is defined: a cell's own definition, a name another cell shares, or a
 * declaration outside the notebook.
 * @sideEffect Queries the native workspace and frees every location it returns.
 */
export function readPythonDefinitions(
  workspace: Workspace,
  handles: ReadonlyMap<string, FileHandle>,
  project: PythonProject,
  cellName: string,
  offset: number
): readonly DefinitionTarget[] {
  const target = readCellTarget(workspace, handles, project, cellName, offset);
  if (target === undefined) {
    return [];
  }
  const locations = askAt(target, position => workspace.gotoDefinition(target.handle, position)) ?? [];
  if (locations.length === 0) {
    const imported = readImportTarget(target.source, offset);
    return imported === undefined ? [] : [imported];
  }
  return locations.flatMap(location => readDefinitionTarget(project, location));
}

/** A cell's source, its native file and lines, at `offset`, when the cell is a Python one. */
function readCellTarget(
  workspace: Workspace,
  handles: ReadonlyMap<string, FileHandle>,
  project: PythonProject,
  cellName: string,
  offset: number
): (NativeTarget & {readonly source: string}) | undefined {
  const path = project.sourcePathByCell.get(cellName);
  const source = path === undefined ? undefined : project.files.get(path);
  const handle = path === undefined ? undefined : handles.get(path);
  if (source === undefined || handle === undefined) {
    return undefined;
  }
  return {workspace, handle, lines: computePythonLines(source), offset, source};
}

/**
 * The cell a location lies in, its source, and the location's place there.
 * @sideEffect Reads and frees the location's selection.
 */
function readPlaceInCell(
  project: PythonProject,
  location: LocationLink
): {readonly cell: string; readonly source: string; readonly span: CellSpan} | undefined {
  const cell = readCellOf(project, location.path);
  const source = cell === undefined ? undefined : readCellSource(project, cell);
  const span = source === undefined ? undefined : readSelection(location, source);
  return cell === undefined || source === undefined || span === undefined ? undefined : {cell, source, span};
}

/** @sideEffect Asks once with a fresh position, which the native query consumes. */
function askAt<Result>(target: NativeTarget, ask: (position: Position) => Result): Result | undefined {
  const position = createPythonPosition(target.lines, target.offset);
  return position === undefined ? undefined : ask(position);
}

/** @sideEffect Frees `locations`. */
function readReferences(
  project: PythonProject,
  locations: readonly LocationLink[],
  name: string
): PythonSymbol {
  const places: {readonly cell: string; readonly span: CellSpan}[] = [];
  const state: {shared: SharedSymbol | undefined; isOutside: boolean} = {shared: undefined, isOutside: false};
  try {
    for (const location of locations) {
      const path = location.path;
      if (path === REVEAL_PATH) {
        continue;
      }
      const stubCell = readStubCell(project, path) ?? readOtherLanguageStubCell(path);
      if (stubCell !== undefined) {
        if (readStubName(project, path, location) === name) {
          state.shared = {cell: stubCell, name};
        }
        continue;
      }
      const place = readPlaceInCell(project, location);
      if (!isNamedPlace(place, name)) {
        state.isOutside = true;
        continue;
      }
      places.push({cell: place.cell, span: place.span});
    }
  } finally {
    for (const location of locations) {
      location.free();
    }
  }
  return computePythonSymbol(name, places, state);
}

/** @sideEffect Frees `location`. */
function readDefinitionTarget(project: PythonProject, location: LocationLink): readonly DefinitionTarget[] {
  try {
    const path = location.path;
    const stubCell = readStubCell(project, path) ?? readOtherLanguageStubCell(path);
    if (stubCell !== undefined) {
      const name = readStubName(project, path, location);
      return [{kind: 'export', cell: stubCell, name}];
    }
    const specifier = project.notebookByPath.get(path);
    if (specifier !== undefined) {
      return [{kind: 'node', specifier, name: readStubName(project, path, location)}];
    }
    const place = readPlaceInCell(project, location);
    if (place === undefined) {
      return [{kind: 'declaration', path}];
    }
    return [
      readImportTarget(place.source, place.span.from) ?? {kind: 'cell', cell: place.cell, ...place.span}
    ];
  } finally {
    location.free();
  }
}

/**
 * Where the name an import at `offset` takes is defined: the notebook or the cell it names. Python's own
 * definition stops at the import when that notebook's or cell's types haven't reached it.
 */
function readImportTarget(source: string, offset: number): DefinitionTarget | undefined {
  const imported = listNativeImportedNames(source, 'python').find(
    entry => entry.from <= offset && offset < entry.to
  );
  if (imported === undefined) {
    return undefined;
  }
  if (imported.specifier.startsWith(CELL_SPECIFIER_PREFIX)) {
    return {
      kind: 'export',
      cell: imported.specifier.slice(CELL_SPECIFIER_PREFIX.length),
      name: imported.name
    };
  }
  return {kind: 'node', specifier: imported.specifier, name: imported.name};
}

function readStubName(project: PythonProject, path: string, location: LocationLink): string | undefined {
  const stub = project.files.get(path);
  const span = stub === undefined ? undefined : readSelection(location, stub);
  return stub === undefined || span === undefined ? undefined : stub.slice(span.from, span.to);
}

/** The places of a symbol, grouped by cell in the notebook's order, each cell's in source order. */
function groupByCell(
  symbol: Extract<PythonSymbol, {kind: 'found'}>,
  project: PythonProject
): readonly {readonly cell: string; readonly source: string; readonly spans: readonly CellSpan[]}[] {
  return [...project.sourcePathByCell.keys()].flatMap(cell => {
    const source = readCellSource(project, cell);
    const spans = symbol.places
      .filter(place => place.cell === cell)
      .map(place => place.span)
      .filter((span, index, all) => all.findIndex(other => other.from === span.from) === index)
      .toSorted((left, right) => left.from - right.from);
    const ownsEntry = symbol.shared?.cell === cell;
    return source === undefined || (spans.length === 0 && !ownsEntry) ? [] : [{cell, source, spans}];
  });
}

/**
 * Whether a symbol's definitions all lie outside the notebook, in a package or the language itself.
 * @sideEffect Frees `definitions`.
 */
function checkIsDeclaredOutside(project: PythonProject, definitions: readonly LocationLink[]): boolean {
  try {
    return (
      definitions.length > 0 &&
      definitions.every(location => readCellOf(project, location.path) === undefined)
    );
  } finally {
    for (const location of definitions) {
      location.free();
    }
  }
}

/** The Python cell whose stub `path` is, when it is one. */
function readStubCell(project: PythonProject, path: string): string | undefined {
  const module = readStubModule(path);
  return module === undefined ? undefined : project.cellNameByModule.get(module);
}

/**
 * The cell in another language whose stub `path` is, such as a TypeScript or SQL cell's. A cell's module
 * is its name with each dash an underscore, and a cell's name holds no underscore.
 */
function readOtherLanguageStubCell(path: string): string | undefined {
  const module = readStubModule(path);
  return module === undefined || module === STUB_PACKAGE ? undefined : module.replaceAll('_', '-');
}

function readStubModule(path: string): string | undefined {
  if (!path.startsWith(`${CELL_STUB_DIR}/`) || !path.endsWith(STUB_SUFFIX)) {
    return undefined;
  }
  return path.slice(CELL_STUB_DIR.length + 1, -STUB_SUFFIX.length);
}

/** The cell whose own source `path` is, or whose stub it is. */
function readCellOf(project: PythonProject, path: string): string | undefined {
  const stubCell = readStubCell(project, path) ?? readOtherLanguageStubCell(path);
  if (stubCell !== undefined) {
    return stubCell;
  }
  return [...project.sourcePathByCell].find(([, sourcePath]) => sourcePath === path)?.[0];
}

/** @sideEffect Reads and frees the location's selection. */
function readSelection(location: LocationLink, source: string): CellSpan | undefined {
  const range = location.selection_range;
  return range === undefined ? undefined : consumePythonRange(range, computePythonLines(source));
}

/** Whether the word at `offset` is a cell's own name, as `cell.<name>` writes it. */
function checkIsCellName(project: PythonProject, source: string, offset: number): boolean {
  const before = WORD_BEFORE_PATTERN.exec(source.slice(0, offset))?.[0] ?? '';
  const after = WORD_AFTER_PATTERN.exec(source.slice(offset))?.[0] ?? '';
  const start = offset - before.length;
  return CELL_PREFIX_PATTERN.test(source.slice(0, start)) && project.cellNameByModule.has(before + after);
}

function readCellSource(project: PythonProject, cell: string): string | undefined {
  const path = project.sourcePathByCell.get(cell);
  return path === undefined ? undefined : project.files.get(path);
}

function isNamedPlace(
  place: ReturnType<typeof readPlaceInCell>,
  name: string
): place is NonNullable<ReturnType<typeof readPlaceInCell>> {
  return place !== undefined && place.source.slice(place.span.from, place.span.to) === name;
}

function computePythonSymbol(
  name: string,
  places: Extract<PythonSymbol, {kind: 'found'}>['places'],
  state: {readonly shared: SharedSymbol | undefined; readonly isOutside: boolean}
): PythonSymbol {
  if (state.isOutside) {
    return {kind: 'refused', reason: `Python can’t rename \`${name}\`.`};
  }
  if (places.length === 0) {
    return {kind: 'refused', reason: NO_SYMBOL_REASON};
  }
  return {kind: 'found', name, places, shared: state.shared};
}
