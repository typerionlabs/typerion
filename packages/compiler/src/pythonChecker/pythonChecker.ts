import type {Cell} from '@typerionlabs/format';

import {askPythonLanguage} from '#/pythonChecker/pythonLanguage.ts';
import {computePythonProject, REVEAL_PATH} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {readOwnedPythonTypes} from '#/pythonChecker/pythonTypeOwners.ts';
import {parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import {
  computePythonLines,
  consumePythonRange,
  withPythonWorkspace
} from '#/pythonChecker/pythonWorkspace.ts';
import type {SourceProblem} from '#/types/compile.ts';
import type {CellSpan} from '#/types/language.ts';
import type {
  PythonChecker,
  PythonDataType,
  PythonDefinitions,
  PythonSharedName,
  PythonSharedType,
  PythonSharedTypes
} from '#/types/python.ts';
import init, {Position, Severity} from '#/vendor/ty/ty_wasm.js';
import type {Diagnostic, FileHandle, LocationLink, Workspace} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

type CheckedProject = {
  readonly project: PythonProject;
  readonly cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[];
  readonly token: string;
  types?: PythonSharedTypes;
  definitions?: PythonDefinitions;
  problems?: readonly SourceProblem[];
};

/*
 * Constants.
 */

const REVEALED_TYPE_PATTERN = /^Revealed type: `(.*)`$/s;
const REVEAL_PREFIX = 'reveal_type(';
const MISSING_CELL_MEMBER = /^Module `cell\.([^`]+)` has no member `([^`]+)`/;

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
    if (
      cached !== undefined &&
      cached.cells.length === cells.length &&
      cached.cells.every((before, index) => {
        const after = cells[index];
        return (
          after !== undefined &&
          before.name === after.name &&
          before.language === after.language &&
          before.source === after.source
        );
      }) &&
      checkIsSameProject(cached.project, project)
    ) {
      return cached;
    }
    cached = {
      project,
      cells: cells.map(({name, language, source}) => ({name, language, source})),
      token: crypto.randomUUID()
    };
    return cached;
  };
  return {
    check: async (cells: readonly Cell[], packageSources?: ReadonlyMap<string, string>) => {
      const current = currentProject(cells, packageSources);
      return readCheckedProject(current).types;
    },
    readDefinitions: async (cells: readonly Cell[], packageSources?: ReadonlyMap<string, string>) => {
      const current = currentProject(cells, packageSources);
      current.definitions ??= withProject(current.project, readPythonDefinitions);
      return current.definitions;
    },
    readUnsharedProblems: async (cells, packageSources) => {
      const current = currentProject(cells, packageSources);
      return readCheckedProject(current).problems;
    },
    ask: (question, packageSources) => {
      const current = currentProject(question.notebook.cells, packageSources);
      return askPythonLanguage(current.project, current.token, question);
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
    checkIsSameStrings(before.cellNameByModule, after.cellNameByModule) &&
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
  return withPythonWorkspace(project, (workspace, handles) => {
    const reveal = handles.get(REVEAL_PATH);
    return reveal === undefined ? new Map() : read(workspace, reveal, project);
  });
}

/** @sideEffect Populates the current project's plain result cache. */
function readCheckedProject(current: CheckedProject): {
  readonly types: PythonSharedTypes;
  readonly problems: readonly SourceProblem[];
} {
  if (current.types !== undefined && current.problems !== undefined) {
    return {types: current.types, problems: current.problems};
  }
  if (current.project.sourcePathByCell.size === 0) {
    current.types = new Map();
    current.problems = [];
    return {types: current.types, problems: current.problems};
  }
  const checked = withPythonWorkspace(current.project, (workspace, handles) => {
    const reveal = handles.get(REVEAL_PATH);
    const types =
      current.project.sharedNames.size === 0 || reveal === undefined
        ? new Map<string, ReadonlyMap<string, string>>()
        : readSharedTypes(workspace, reveal, current.project);
    const problems = [...current.project.sourcePathByCell].flatMap(([cell, path]) => {
      const handle = handles.get(path);
      const source = current.project.files.get(path);
      return handle === undefined || source === undefined
        ? []
        : readUnsharedProblems(workspace, handle, current.project, cell, source);
    });
    return {types, problems};
  });
  current.types = checked.types;
  current.problems = checked.problems;
  return checked;
}

/** @sideEffect Reads native sharing diagnostics and frees their handles. */
function readUnsharedProblems(
  workspace: Workspace,
  handle: FileHandle,
  project: PythonProject,
  cell: string,
  source: string
): readonly SourceProblem[] {
  const diagnostics = workspace.checkFile(handle);
  const lines = computePythonLines(source);
  try {
    return diagnostics.flatMap((diagnostic): readonly SourceProblem[] => {
      const [, module, name] = MISSING_CELL_MEMBER.exec(diagnostic.message()) ?? [];
      const owner = module === undefined ? undefined : project.cellNameByModule.get(module);
      if (
        owner === undefined ||
        name === undefined ||
        [...project.sharedNames.values()].some(shared => shared.cellName === owner && shared.name === name)
      ) {
        return [];
      }
      const range = diagnostic.toRange(workspace);
      return [
        {
          cell,
          span: range === undefined ? undefined : consumePythonRange(range, lines),
          severity: computeProblemSeverity(diagnostic.severity()),
          code: `py-${diagnostic.id()}`,
          message: `The cell ${owner} does not share \`${name}\`. Add it to that cell's \`__all__\` to share it.`
        }
      ];
    });
  } finally {
    for (const diagnostic of diagnostics) {
      diagnostic.free();
    }
  }
}

function computeProblemSeverity(severity: Severity): SourceProblem['severity'] {
  if (severity === Severity.Warning) {
    return 'warning';
  }
  if (severity === Severity.Info || severity === Severity.Hint) {
    return 'info';
  }
  return 'error';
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
    const lines = linesByPath.get(path) ?? computePythonLines(source);
    linesByPath.set(path, lines);
    return readIdentifierSpan(location, source, lines, shared.name);
  } finally {
    for (const location of locations) {
      location.free();
    }
  }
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
