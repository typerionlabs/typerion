import type {Cell} from '@typerionlabs/format';

import {
  computePythonProject,
  PACKAGE_ROOT,
  PROJECT_ROOT,
  REVEAL_PATH
} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {readOwnedPythonTypes} from '#/pythonChecker/pythonTypeOwners.ts';
import {parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import type {CellSpan} from '#/types/language.ts';
import type {
  PythonChecker,
  PythonDataType,
  PythonDefinitions,
  PythonSharedName,
  PythonSharedType,
  PythonSharedTypes
} from '#/types/python.ts';
import init, {Position, PositionEncoding, Workspace} from '#/vendor/ty/ty_wasm.js';
import type {Diagnostic, FileHandle, LocationLink} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

type CheckedProject = {
  readonly project: PythonProject;
  types?: PythonSharedTypes;
  definitions?: PythonDefinitions;
};

/*
 * Constants.
 */

const PYTHON_VERSION = '3.14';
const REVEALED_TYPE_PATTERN = /^Revealed type: `(.*)`$/s;
const REVEAL_PREFIX = 'reveal_type(';

// The SDK owns one global instance. Share its in-flight initialization across concurrent loaders.
let initialization: Promise<unknown> | undefined;

/**
 * Loads only ty and its embedded standard library, from disk bytes or a browser response.
 * @sideEffect Compiles and instantiates WebAssembly.
 */
export async function loadPythonChecker(wasm: Uint8Array | Response): Promise<PythonChecker> {
  if (!(wasm instanceof Uint8Array) && !wasm.ok) {
    throw new Error(`Couldn't load the Python checker: ${wasm.url} answered ${wasm.status}.`);
  }
  initialization ??= init({module_or_path: wasm});
  const pending = initialization;
  try {
    await pending;
  } catch (error) {
    if (initialization === pending) {
      initialization = undefined;
    }
    throw error;
  }
  // Only the current project and plain results survive a query, never native handles.
  let cached: CheckedProject | undefined;
  const currentProject = (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>
  ): CheckedProject => {
    const project = computePythonProject(cells, packageSources);
    if (cached !== undefined && checkIsSameProject(cached.project, project)) {
      return cached;
    }
    cached = {project};
    return cached;
  };
  return {
    check: async (cells: readonly Cell[], packageSources?: ReadonlyMap<string, string>) => {
      const current = currentProject(cells, packageSources);
      current.types ??= withProject(current.project, readSharedTypes);
      return current.types;
    },
    readDefinitions: async (cells: readonly Cell[], packageSources?: ReadonlyMap<string, string>) => {
      const current = currentProject(cells, packageSources);
      current.definitions ??= withProject(current.project, readPythonDefinitions);
      return current.definitions;
    }
  };
}

/*
 * Helpers.
 */

function checkIsSameProject(before: PythonProject, after: PythonProject): boolean {
  return (
    checkIsSameStrings(before.files, after.files) &&
    checkIsSameStrings(before.sourcePathByCell, after.sourcePathByCell) &&
    checkIsSameSharedNames(before.sharedNames, after.sharedNames)
  );
}

function checkIsSameStrings(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [key, value] of after) {
    if (before.get(key) !== value) {
      return false;
    }
  }
  return true;
}

