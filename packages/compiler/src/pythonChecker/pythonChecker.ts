import type {Cell} from '@typerionlabs/format';

import {computePythonProject, PROJECT_ROOT, REVEAL_PATH} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {readOwnedPythonTypes} from '#/pythonChecker/pythonTypeOwners.ts';
import {parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import type {PythonChecker, PythonDataType, PythonSharedType, PythonSharedTypes} from '#/types/python.ts';
import init, {PositionEncoding, Workspace} from '#/vendor/ty/ty_wasm.js';
import type {Diagnostic, FileHandle} from '#/vendor/ty/ty_wasm.js';

const PYTHON_VERSION = '3.14';
const REVEALED_TYPE_PATTERN = /^Revealed type: `(.*)`$/s;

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
  // Only the current project and plain results survive a check, never native handles.
  let previous: {readonly project: PythonProject; readonly types: PythonSharedTypes} | undefined;
  return {
    check: async (cells: readonly Cell[]) => {
      const project = computePythonProject(cells);
      if (previous !== undefined && checkIsSameProject(previous.project, project)) {
        return previous.types;
      }
      const types = project.sharedNames.size === 0 ? new Map() : checkProject(project);
      previous = {project, types};
      return types;
    }
  };
}

function checkIsSameProject(before: PythonProject, after: PythonProject): boolean {
  if (before.files.size !== after.files.size || before.sharedNames.size !== after.sharedNames.size) {
    return false;
  }
  for (const [path, source] of after.files) {
    if (before.files.get(path) !== source) {
      return false;
    }
  }
  for (const [line, shared] of after.sharedNames) {
    const previous = before.sharedNames.get(line);
    if (previous?.cellName !== shared.cellName || previous.name !== shared.name) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Creates and frees a native project workspace. */
function checkProject(project: PythonProject): PythonSharedTypes {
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
    const reveal = handles.get(REVEAL_PATH);
    if (reveal === undefined) {
      return new Map();
    }
    return readSharedTypes(workspace, reveal, project);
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
