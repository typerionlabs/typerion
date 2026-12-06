import {listPythonImports} from '@typerionlabs/python/imports';
import {STANDARD_PYTHON_MODULES} from '@typerionlabs/python/stdlib';

import {PACKAGE_ROOT, PROJECT_ROOT} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {checkIsPythonStackError, PythonCellStackError, readPythonCell} from '#/pythonStackError.ts';
import type {CellSpan} from '#/types/language.ts';
import {Position, PositionEncoding, Workspace} from '#/vendor/ty/ty_wasm.js';
import type {FileHandle, Range} from '#/vendor/ty/ty_wasm.js';

/*
 * Constants.
 */

const PYTHON_VERSION = '3.14';

/** @sideEffect Creates and frees a workspace and every opened file handle. */
export function withPythonWorkspace<T>(
  project: PythonProject,
  read: (workspace: Workspace, handles: ReadonlyMap<string, FileHandle>) => T,
  entry: 'query' | 'check' = 'query'
): T {
  // Fresh workspaces avoid the SDK's timestamp and directory-discovery caches.
  const workspace = new Workspace(PROJECT_ROOT, PositionEncoding.Utf16, {
    environment: {'python-version': PYTHON_VERSION}
  });
  const handles = new Map<string, FileHandle>();
  const outcome = readWorkspace(project, workspace, handles, read, entry);
  try {
    for (const handle of handles.values()) {
      handle.free();
    }
    workspace.free();
  } catch (error) {
    // A native trap can retain a borrow. Keep its query error, not the destructor's error.
    if (outcome.kind === 'read') {
      throw error;
    }
  }
  if (outcome.kind === 'failed') {
    throw outcome.error;
  }
  return outcome.value;
}

/*
 * Helpers.
 */

/** @sideEffect Opens the project's files and captures the query's result before native cleanup. */
function readWorkspace<T>(
  project: PythonProject,
  workspace: Workspace,
  handles: Map<string, FileHandle>,
  read: (workspace: Workspace, handles: ReadonlyMap<string, FileHandle>) => T,
  entry: 'query' | 'check'
): {readonly kind: 'read'; readonly value: T} | {readonly kind: 'failed'; readonly error: unknown} {
  try {
    for (const [path, source] of project.files) {
      handles.set(path, openPythonFile(project, workspace, path, source));
    }
    configurePythonWorkspace(project, workspace);
    if (entry === 'query') {
      // Infer from authored cells before an importing query adds native frames. WebKit's stack is
      // too small for cold inference through the shared-types module or a definition request.
      for (const [cell, path] of project.sourcePathByCell) {
        const handle = handles.get(path);
        if (handle !== undefined) {
          for (const diagnostic of readPythonCell(cell, () => workspace.checkFile(handle))) {
            diagnostic.free();
          }
        }
      }
    }
    return {kind: 'read', value: read(workspace, handles)};
  } catch (error) {
    return {kind: 'failed', error};
  }
}

/** @sideEffect Opens a native file and identifies a cell whose parsing exhausts the stack. */
function openPythonFile(
  project: PythonProject,
  workspace: Workspace,
  path: string,
  source: string
): FileHandle {
  try {
    return workspace.openFile(path, source);
  } catch (error) {
    const cell = [...project.sourcePathByCell].find(([, sourcePath]) => path === sourcePath)?.[0];
    if (cell !== undefined && checkIsPythonStackError(error)) {
      throw new PythonCellStackError(cell, error);
    }
    throw error;
  }
}

/** @sideEffect Applies package paths and the failed cell's cheaper inference settings. */
function configurePythonWorkspace(project: PythonProject, workspace: Workspace): void {
  const hasPackages = [...project.files.keys()].some(path => path.startsWith(`${PACKAGE_ROOT}/`));
  const overrides = [...project.sourcePathByCell]
    .filter(([cell]) => project.recovery?.[cell] === 'opaque')
    .map(([, path]) => {
      const packages = listPythonImports(project.files.get(path) ?? '')
        .map(entry => entry.module)
        .filter(module => module !== 'cell' && module !== 'typerion' && !STANDARD_PYTHON_MODULES.has(module));
      return {
        include: [path.slice(PROJECT_ROOT.length + 1)],
        analysis: {
          'return-type-inference': 'never',
          'replace-imports-with-any': packages.flatMap(module => [module, `${module}.**`])
        }
      };
    });
  if (!hasPackages && overrides.length === 0) {
    return;
  }
  const environment: {'python-version': string; 'extra-paths'?: readonly string[]} = {
    'python-version': PYTHON_VERSION
  };
  if (hasPackages) {
    environment['extra-paths'] = [PROJECT_ROOT, PACKAGE_ROOT];
  }
  workspace.updateOptions({environment, overrides});
}

export function computePythonLines(source: string): readonly CellSpan[] {
  const lines: CellSpan[] = [];
  let from = 0;
  for (const newline of source.matchAll(/\r\n|\r|\n/g)) {
    lines.push({from, to: newline.index});
    from = newline.index + newline[0].length;
  }
  lines.push({from, to: source.length});
  return lines;
}

/** The native query consumes this position. Callers must not free it again. */
export function createPythonPosition(lines: readonly CellSpan[], offset: number): Position | undefined {
  if (!Number.isInteger(offset)) {
    return undefined;
  }
  const index = lines.findIndex(line => offset >= line.from && offset <= line.to);
  const line = lines[index];
  return line === undefined ? undefined : new Position(index + 1, offset - line.from + 1);
}

/** @sideEffect Consumes the range and its owned endpoints. */
export function consumePythonRange(range: Range, lines: readonly CellSpan[]): CellSpan | undefined {
  try {
    const start = range.start;
    try {
      const end = range.end;
      try {
        const startLine = lines[start.line - 1];
        const endLine = lines[end.line - 1];
        if (startLine === undefined || endLine === undefined || start.column < 1 || end.column < 1) {
          return undefined;
        }
        const from = startLine.from + start.column - 1;
        const to = endLine.from + end.column - 1;
        return from <= startLine.to && to <= endLine.to && from <= to ? {from, to} : undefined;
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