function checkIsSameSharedNames(
  before: PythonProject['sharedNames'],
  after: PythonProject['sharedNames']
): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [line, shared] of after) {
    const previous = before.get(line);
    if (previous?.cellName !== shared.cellName || previous.name !== shared.name) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Creates and frees a native project workspace. */
function withProject<T>(
  project: PythonProject,
  read: (workspace: Workspace, reveal: FileHandle, project: PythonProject) => ReadonlyMap<string, T>
): ReadonlyMap<string, T> {
  if (project.sharedNames.size === 0) {
    return new Map();
  }
  // This SDK timestamps updates and caches directory discovery without exposing invalidation.
  // A fresh workspace makes changed sources, imports and removals independent of the clock.
  const workspace = new Workspace(PROJECT_ROOT, PositionEncoding.Utf16, {
    environment: {'python-version': PYTHON_VERSION}
  });
  const handles = new Map<string, FileHandle>();
  try {
    for (const [path, source] of project.files) {
      handles.set(path, workspace.openFile(path, source));
    }
    if ([...project.files.keys()].some(path => path.startsWith(`${PACKAGE_ROOT}/`))) {
      // Generated cell modules keep priority over equally named wheel modules.
      workspace.updateOptions({
        environment: {
          'python-version': PYTHON_VERSION,
          'extra-paths': [PROJECT_ROOT, PACKAGE_ROOT]
        }
      });
    }
    const reveal = handles.get(REVEAL_PATH);
    if (reveal === undefined) {
      return new Map();
    }
    return read(workspace, reveal, project);
  } finally {
    for (const handle of handles.values()) {
      handle.free();
    }
    workspace.free();
  }
}

/** @sideEffect Checks native files and frees the resulting diagnostics. */
function readSharedTypes(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject
): PythonSharedTypes {
  const diagnostics = workspace.checkFile(reveal);
  try {
    return readOwnedPythonTypes(
      workspace,
      project,
      collectSharedTypes(workspace, diagnostics, project.sharedNames)
    );
  } finally {
    for (const diagnostic of diagnostics) {
      diagnostic.free();
    }
  }
}

/** @sideEffect Queries native diagnostic locations. */
function collectSharedTypes(
  workspace: Workspace,
  diagnostics: readonly Diagnostic[],
  sharedNames: PythonProject['sharedNames']
): readonly PythonSharedType[] {
  const types: PythonSharedType[] = [];
  for (const diagnostic of diagnostics) {
    const type = readDiagnosticType(diagnostic);
    if (type === undefined) {
      continue;
    }
    const line = readDiagnosticLine(diagnostic, workspace);
    const shared = line === undefined ? undefined : sharedNames.get(line);
    if (shared === undefined) {
      continue;
    }
    types.push({...shared, type});
  }
  return types;
}

function readDiagnosticType(diagnostic: Diagnostic): PythonDataType | undefined {
  if (diagnostic.id() !== 'revealed-type') {
    return undefined;
  }
  const revealed = REVEALED_TYPE_PATTERN.exec(diagnostic.message())?.[1];
  return revealed === undefined ? undefined : parsePythonDataType(revealed);
}

/** @sideEffect Allocates and frees native source-range handles. */
function readDiagnosticLine(diagnostic: Diagnostic, workspace: Workspace): number | undefined {
  const range = diagnostic.toRange(workspace);
  if (range === undefined) {
    return undefined;
  }
  try {
    const start = range.start;
    try {
      return start.line;
    } finally {
      start.free();
    }
  } finally {
    range.free();
  }
}

/** @sideEffect Queries native definitions and frees their location and range handles. */
function readPythonDefinitions(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject
): PythonDefinitions {
  const definitions = new Map<string, Map<string, CellSpan>>();
  const linesByPath = new Map<string, readonly CellSpan[]>();
  for (const [line, shared] of project.sharedNames) {
    const span = readPythonDefinition(workspace, reveal, project, line, shared, linesByPath);
    if (span === undefined) {
      continue;
    }
    const byName = definitions.get(shared.cellName) ?? new Map<string, CellSpan>();
    byName.set(shared.name, span);
    definitions.set(shared.cellName, byName);
  }
  return definitions;
}

/** @sideEffect Queries one native target and frees every returned location. */
function readPythonDefinition(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject,
  line: number,
  shared: PythonSharedName,
  linesByPath: Map<string, readonly CellSpan[]>
): CellSpan | undefined {
  const path = project.sourcePathByCell.get(shared.cellName);
  const source = path === undefined ? undefined : project.files.get(path);
  if (path === undefined || source === undefined) {
    return undefined;
  }
  const column = REVEAL_PREFIX.length + shared.expression.length - shared.name.length + 1;
  // The native query consumes its `Position`. Returned locations remain caller-owned.
  const locations = workspace.gotoDefinition(reveal, new Position(line, column));
  try {
    const location = locations[0];
    if (locations.length !== 1 || location === undefined || location.path !== path) {
      return undefined;
    }
    const lines = linesByPath.get(path) ?? computeSourceLines(source);
    linesByPath.set(path, lines);
    return readIdentifierSpan(location, source, lines, shared.name);
  } finally {
    for (const location of locations) {
      location.free();
    }
  }
}

function computeSourceLines(source: string): readonly CellSpan[] {
  const lines: CellSpan[] = [];
  let from = 0;
  for (const newline of source.matchAll(/\r\n|\r|\n/g)) {
    lines.push({from, to: newline.index});
    from = newline.index + newline[0].length;
  }
  lines.push({from, to: source.length});
  return lines;
}

/** @sideEffect Reads and frees the native identifier selection and its positions. */
function readIdentifierSpan(
  location: LocationLink,
  source: string,
  lines: readonly CellSpan[],
  name: string
): CellSpan | undefined {
  const range = location.selection_range;
  if (range === undefined) {
    return undefined;
  }
  try {
    const start = range.start;
    try {
      const end = range.end;
      try {
        if (start.line !== end.line) {
          return undefined;
        }
        const line = lines[start.line - 1];
        if (line === undefined || start.column < 1 || end.column <= start.column) {
          return undefined;
        }
        const from = line.from + start.column - 1;
        const to = line.from + end.column - 1;
        if (to > line.to || source.slice(from, to) !== name) {
          return undefined;
        }
        return {from, to};
      } finally {
        end.free();
      }
    } finally {
      start.free();
    }
  } finally {
    range.free();
  }
}
